#!/usr/bin/env python3
"""Servidor local del organizador.

Sirve la app web (carpeta web/) y guarda cada proyecto como un archivo JSON
en datos/proyectos/. Solo usa la biblioteca estándar de Python.

Uso:
    python servidor.py            # abre http://127.0.0.1:8000
    python servidor.py --puerto 8080 --sin-navegador
"""

import argparse
import errno
import json
import os
import re
import sys
import tempfile
import threading
import webbrowser
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

RAIZ = Path(__file__).resolve().parent
WEB = RAIZ / "web"
PROYECTOS = RAIZ / "datos" / "proyectos"
ID_VALIDO = re.compile(r"^[a-z0-9][a-z0-9-]{0,60}$")
_candado = threading.Lock()


def slug(texto: str) -> str:
    reemplazos = str.maketrans("áéíóúüñÁÉÍÓÚÜÑ", "aeiouunaeiouun")
    base = texto.translate(reemplazos).lower()
    base = re.sub(r"[^a-z0-9]+", "-", base).strip("-")
    return base[:60] or "proyecto"


def ruta_proyecto(pid: str) -> Path:
    if not ID_VALIDO.match(pid):
        raise ValueError("id de proyecto no válido")
    return PROYECTOS / f"{pid}.json"


def leer_proyectos() -> list:
    PROYECTOS.mkdir(parents=True, exist_ok=True)
    proyectos = []
    for archivo in sorted(PROYECTOS.glob("*.json")):
        try:
            datos = json.loads(archivo.read_text(encoding="utf-8"))
        except json.JSONDecodeError as error:
            print(f"Aviso: no pude leer {archivo.name}: {error}")
            continue
        datos["id"] = archivo.stem
        proyectos.append(datos)
    proyectos.sort(key=lambda p: (p.get("orden", 999), p.get("nombre", "")))
    return proyectos


def normalizar(datos: dict, pid: str) -> dict:
    """Deja el proyecto con todos los campos que la app espera."""
    datos = dict(datos)
    datos["id"] = pid
    datos.setdefault("nombre", pid)
    datos.setdefault("descripcion", "")
    datos.setdefault("color", "#4f7cff")
    datos.setdefault("bloques", [])
    datos.setdefault("conexiones", [])
    return datos


def guardar_proyecto(pid: str, datos: dict) -> dict:
    datos = normalizar(datos, pid)
    destino = ruta_proyecto(pid)
    PROYECTOS.mkdir(parents=True, exist_ok=True)
    texto = json.dumps(datos, ensure_ascii=False, indent=2) + "\n"
    with _candado:
        # Escribe primero a un archivo temporal para no dejar el JSON a medias.
        fd, temporal = tempfile.mkstemp(dir=PROYECTOS, suffix=".tmp")
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(texto)
        os.replace(temporal, destino)
    return datos


class Manejador(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(WEB), **kwargs)

    def log_message(self, formato, *args):
        if "/api/" in self.path:
            super().log_message(formato, *args)

    # --- utilidades ---
    def _json(self, estado, cuerpo):
        datos = json.dumps(cuerpo, ensure_ascii=False).encode("utf-8")
        self.send_response(estado)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(datos)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(datos)

    def _leer_cuerpo(self):
        largo = int(self.headers.get("Content-Length") or 0)
        if largo > 5_000_000:
            raise ValueError("archivo demasiado grande")
        return json.loads(self.rfile.read(largo).decode("utf-8") or "{}")

    def _pid(self):
        partes = self.path.split("?")[0].strip("/").split("/")
        return partes[2] if len(partes) == 3 else None

    def end_headers(self):
        if not self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    # --- rutas ---
    def do_GET(self):
        if self.path.split("?")[0] == "/api/proyectos":
            return self._json(HTTPStatus.OK, leer_proyectos())
        if self.path.startswith("/api/proyectos/"):
            try:
                archivo = ruta_proyecto(self._pid() or "")
            except ValueError as error:
                return self._json(HTTPStatus.BAD_REQUEST, {"error": str(error)})
            if not archivo.exists():
                return self._json(HTTPStatus.NOT_FOUND, {"error": "no existe"})
            datos = json.loads(archivo.read_text(encoding="utf-8"))
            return self._json(HTTPStatus.OK, normalizar(datos, archivo.stem))
        return super().do_GET()

    def do_POST(self):
        if self.path.split("?")[0] != "/api/proyectos":
            return self._json(HTTPStatus.NOT_FOUND, {"error": "ruta desconocida"})
        try:
            datos = self._leer_cuerpo()
            base = slug(datos.get("nombre", "proyecto"))
            pid, n = base, 2
            while ruta_proyecto(pid).exists():
                pid, n = f"{base}-{n}", n + 1
            datos.setdefault("orden", len(leer_proyectos()) + 1)
            return self._json(HTTPStatus.CREATED, guardar_proyecto(pid, datos))
        except (ValueError, json.JSONDecodeError) as error:
            return self._json(HTTPStatus.BAD_REQUEST, {"error": str(error)})

    def do_PUT(self):
        try:
            pid = self._pid() or ""
            ruta_proyecto(pid)
            return self._json(HTTPStatus.OK, guardar_proyecto(pid, self._leer_cuerpo()))
        except (ValueError, json.JSONDecodeError) as error:
            return self._json(HTTPStatus.BAD_REQUEST, {"error": str(error)})

    def do_DELETE(self):
        try:
            archivo = ruta_proyecto(self._pid() or "")
        except ValueError as error:
            return self._json(HTTPStatus.BAD_REQUEST, {"error": str(error)})
        if archivo.exists():
            archivo.unlink()
        return self._json(HTTPStatus.OK, {"ok": True})


def crear_servidor(puerto_inicial: int):
    """Abre el servidor en el primer puerto libre desde puerto_inicial."""
    for puerto in range(puerto_inicial, puerto_inicial + 20):
        try:
            return ThreadingHTTPServer(("127.0.0.1", puerto), Manejador), puerto
        except OSError as error:
            if error.errno in (errno.EADDRINUSE, getattr(errno, "WSAEADDRINUSE", -1), 10048, 10013):
                print(f"El puerto {puerto} está ocupado, pruebo el siguiente…")
                continue
            raise
    raise SystemExit(f"No encontré un puerto libre entre {puerto_inicial} y {puerto_inicial + 19}.")


def main():
    if sys.version_info < (3, 8):
        raise SystemExit("Necesitas Python 3.8 o más nuevo. Descárgalo en https://www.python.org/downloads/")
    if not (WEB / "index.html").exists():
        raise SystemExit(f"No encuentro la app en {WEB}. Corre este archivo desde la carpeta del repositorio.")

    parser = argparse.ArgumentParser(description="Organizador de proyectos local")
    parser.add_argument("--puerto", type=int, default=8000)
    parser.add_argument("--sin-navegador", action="store_true")
    args = parser.parse_args()

    servidor, puerto = crear_servidor(args.puerto)
    # 127.0.0.1 en vez de "localhost": en algunos equipos "localhost" apunta a IPv6 y no responde.
    url = f"http://127.0.0.1:{puerto}"
    print("")
    print(f"  Organizador corriendo en  {url}")
    print("  Deja esta ventana abierta mientras lo usas. Ctrl+C para detenerlo.")
    print(f"  Tus datos se guardan en  {PROYECTOS}")
    print("", flush=True)
    if not args.sin_navegador:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        print("\nListo, servidor detenido.")


if __name__ == "__main__":
    main()
