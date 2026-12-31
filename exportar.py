#!/usr/bin/env python3
"""Exporta imágenes PNG de tus proyectos sin abrir el navegador.

Genera en la carpeta imagenes/:
  - columnas.png             un tema por columna con sus pendientes
  - tablero.png              resumen de todos los proyectos
  - relaciones.png           proyectos conectados por etiquetas
  - flujo-<proyecto>.png     el lienzo de bloques de cada proyecto

Necesita Pillow:  pip install -r requirements.txt

Uso:
    python exportar.py                  # todo
    python exportar.py --proyecto hermes
"""

import argparse
import json
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

RAIZ = Path(__file__).resolve().parent
PROYECTOS = RAIZ / "datos" / "proyectos"
ESCALA = 2  # dibuja al doble para que se vea nítido

# Mismos valores que web/app.js
ANCHO_BLOQUE = 210
ESTADOS = {
    "pendiente": ("Pendiente", "#8a94a6"),
    "en-curso": ("En curso", "#e5a000"),
    "hecho": ("Hecho", "#22a06b"),
}
TIPOS = {
    "tarea": ("Tarea", "#ffffff", "#c9d1e0"),
    "hito": ("Hito", "#eef3ff", "#4f7cff"),
    "recurso": ("Recurso", "#f1faf5", "#6cc39a"),
    "idea": ("Idea", "#fff8e6", "#e5b84a"),
    "habito": ("Hábito", "#f6f0ff", "#9b7ae0"),
}
TEXTO = "#1f2533"
GRIS = "#5d667a"
GRIS_CLARO = "#7a8499"

_RUTAS_FUENTE = {
    False: ["DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "C:/Windows/Fonts/segoeui.ttf", "C:/Windows/Fonts/arial.ttf",
            "/System/Library/Fonts/Supplemental/Arial.ttf", "/Library/Fonts/Arial.ttf"],
    True: ["DejaVuSans-Bold.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
           "C:/Windows/Fonts/segoeuib.ttf", "C:/Windows/Fonts/arialbd.ttf",
           "/System/Library/Fonts/Supplemental/Arial Bold.ttf", "/Library/Fonts/Arial Bold.ttf"],
}
_cache = {}


def fuente(tam, negrita=False):
    clave = (tam, negrita)
    if clave not in _cache:
        for ruta in _RUTAS_FUENTE[negrita]:
            try:
                _cache[clave] = ImageFont.truetype(ruta, int(tam * ESCALA))
                break
            except OSError:
                continue
        else:
            _cache[clave] = ImageFont.load_default(size=int(tam * ESCALA))
    return _cache[clave]


def S(v):
    return v * ESCALA


def leer_proyectos():
    proyectos = []
    for archivo in sorted(PROYECTOS.glob("*.json")):
        datos = json.loads(archivo.read_text(encoding="utf-8"))
        datos["id"] = archivo.stem
        datos.setdefault("bloques", [])
        datos.setdefault("conexiones", [])
        datos.setdefault("color", "#4f7cff")
        proyectos.append(datos)
    proyectos.sort(key=lambda p: (p.get("orden", 999), p.get("nombre", "")))
    return proyectos


# ---------- Geometría (igual que en app.js) ----------
def envolver(texto, maximo=24, lineas=3):
    out, linea = [], ""
    for p in str(texto or "Sin título").split():
        if len(p) > maximo:
            p = p[: maximo - 1] + "…"
        if len((linea + " " + p).strip()) > maximo:
            out.append(linea)
            linea = p
        else:
            linea = (linea + " " + p).strip()
    if linea:
        out.append(linea)
    if len(out) > lineas:
        out = out[:lineas]
        out[-1] = out[-1][: maximo - 1] + "…"
    return out


def alto_bloque(b):
    return 34 + len(envolver(b.get("titulo"))) * 18 + (24 if b.get("etiquetas") else 0) + 10


def limites(p):
    if not p["bloques"]:
        return 0, 0, 400, 200
    x = min(b["x"] for b in p["bloques"])
    y = min(b["y"] for b in p["bloques"])
    x2 = max(b["x"] + ANCHO_BLOQUE for b in p["bloques"])
    y2 = max(b["y"] + alto_bloque(b) for b in p["bloques"])
    return x, y, x2 - x, y2 - y


def bezier(a, z, pasos=40):
    dx = max(40, abs(z[0] - a[0]) / 2)
    c1, c2 = (a[0] + dx, a[1]), (z[0] - dx, z[1])
    puntos = []
    for i in range(pasos + 1):
        t = i / pasos
        u = 1 - t
        puntos.append((
            u**3 * a[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t**3 * z[0],
            u**3 * a[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t**3 * z[1],
        ))
    return puntos


def flecha(d, puntos, color, ancho=2):
    d.line([(S(x), S(y)) for x, y in puntos], fill=color, width=S(ancho), joint="curve")
    (x1, y1), (x2, y2) = puntos[-3], puntos[-1]
    ang = math.atan2(y2 - y1, x2 - x1)
    largo, abre = 10, 0.45
    punta = [(x2, y2),
             (x2 - largo * math.cos(ang - abre), y2 - largo * math.sin(ang - abre)),
             (x2 - largo * math.cos(ang + abre), y2 - largo * math.sin(ang + abre))]
    d.polygon([(S(x), S(y)) for x, y in punta], fill=color)


def texto(d, x, y, t, tam=13, color=TEXTO, negrita=False, ancla="ls"):
    d.text((S(x), S(y)), str(t), font=fuente(tam, negrita), fill=color, anchor=ancla)


def largo_texto(t, tam=13, negrita=False):
    return fuente(tam, negrita).getlength(str(t)) / ESCALA


# ---------- Flujo de un proyecto ----------
def dibujar_bloque(d, b, ox, oy):
    nombre_tipo, fondo, borde = TIPOS.get(b.get("tipo"), TIPOS["tarea"])
    nombre_estado, color_estado = ESTADOS.get(b.get("estado"), ESTADOS["pendiente"])
    x, y, h = b["x"] + ox, b["y"] + oy, alto_bloque(b)
    grosor = 2 if b.get("tipo") == "hito" else 1.5
    d.rounded_rectangle([S(x), S(y), S(x + ANCHO_BLOQUE), S(y + h)], radius=S(10),
                        fill=fondo, outline=borde, width=int(S(grosor)))
    d.rounded_rectangle([S(x), S(y), S(x + 6), S(y + h)], radius=S(3), fill=color_estado)
    texto(d, x + 14, y + 22, nombre_tipo.upper(), 11, GRIS)
    d.ellipse([S(x + ANCHO_BLOQUE - 74), S(y + 14), S(x + ANCHO_BLOQUE - 66), S(y + 22)], fill=color_estado)
    texto(d, x + ANCHO_BLOQUE - 62, y + 22, nombre_estado, 11, GRIS)
    hecho = b.get("estado") == "hecho"
    lineas = envolver(b.get("titulo"))
    for i, linea in enumerate(lineas):
        ly = y + 48 + i * 18
        texto(d, x + 14, ly, linea, 13, GRIS_CLARO if hecho else TEXTO, negrita=True)
        if hecho:
            w = largo_texto(linea, 13, True)
            d.line([S(x + 14), S(ly - 5), S(x + 14 + w), S(ly - 5)], fill=GRIS_CLARO, width=S(1))
    ex, ey = x + 14, y + 48 + len(lineas) * 18 - 4
    for et in (b.get("etiquetas") or [])[:3]:
        t = et if len(et) <= 14 else et[:13] + "…"
        w = largo_texto(t, 11) + 12
        if ex + w > x + ANCHO_BLOQUE - 10:
            break
        d.rounded_rectangle([S(ex), S(ey), S(ex + w), S(ey + 18)], radius=S(9), fill="#edf0f6")
        texto(d, ex + w / 2, ey + 13, t, 11, "#4a5468", ancla="ms")
        ex += w + 5
    if b.get("fecha"):
        texto(d, x + ANCHO_BLOQUE - 12, y + h - 8, b["fecha"], 10, GRIS_CLARO, ancla="rs")


def exportar_proyecto(p, salida):
    lx, ly, lw, lh = limites(p)
    m = 40
    W, H = int(lw + 2 * m), int(lh + 2 * m + 40)
    img = Image.new("RGB", (S(W), S(H)), "white")
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, S(W), S(6)], fill=p["color"])
    texto(d, m, m, p.get("nombre", p["id"]), 18, negrita=True)
    ox, oy = m - lx, m + 30 - ly
    por_id = {b["id"]: b for b in p["bloques"]}
    for c in p["conexiones"]:
        a, z = por_id.get(c.get("desde")), por_id.get(c.get("hacia"))
        if not a or not z:
            continue
        pa = (a["x"] + ox + ANCHO_BLOQUE, a["y"] + oy + alto_bloque(a) / 2)
        pz = (z["x"] + ox, z["y"] + oy + alto_bloque(z) / 2)
        flecha(d, bezier(pa, pz), "#8a94a6")
        if c.get("texto"):
            mx, my = (pa[0] + pz[0]) / 2, (pa[1] + pz[1]) / 2
            w = largo_texto(c["texto"], 11) + 14
            d.rounded_rectangle([S(mx - w / 2), S(my - 11), S(mx + w / 2), S(my + 9)], radius=S(10),
                                fill="white", outline="#8a94a6", width=S(1))
            texto(d, mx, my + 4, c["texto"], 11, "#3b4457", ancla="ms")
    for b in p["bloques"]:
        dibujar_bloque(d, b, ox, oy)
    if not p["bloques"]:
        texto(d, m, m + 60, "Este proyecto todavía no tiene bloques.", 13, GRIS_CLARO)
    ruta = salida / f"flujo-{p['id']}.png"
    img.save(ruta)
    return ruta


# ---------- Tablero ----------
def es_medible(b):
    return b.get("tipo") in ("tarea", "hito")


def listos(p):
    por_id = {b["id"]: b for b in p["bloques"]}
    res = []
    for b in p["bloques"]:
        if b.get("estado") == "hecho" or not es_medible(b):
            continue
        previos = [por_id.get(c["desde"]) for c in p["conexiones"] if c.get("hacia") == b["id"]]
        if all(not x or x.get("estado") == "hecho" or not es_medible(x) for x in previos):
            res.append(b)
    res.sort(key=lambda b: 0 if b.get("estado") == "en-curso" else 1)
    return res


def recortar(t, tam, ancho, negrita=False):
    t = str(t)
    while t and largo_texto(t, tam, negrita) > ancho:
        t = t[:-2] + "…" if len(t) > 2 else ""
    return t


def exportar_tablero(proyectos, salida):
    cols, cw, ch, gap, m = 2, 360, 190, 18, 30
    filas = max(1, math.ceil(len(proyectos) / cols))
    W, H = m * 2 + cols * cw + (cols - 1) * gap, 80 + filas * (ch + gap) + m
    img = Image.new("RGB", (S(W), S(H)), "#f4f6fa")
    d = ImageDraw.Draw(img)
    texto(d, m, 42, "Tablero de proyectos", 20, negrita=True)
    texto(d, m, 64, "Avance de tareas e hitos, y lo que está listo para empezar", 12, GRIS)
    for i, p in enumerate(proyectos):
        x = m + (i % cols) * (cw + gap)
        y = 80 + (i // cols) * (ch + gap)
        d.rounded_rectangle([S(x), S(y), S(x + cw), S(y + ch)], radius=S(10), fill="white", outline="#e1e5ee", width=S(1))
        d.rounded_rectangle([S(x), S(y), S(x + cw), S(y + 5)], radius=S(3), fill=p["color"])
        nombre = recortar(p.get("nombre", p["id"]), 15, cw - 100, True)
        texto(d, x + 16, y + 30, nombre, 15, negrita=True)
        if p.get("ejemplo"):
            w = largo_texto("ejemplo", 10) + 12
            ex = x + 16 + largo_texto(nombre, 15, True) + 8
            d.rounded_rectangle([S(ex), S(y + 18), S(ex + w), S(y + 34)], radius=S(4), fill="#fff3d6")
            texto(d, ex + w / 2, y + 30, "ejemplo", 10, "#8a6100", ancla="ms")
        texto(d, x + 16, y + 50, recortar(p.get("descripcion", ""), 11, cw - 32), 11, GRIS)
        med = [b for b in p["bloques"] if es_medible(b)]
        hechos = sum(1 for b in med if b.get("estado") == "hecho")
        pct = hechos / len(med) if med else 0
        d.rounded_rectangle([S(x + 16), S(y + 62), S(x + cw - 16), S(y + 70)], radius=S(4), fill="#edf0f6")
        if pct:
            d.rounded_rectangle([S(x + 16), S(y + 62), S(x + 16 + (cw - 32) * pct), S(y + 70)], radius=S(4), fill=p["color"])
        texto(d, x + 16, y + 88, f"{hechos} de {len(med)} tareas e hitos hechos · {len(p['bloques'])} bloques", 11, GRIS)
        texto(d, x + 16, y + 110, "LISTO PARA EMPEZAR", 10, GRIS_CLARO)
        sig = listos(p)[:3]
        for j, b in enumerate(sig):
            _, color = ESTADOS.get(b.get("estado"), ESTADOS["pendiente"])
            by = y + 130 + j * 20
            d.ellipse([S(x + 18), S(by - 8), S(x + 25), S(by - 1)], fill=color)
            texto(d, x + 32, by, recortar(b.get("titulo"), 12, cw - 50), 12)
        if not sig:
            texto(d, x + 16, y + 130, "Nada por ahora", 12, GRIS_CLARO)
    ruta = salida / "tablero.png"
    img.save(ruta)
    return ruta


# ---------- Columnas ----------
def arbol(p):
    ids = {b["id"] for b in p["bloques"]}
    hijos = {}
    for b in p["bloques"]:
        if b.get("padre") in ids and b.get("padre") != b["id"]:
            hijos.setdefault(b["padre"], []).append(b)
    salida, vistos = [], set()

    def visitar(b, nivel):
        if b["id"] in vistos:
            return
        vistos.add(b["id"])
        salida.append((b, nivel))
        for h in sorted(hijos.get(b["id"], []), key=lambda x: (x["y"], x["x"])):
            visitar(h, nivel + 1)

    for b in sorted((b for b in p["bloques"] if b.get("padre") not in ids), key=lambda x: (x["y"], x["x"])):
        visitar(b, 0)
    for b in p["bloques"]:
        visitar(b, 0)
    return salida


def envolver_px(t, tam, ancho, negrita=False):
    lineas, linea = [], ""
    for palabra in str(t).split():
        prueba = (linea + " " + palabra).strip()
        if largo_texto(prueba, tam, negrita) <= ancho:
            linea = prueba
        else:
            if linea:
                lineas.append(linea)
            linea = recortar(palabra, tam, ancho, negrita)
    if linea:
        lineas.append(linea)
    return lineas or [""]


def exportar_columnas(proyectos, salida):
    cw, gap, m, pad = 250, 14, 30, 8
    col_items = []
    for p in proyectos:
        items = []
        for b, nivel in arbol(p):
            ancho_texto = cw - 2 * pad - 38 - nivel * 16
            prefijo = "↳ " if nivel else ""
            lineas = envolver_px(prefijo + b.get("titulo", ""), 12, ancho_texto)
            meta = []
            if b.get("tipo") not in (None, "tarea"):
                meta.append(TIPOS.get(b["tipo"], TIPOS["tarea"])[0])
            if b.get("fecha"):
                meta.append(b["fecha"])
            alto = 16 + len(lineas) * 16 + (20 if meta else 0)
            items.append((b, nivel, lineas, meta, alto))
        col_items.append(items)
    alto_col = [52 + sum(i[4] + 6 for i in items) + (30 if not items else 0) + 8 for items in col_items]
    W = 2 * m + len(proyectos) * cw + max(0, len(proyectos) - 1) * gap
    H = 90 + max(alto_col + [100]) + m
    img = Image.new("RGB", (S(W), S(H)), "#f4f6fa")
    d = ImageDraw.Draw(img)
    texto(d, m, 42, "Pendientes por tema", 20, negrita=True)
    texto(d, m, 64, "Cada columna es un tema; los subelementos van debajo de su tema", 12, GRIS)
    for k, (p, items) in enumerate(zip(proyectos, col_items)):
        x, y = m + k * (cw + gap), 84
        d.rounded_rectangle([S(x), S(y), S(x + cw), S(y + alto_col[k])], radius=S(10), fill="#eceff5")
        d.rounded_rectangle([S(x), S(y), S(x + cw), S(y + 5)], radius=S(3), fill=p["color"])
        texto(d, x + 12, y + 30, recortar(p.get("nombre", p["id"]), 14, cw - 110, True), 14, negrita=True)
        pend = sum(1 for b in p["bloques"] if b.get("estado") != "hecho")
        texto(d, x + cw - 12, y + 30, f"{pend} pendientes", 11, GRIS, ancla="rs")
        iy = y + 46
        if not items:
            texto(d, x + 14, iy + 20, "Sin pendientes", 12, GRIS_CLARO)
        for b, nivel, lineas, meta, alto in items:
            ix = x + pad + nivel * 16
            d.rounded_rectangle([S(ix), S(iy), S(x + cw - pad), S(iy + alto)], radius=S(7), fill="white", outline="#e1e5ee", width=S(1))
            _, color = ESTADOS.get(b.get("estado"), ESTADOS["pendiente"])
            hecho = b.get("estado") == "hecho"
            cx, cy = ix + 18, iy + 16
            d.ellipse([S(cx - 8), S(cy - 8), S(cx + 8), S(cy + 8)], outline=color, width=S(2), fill=color if hecho else "white")
            for j, linea in enumerate(lineas):
                ly = iy + 21 + j * 16
                texto(d, ix + 34, ly, linea, 12, GRIS_CLARO if hecho else TEXTO)
                if hecho:
                    d.line([S(ix + 34), S(ly - 4), S(ix + 34 + largo_texto(linea, 12)), S(ly - 4)], fill=GRIS_CLARO, width=S(1))
            mx = ix + 34
            for t in meta:
                w = largo_texto(t, 10) + 10
                my = iy + 12 + len(lineas) * 16
                d.rounded_rectangle([S(mx), S(my), S(mx + w), S(my + 15)], radius=S(7), fill="#edf0f6")
                texto(d, mx + w / 2, my + 11, t, 10, "#4a5468", ancla="ms")
                mx += w + 4
            iy += alto + 6
    ruta = salida / "columnas.png"
    img.save(ruta)
    return ruta


# ---------- Relaciones (un árbol por proyecto, en columnas) ----------
def exportar_relaciones(proyectos, salida):
    ancho, sep, m, arriba = 240, 22, 30, 70
    usos = {}
    for p in proyectos:
        for b in p["bloques"]:
            for et in b.get("etiquetas") or []:
                usos.setdefault(et, set()).add(p["id"])
    por_id = {p["id"]: p for p in proyectos}

    def ramas_de(p):
        grupos = {}
        for b in p["bloques"]:
            for et in b.get("etiquetas") or []:
                grupos.setdefault(et, []).append(b)
        ramas = sorted(grupos.items(), key=lambda kv: (-len(kv[1]), kv[0]))
        sueltos = [b for b in p["bloques"] if not b.get("etiquetas")]
        if sueltos:
            ramas.append((None, sueltos))  # rama "sin etiqueta"
        return ramas

    # Primero calcula el alto necesario.
    def alto_columna(p):
        y = arriba + 38
        ramas = ramas_de(p)
        if not ramas:
            return y + 44
        for et, bloques in ramas:
            y += 18 + 26
            if et is not None and any(i != p["id"] for i in usos.get(et, ())):
                y += 18
            y += 18 * len(bloques)
        return y

    H = int(max([alto_columna(p) for p in proyectos] + [170]) + 30)
    W = int(m * 2 + len(proyectos) * ancho + max(0, len(proyectos) - 1) * sep)
    img = Image.new("RGB", (S(W), S(H)), "white")
    d = ImageDraw.Draw(img)
    texto(d, m, 36, "Relaciones por proyecto", 18, negrita=True)
    texto(d, m, 56, "Cada columna: proyecto → etiquetas → bloques. Los puntos de color marcan otros proyectos que usan la misma etiqueta.", 12, GRIS)
    linea_rama, linea_hoja = "#b8c0d2", "#d5dbe7"
    for i, p in enumerate(proyectos):
        x = m + i * (ancho + sep)
        tronco = x + 16
        y = arriba
        ramas = ramas_de(p)
        # Tronco primero, para que quede detrás.
        if ramas:
            yy, ultima = arriba + 38, arriba + 38
            for et, bloques in ramas:
                yy += 18
                ultima = yy + 13
                yy += 26 + (18 if et is not None and any(k != p["id"] for k in usos.get(et, ())) else 0) + 18 * len(bloques)
            d.line([S(tronco), S(arriba + 38), S(tronco), S(ultima)], fill=linea_rama, width=S(2))
        d.rounded_rectangle([S(x), S(y), S(x + ancho), S(y + 38)], radius=S(8), fill=p["color"])
        texto(d, x + 12, y + 24, recortar(p.get("nombre", p["id"]), 14, ancho - 24, True), 14, "#ffffff", negrita=True)
        y += 38
        if not ramas:
            texto(d, x + 12, y + 28, "Sin etiquetas todavía", 12, GRIS_CLARO)
        for et, bloques in ramas:
            y += 18
            otros = [] if et is None else [por_id[k] for k in sorted(usos.get(et, ())) if k != p["id"] and k in por_id]
            medio = y + 13
            d.line([S(tronco), S(medio), S(x + 30), S(medio)], fill=linea_rama, width=S(2))
            d.rounded_rectangle([S(x + 30), S(y), S(x + ancho), S(y + 26)], radius=S(13),
                                fill="white" if et is None else "#edf0f6",
                                outline="#7a8499" if otros else "#c9d1e0", width=S(1))
            if et is None:
                texto(d, x + 42, y + 17, "Sin etiqueta", 13, GRIS)
            else:
                texto(d, x + 42, y + 17, recortar(et, 13, ancho - 60 - 13 * len(otros), True), 13, negrita=True)
            for k, o in enumerate(otros):
                cx = x + ancho - 14 - k * 13
                d.ellipse([S(cx - 5), S(medio - 5), S(cx + 5), S(medio + 5)], fill=o["color"])
            y += 26
            if otros:
                tambien = "también en: " + ", ".join(o.get("nombre", o["id"]) for o in otros)
                texto(d, x + 42, y + 14, recortar(tambien, 11, ancho - 46), 11, GRIS)
                y += 18
            sub, inicio = x + 46, y
            for b in bloques:
                y += 18
                d.line([S(sub), S(y - 4), S(sub + 10), S(y - 4)], fill=linea_hoja, width=3)
                hecho = b.get("estado") == "hecho"
                t = recortar(b.get("titulo", ""), 11, ancho - 64)
                texto(d, sub + 14, y, t, 11, GRIS_CLARO if hecho else "#3b4457")
                if hecho:
                    d.line([S(sub + 14), S(y - 4), S(sub + 14 + largo_texto(t, 11)), S(y - 4)], fill=GRIS_CLARO, width=S(1))
            if bloques:
                d.line([S(sub), S(inicio), S(sub), S(y - 4)], fill=linea_hoja, width=3)
    ruta = salida / "relaciones.png"
    img.save(ruta)
    return ruta


def main():
    parser = argparse.ArgumentParser(description="Exporta imágenes PNG del organizador")
    parser.add_argument("--proyecto", help="id del proyecto (nombre del archivo sin .json)")
    parser.add_argument("--salida", default=str(RAIZ / "imagenes"))
    args = parser.parse_args()

    salida = Path(args.salida)
    salida.mkdir(parents=True, exist_ok=True)
    proyectos = leer_proyectos()
    hechas = []
    if args.proyecto:
        elegidos = [p for p in proyectos if p["id"] == args.proyecto]
        if not elegidos:
            raise SystemExit(f"No encontré datos/proyectos/{args.proyecto}.json")
        hechas.append(exportar_proyecto(elegidos[0], salida))
    else:
        hechas.append(exportar_columnas(proyectos, salida))
        hechas.append(exportar_tablero(proyectos, salida))
        hechas.append(exportar_relaciones(proyectos, salida))
        hechas += [exportar_proyecto(p, salida) for p in proyectos]
    for ruta in hechas:
        print(f"Imagen lista: {ruta.relative_to(RAIZ) if ruta.is_relative_to(RAIZ) else ruta}")


if __name__ == "__main__":
    main()
