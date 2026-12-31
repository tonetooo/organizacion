// Organizador: tablero, lienzo de bloques por proyecto y mapa de relaciones.
// Todo se guarda solo en datos/proyectos/*.json a través de servidor.py.

"use strict";

// ---------- Constantes de diseño (las mismas que usa exportar.py) ----------
const ANCHO_BLOQUE = 210;
const ESTADOS = {
  "pendiente": { nombre: "Pendiente", color: "#8a94a6" },
  "en-curso": { nombre: "En curso", color: "#e5a000" },
  "hecho": { nombre: "Hecho", color: "#22a06b" },
};
const TIPOS = {
  "tarea": { nombre: "Tarea", fondo: "#ffffff", borde: "#c9d1e0" },
  "hito": { nombre: "Hito", fondo: "#eef3ff", borde: "#4f7cff" },
  "recurso": { nombre: "Recurso", fondo: "#f1faf5", borde: "#6cc39a" },
  "idea": { nombre: "Idea", fondo: "#fff8e6", borde: "#e5b84a" },
  "habito": { nombre: "Hábito", fondo: "#f6f0ff", borde: "#9b7ae0" },
};
const FUENTE = "system-ui, -apple-system, Segoe UI, Roboto, sans-serif";

// ---------- Estado de la app ----------
const estado = {
  proyectos: [],
  vista: "columnas",         // "columnas" | "tablero" | "mapa" | "proyecto"
  actual: null,              // id del proyecto abierto
  seleccion: null,           // {tipo: "bloque"|"conexion", id}
  camara: {},                // por proyecto: {x, y, k}
  gesto: null,               // arrastre en curso
};

const $ = (sel) => document.querySelector(sel);
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const proyectoActual = () => estado.proyectos.find((p) => p.id === estado.actual);

// ---------- Servidor ----------
async function api(metodo, ruta, cuerpo) {
  const r = await fetch(ruta, {
    method: metodo,
    headers: { "Content-Type": "application/json" },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  if (!r.ok) throw new Error((await r.json()).error || r.statusText);
  return r.json();
}

const temporizadores = {};
function guardarLuego(p) {
  aviso("Guardando…");
  clearTimeout(temporizadores[p.id]);
  temporizadores[p.id] = setTimeout(async () => {
    try {
      await api("PUT", `/api/proyectos/${p.id}`, p);
      aviso("Guardado");
    } catch (e) {
      aviso("No se pudo guardar: " + e.message);
    }
  }, 500);
}
function aviso(texto) { $("#estado-guardado").textContent = texto; }

// ---------- Geometría de bloques ----------
function envolver(texto, max = 24, lineas = 3) {
  const palabras = String(texto || "Sin título").split(/\s+/);
  const out = [];
  let linea = "";
  for (let p of palabras) {
    if (p.length > max) p = p.slice(0, max - 1) + "…";
    if ((linea + " " + p).trim().length > max) { out.push(linea); linea = p; }
    else linea = (linea + " " + p).trim();
  }
  if (linea) out.push(linea);
  if (out.length > lineas) {
    out.length = lineas;
    out[lineas - 1] = out[lineas - 1].slice(0, max - 1) + "…";
  }
  return out;
}
function altoBloque(b) {
  const n = envolver(b.titulo).length;
  return 34 + n * 18 + ((b.etiquetas || []).length ? 24 : 0) + 10;
}
function puntoSalida(b) { return { x: b.x + ANCHO_BLOQUE, y: b.y + altoBloque(b) / 2 }; }
function puntoEntrada(b) { return { x: b.x, y: b.y + altoBloque(b) / 2 }; }
function curva(a, z) {
  const dx = Math.max(40, Math.abs(z.x - a.x) / 2);
  return `M${a.x},${a.y} C${a.x + dx},${a.y} ${z.x - dx},${z.y} ${z.x},${z.y}`;
}

// ---------- Dibujo SVG de un proyecto (sirve para pantalla y exportación) ----------
function svgConexiones(p) {
  const porId = Object.fromEntries(p.bloques.map((b) => [b.id, b]));
  return p.conexiones.map((c, i) => {
    const a = porId[c.desde], z = porId[c.hacia];
    if (!a || !z) return "";
    const sel = estado.seleccion?.tipo === "conexion" && estado.seleccion.id === i;
    const d = curva(puntoSalida(a), puntoEntrada(z));
    const color = sel ? "#4f7cff" : "#8a94a6";
    let etiqueta = "";
    if (c.texto) {
      const mx = (puntoSalida(a).x + puntoEntrada(z).x) / 2;
      const my = (puntoSalida(a).y + puntoEntrada(z).y) / 2;
      const w = c.texto.length * 6.6 + 14;
      etiqueta = `<rect x="${mx - w / 2}" y="${my - 11}" width="${w}" height="20" rx="10" fill="#ffffff" stroke="${color}"/>
        <text x="${mx}" y="${my + 4}" text-anchor="middle" font-size="11" fill="#3b4457" font-family="${FUENTE}">${esc(c.texto)}</text>`;
    }
    return `<g data-conexion="${i}">
      <path d="${d}" fill="none" stroke="transparent" stroke-width="14"/>
      <path d="${d}" fill="none" stroke="${color}" stroke-width="${sel ? 3 : 2}" marker-end="url(#flecha${sel ? "-sel" : ""})"/>
      ${etiqueta}</g>`;
  }).join("");
}

function svgBloque(b, { interactivo }) {
  const t = TIPOS[b.tipo] || TIPOS.tarea;
  const e = ESTADOS[b.estado] || ESTADOS.pendiente;
  const h = altoBloque(b);
  const sel = interactivo && estado.seleccion?.tipo === "bloque" && estado.seleccion.id === b.id;
  const lineas = envolver(b.titulo);
  const hecho = b.estado === "hecho";
  const titulo = lineas.map((l, i) =>
    `<text x="14" y="${48 + i * 18}" font-size="14" font-weight="600" fill="${hecho ? "#7a8499" : "#1f2533"}"
      font-family="${FUENTE}"${hecho ? ' text-decoration="line-through"' : ""}>${esc(l)}</text>`).join("");
  let etiquetas = "";
  let ex = 14;
  const ey = 48 + lineas.length * 18 - 4;
  for (const et of (b.etiquetas || []).slice(0, 3)) {
    const texto = et.length > 14 ? et.slice(0, 13) + "…" : et;
    const w = texto.length * 6.4 + 12;
    if (ex + w > ANCHO_BLOQUE - 10) break;
    etiquetas += `<rect x="${ex}" y="${ey}" width="${w}" height="18" rx="9" fill="#edf0f6"/>
      <text x="${ex + w / 2}" y="${ey + 13}" text-anchor="middle" font-size="11" fill="#4a5468" font-family="${FUENTE}">${esc(texto)}</text>`;
    ex += w + 5;
  }
  const fecha = b.fecha ? `<text x="${ANCHO_BLOQUE - 12}" y="${h - 8}" text-anchor="end" font-size="10" fill="#7a8499" font-family="${FUENTE}">${esc(b.fecha)}</text>` : "";
  const puerto = interactivo
    ? `<circle data-puerto="${b.id}" cx="${ANCHO_BLOQUE}" cy="${h / 2}" r="7" fill="#ffffff" stroke="#4f7cff" stroke-width="2"/>`
    : "";
  return `<g data-bloque="${b.id}" transform="translate(${b.x},${b.y})">
    <rect width="${ANCHO_BLOQUE}" height="${h}" rx="10" fill="${t.fondo}" stroke="${sel ? "#1f4fe0" : t.borde}"
      stroke-width="${sel ? 3 : b.tipo === "hito" ? 2 : 1.5}"${b.tipo === "idea" ? ' stroke-dasharray="6 4"' : ""}/>
    <rect x="0" y="0" width="6" height="${h}" rx="3" fill="${e.color}"/>
    <text x="14" y="22" font-size="11" fill="#5d667a" font-family="${FUENTE}" letter-spacing="0.5">${esc(t.nombre.toUpperCase())}</text>
    <circle cx="${ANCHO_BLOQUE - 70}" cy="18" r="4" fill="${e.color}"/>
    <text x="${ANCHO_BLOQUE - 62}" y="22" font-size="11" fill="#5d667a" font-family="${FUENTE}">${esc(e.nombre)}</text>
    ${titulo}${etiquetas}${fecha}${puerto}
  </g>`;
}

function defsFlechas() {
  return `<defs>
    <marker id="flecha" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
      <path d="M0,0 L10,5 L0,10 z" fill="#8a94a6"/></marker>
    <marker id="flecha-sel" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
      <path d="M0,0 L10,5 L0,10 z" fill="#4f7cff"/></marker>
  </defs>`;
}

function contenidoProyecto(p, opciones) {
  return svgConexiones(p) + p.bloques.map((b) => svgBloque(b, opciones)).join("");
}

function limites(p) {
  if (!p.bloques.length) return { x: 0, y: 0, w: 400, h: 200 };
  const xs = p.bloques.map((b) => b.x), ys = p.bloques.map((b) => b.y);
  const x2 = p.bloques.map((b) => b.x + ANCHO_BLOQUE), y2 = p.bloques.map((b) => b.y + altoBloque(b));
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...x2) - x, h: Math.max(...y2) - y };
}

// ---------- Análisis: qué está listo para empezar ----------
function avance(p) {
  const medibles = p.bloques.filter((b) => b.tipo === "tarea" || b.tipo === "hito");
  const hechos = medibles.filter((b) => b.estado === "hecho").length;
  return { hechos, total: medibles.length, pct: medibles.length ? Math.round((100 * hechos) / medibles.length) : 0 };
}
function listos(p) {
  // Bloques pendientes o en curso cuyos bloques previos (tareas/hitos) ya están hechos.
  const porId = Object.fromEntries(p.bloques.map((b) => [b.id, b]));
  return p.bloques.filter((b) => {
    if (b.estado === "hecho" || !(b.tipo === "tarea" || b.tipo === "hito")) return false;
    return p.conexiones.filter((c) => c.hacia === b.id).every((c) => {
      const previo = porId[c.desde];
      return !previo || previo.estado === "hecho" || !(previo.tipo === "tarea" || previo.tipo === "hito");
    });
  }).sort((a, b) => (a.estado === "en-curso" ? -1 : 0) - (b.estado === "en-curso" ? -1 : 0));
}

// ---------- Navegación ----------
function ir(vista, id = null, seleccion = null) {
  estado.vista = vista;
  estado.actual = id;
  estado.seleccion = seleccion;
  const hash = vista === "proyecto" ? `#/proyecto/${id}` : `#/${vista}`;
  if (location.hash !== hash) { estado.ignorarHash = true; location.hash = hash; }
  pintar();
}
function leerRuta() {
  const [, vista, id] = location.hash.split("/");
  if (vista === "proyecto" && estado.proyectos.some((p) => p.id === id)) {
    estado.vista = "proyecto"; estado.actual = id;
  } else if (vista === "mapa" || vista === "tablero") { estado.vista = vista; estado.actual = null; }
  else { estado.vista = "columnas"; estado.actual = null; }
}

function pintarLateral() {
  $("#lista-proyectos").innerHTML = estado.proyectos.map((p) =>
    `<li data-id="${esc(p.id)}" class="${p.id === estado.actual ? "activo" : ""}">
      <span class="punto" style="background:${esc(p.color)}"></span>${esc(p.nombre)}</li>`).join("");
  document.querySelectorAll(".pestana").forEach((b) => b.classList.toggle("activa", b.dataset.vista === estado.vista));
}

function pintar() {
  pintarLateral();
  if (estado.vista === "proyecto" && proyectoActual()) pintarLienzo();
  else if (estado.vista === "mapa") pintarMapa();
  else if (estado.vista === "tablero") pintarTablero();
  else pintarColumnas();
  pintarPanel();
}

// ---------- Vista: columnas (un tema por columna, en paralelo) ----------
const SIGUIENTE_ESTADO = { "pendiente": "en-curso", "en-curso": "hecho", "hecho": "pendiente" };

function arbol(p) {
  // Bloques de primer nivel con sus subelementos debajo (padre → hijos).
  const ids = new Set(p.bloques.map((b) => b.id));
  const hijos = {};
  for (const b of p.bloques) if (b.padre && ids.has(b.padre) && b.padre !== b.id) (hijos[b.padre] ||= []).push(b);
  const orden = (a, b) => a.y - b.y || a.x - b.x;
  const salida = [];
  const visitar = (b, nivel, vistos) => {
    if (vistos.has(b.id)) return;
    vistos.add(b.id);
    salida.push({ b, nivel });
    (hijos[b.id] || []).sort(orden).forEach((h) => visitar(h, nivel + 1, vistos));
  };
  const vistos = new Set();
  p.bloques.filter((b) => !b.padre || !ids.has(b.padre)).sort(orden).forEach((b) => visitar(b, 0, vistos));
  p.bloques.filter((b) => !vistos.has(b.id)).forEach((b) => visitar(b, 0, vistos)); // por si hay ciclos
  return salida;
}

function pintarColumnas() {
  const tarjeta = (p, { b, nivel }) => {
    const e = ESTADOS[b.estado] || ESTADOS.pendiente;
    const t = TIPOS[b.tipo] || TIPOS.tarea;
    return `<div class="item ${b.estado === "hecho" ? "hecho" : ""}" style="margin-left:${nivel * 18}px">
      <button class="check" data-ciclar="${esc(p.id)}|${esc(b.id)}" title="Cambiar estado (${e.nombre})" style="border-color:${e.color};background:${b.estado === "hecho" ? e.color : b.estado === "en-curso" ? e.color + "33" : "#fff"}">${b.estado === "hecho" ? "✓" : ""}</button>
      <div class="item-texto" data-abrir="${esc(p.id)}|${esc(b.id)}">
        <div>${nivel ? "↳ " : ""}${esc(b.titulo)}</div>
        <div class="item-meta">${b.tipo !== "tarea" ? `<span>${esc(t.nombre)}</span>` : ""}${b.fecha ? `<span>${esc(b.fecha)}</span>` : ""}${(b.etiquetas || []).map((x) => `<span>${esc(x)}</span>`).join("")}</div>
      </div></div>`;
  };
  $("#principal").innerHTML = `<div class="columnas-envoltura">
    <div class="columnas-cabecera"><h1>Columnas</h1>
      <p class="sub">Cada columna es un tema. Marca el círculo para cambiar el estado; clic en el texto para abrir su flujo.</p></div>
    <div class="columnas">${estado.proyectos.map((p) => {
      const pend = p.bloques.filter((b) => b.estado !== "hecho").length;
      return `<section class="columna" style="--color:${esc(p.color)}">
        <header data-ir="${esc(p.id)}"><span>${esc(p.nombre)}${p.ejemplo ? '<span class="etiqueta-ejemplo">ejemplo</span>' : ""}</span><small>${pend} pendientes</small></header>
        <div class="items">${arbol(p).map((x) => tarjeta(p, x)).join("") || '<div class="vacio">Sin pendientes</div>'}</div>
        <button class="agregar-item" data-agregar="${esc(p.id)}">+ Agregar</button>
      </section>`;
    }).join("")}</div></div>`;
}

async function agregarDesdeColumna(p) {
  const titulo = prompt(`Nuevo pendiente en "${p.nombre}":`);
  if (!titulo) return;
  const y = p.bloques.length ? Math.max(...p.bloques.map((b) => b.y + altoBloque(b))) + 40 : 40;
  p.bloques.push({ id: nuevoId(p), titulo, tipo: "tarea", estado: "pendiente", notas: "", fecha: "", etiquetas: [], x: 60, y });
  guardarLuego(p);
  pintarColumnas();
}

// ---------- Vista: tablero ----------
function pintarTablero() {
  const siguientes = estado.proyectos.flatMap((p) => listos(p).map((b) => ({ p, b })));
  const conFecha = estado.proyectos.flatMap((p) => p.bloques.filter((b) => b.fecha && b.estado !== "hecho").map((b) => ({ p, b })))
    .sort((a, b) => a.b.fecha.localeCompare(b.b.fecha));
  const fila = ({ p, b }) => `<div data-ir="${esc(p.id)}">
      <span class="punto" style="background:${(ESTADOS[b.estado] || ESTADOS.pendiente).color}"></span>
      ${esc(b.titulo)}${b.fecha ? ` <small>(${esc(b.fecha)})</small>` : ""}<span class="proy">${esc(p.nombre)}</span></div>`;

  $("#principal").innerHTML = `<div class="tablero">
    <h1>Tablero</h1>
    <p class="sub">Todos tus proyectos. Haz clic en uno para abrir su flujo de trabajo.</p>
    <div class="tarjetas">${estado.proyectos.map((p) => {
      const a = avance(p);
      const sig = listos(p).slice(0, 3);
      return `<div class="tarjeta" data-ir="${esc(p.id)}" style="--color:${esc(p.color)}">
        <h3>${esc(p.nombre)}${p.ejemplo ? '<span class="etiqueta-ejemplo">ejemplo</span>' : ""}</h3>
        <p class="desc">${esc(p.descripcion)}</p>
        <div class="barra-avance"><div style="width:${a.pct}%"></div></div>
        <div class="cifras">${a.hechos} de ${a.total} tareas e hitos hechos · ${p.bloques.length} bloques</div>
        ${sig.length ? `<ul>${sig.map((b) => `<li>${esc(b.titulo)}</li>`).join("")}</ul>` : '<div class="cifras">Nada listo para empezar.</div>'}
      </div>`;
    }).join("")}</div>
    <div class="seccion"><h2>Listo para empezar</h2>
      <div class="lista-siguientes">${siguientes.map(fila).join("") || '<div class="vacio">Nada por ahora.</div>'}</div></div>
    <div class="seccion"><h2>Con fecha</h2>
      <div class="lista-siguientes">${conFecha.map(fila).join("") || '<div class="vacio">Ningún bloque tiene fecha todavía.</div>'}</div></div>
  </div>`;
}

// ---------- Vista: relaciones (un árbol por proyecto, en columnas) ----------
// Cada columna es un proyecto: proyecto → sus etiquetas → bloques con esa etiqueta.
// Las etiquetas que también usan otros proyectos se marcan con puntos de color,
// en vez de cruzar líneas entre columnas.
const MAPA = { ancho: 240, separacion: 22, margen: 30, arriba: 70 };

function compartidas() {
  const usos = new Map();
  for (const p of estado.proyectos)
    for (const b of p.bloques)
      for (const et of b.etiquetas || []) {
        if (!usos.has(et)) usos.set(et, new Set());
        usos.get(et).add(p.id);
      }
  return usos;
}

function arbolEtiquetas(p) {
  const grupos = new Map();
  for (const b of p.bloques)
    for (const et of b.etiquetas || []) {
      if (!grupos.has(et)) grupos.set(et, []);
      grupos.get(et).push(b);
    }
  const ramas = [...grupos.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  const sueltos = p.bloques.filter((b) => !(b.etiquetas || []).length);
  if (sueltos.length) ramas.push([null, sueltos]); // rama "sin etiqueta"
  return ramas;
}

const corto = (t, n) => (t.length > n ? t.slice(0, n - 1) + "…" : t);

function svgMapa(interactivo) {
  const { ancho, separacion, margen, arriba } = MAPA;
  const usos = compartidas();
  const porId = Object.fromEntries(estado.proyectos.map((p) => [p.id, p]));
  let cuerpo = "", alto = 200;
  estado.proyectos.forEach((p, i) => {
    const x = margen + i * (ancho + separacion);
    const tronco = x + 16;
    let y = arriba;
    let c = `<g ${interactivo ? `data-ir="${esc(p.id)}"` : ""}>
      <rect x="${x}" y="${y}" width="${ancho}" height="38" rx="8" fill="${esc(p.color)}"/>
      <text x="${x + 12}" y="${y + 24}" font-size="14" font-weight="700" fill="#ffffff" font-family="${FUENTE}">${esc(corto(p.nombre, 26))}</text></g>`;
    y += 38;
    const ramas = arbolEtiquetas(p);
    if (!ramas.length) {
      c += `<text x="${x + 12}" y="${y + 28}" font-size="12" fill="#7a8499" font-family="${FUENTE}">Sin etiquetas todavía</text>`;
      y += 44;
    }
    let ultimaRama = y;
    for (const [et, bloques] of ramas) {
      y += 18;
      const otros = et === null ? [] : [...(usos.get(et) || [])].filter((id) => id !== p.id).map((id) => porId[id]).filter(Boolean);
      const medio = y + 13;
      ultimaRama = medio;
      c += `<line x1="${tronco}" y1="${medio}" x2="${x + 30}" y2="${medio}" stroke="#b8c0d2" stroke-width="2"/>
        <rect x="${x + 30}" y="${y}" width="${ancho - 30}" height="26" rx="13" fill="${et === null ? "#ffffff" : "#edf0f6"}" stroke="${otros.length ? "#7a8499" : "#c9d1e0"}"${et === null ? ' stroke-dasharray="4 3"' : ""}/>
        <text x="${x + 42}" y="${y + 17}" font-size="13" font-weight="${et === null ? 400 : 600}" fill="${et === null ? "#5d667a" : "#1f2533"}" font-family="${FUENTE}">${et === null ? "Sin etiqueta" : esc(corto(et, 18))}</text>`;
      otros.forEach((o, k) => {
        c += `<circle cx="${x + ancho - 14 - k * 13}" cy="${medio}" r="5" fill="${esc(o.color)}"><title>${esc(o.nombre)}</title></circle>`;
      });
      y += 26;
      if (otros.length) {
        c += `<text x="${x + 42}" y="${y + 14}" font-size="11" fill="#5d667a" font-family="${FUENTE}">también en: ${esc(corto(otros.map((o) => o.nombre).join(", "), 30))}</text>`;
        y += 18;
      }
      const subTronco = x + 46;
      const inicio = y;
      bloques.forEach((b) => {
        y += 18;
        c += `<line x1="${subTronco}" y1="${y - 4}" x2="${subTronco + 10}" y2="${y - 4}" stroke="#d5dbe7" stroke-width="1.5"/>
          <text x="${subTronco + 14}" y="${y}" font-size="11" fill="${b.estado === "hecho" ? "#7a8499" : "#3b4457"}" font-family="${FUENTE}"${b.estado === "hecho" ? ' text-decoration="line-through"' : ""}>${esc(corto(b.titulo, 30))}</text>`;
      });
      if (bloques.length) c += `<line x1="${subTronco}" y1="${inicio}" x2="${subTronco}" y2="${y - 4}" stroke="#d5dbe7" stroke-width="1.5"/>`;
    }
    if (ramas.length) c = `<line x1="${tronco}" y1="${arriba + 38}" x2="${tronco}" y2="${ultimaRama}" stroke="#b8c0d2" stroke-width="2"/>` + c;
    cuerpo += c;
    alto = Math.max(alto, y + 30);
  });
  const W = margen * 2 + estado.proyectos.length * ancho + Math.max(0, estado.proyectos.length - 1) * separacion;
  const leyenda = `<text x="${margen}" y="36" font-size="18" font-weight="700" fill="#1f2533" font-family="${FUENTE}">Relaciones por proyecto</text>
    <text x="${margen}" y="56" font-size="12" fill="#5d667a" font-family="${FUENTE}">Cada columna: proyecto → etiquetas → bloques. Los puntos de color marcan otros proyectos que usan la misma etiqueta.</text>`;
  return { W, H: alto, cuerpo: leyenda + cuerpo };
}
function pintarMapa() {
  const { W, H, cuerpo } = svgMapa(true);
  $("#principal").innerHTML = `<div class="mapa">
    <h1>Relaciones</h1>
    <p class="sub">Qué herramientas, temas o recursos usa cada proyecto, según las etiquetas de sus bloques.
      <button class="boton secundario" id="exportar-mapa">Exportar PNG</button></p>
    <div class="mapa-scroll"><svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${cuerpo}</svg></div></div>`;
  $("#exportar-mapa").onclick = () => descargarPNG(`<rect width="${W}" height="${H}" fill="#ffffff"/>${cuerpo}`, W, H, "relaciones.png");
}

// ---------- Vista: lienzo del proyecto ----------
function camara(p) {
  return (estado.camara[p.id] ||= { x: 40, y: 30, k: 1 });
}

function pintarLienzo() {
  const p = proyectoActual();
  $("#principal").innerHTML = `<div class="lienzo-envoltura">
    <div class="herramientas">
      <h2><span class="punto" style="display:inline-block;background:${esc(p.color)}"></span> ${esc(p.nombre)}</h2>
      <button class="boton" id="agregar">+ Bloque</button>
      <button class="boton secundario" id="ordenar">Ordenar</button>
      <button class="boton secundario" id="encajar">Encajar</button>
      <button class="boton secundario" id="exportar">Exportar PNG</button>
      <button class="boton secundario" id="ajustes">Ajustes del proyecto</button>
      <span class="pista">Doble clic: nuevo bloque · arrastra el círculo azul para conectar · rueda: zoom · Supr: borrar</span>
    </div>
    <svg class="lienzo" id="lienzo"></svg>
  </div>`;
  if (!estado.camara[p.id] && p.bloques.length) encajar(p);
  redibujar();
  const svg = $("#lienzo");
  svg.addEventListener("pointerdown", alPresionar);
  svg.addEventListener("dblclick", alDobleClic);
  svg.addEventListener("wheel", alRueda, { passive: false });
  $("#agregar").onclick = () => {
    const c = camara(p), r = svg.getBoundingClientRect();
    agregarBloque(p, (r.width / 2 - c.x) / c.k - ANCHO_BLOQUE / 2, (r.height / 2 - c.y) / c.k - 40);
  };
  $("#ordenar").onclick = () => { ordenar(p); redibujar(); guardarLuego(p); };
  $("#encajar").onclick = () => { encajar(p); redibujar(); };
  $("#exportar").onclick = () => exportarProyecto(p);
  $("#ajustes").onclick = () => { estado.seleccion = { tipo: "proyecto" }; pintarPanel(); redibujar(); };
}

function redibujar(extra = "") {
  const p = proyectoActual();
  const svg = $("#lienzo");
  if (!p || !svg) return;
  const c = camara(p);
  svg.innerHTML = defsFlechas() +
    `<g transform="translate(${c.x},${c.y}) scale(${c.k})">${contenidoProyecto(p, { interactivo: true })}${extra}</g>` +
    (p.bloques.length ? "" : `<text x="50%" y="45%" text-anchor="middle" font-size="15" fill="#7a8499" font-family="${FUENTE}">Haz doble clic para crear tu primer bloque</text>`);
}

function aMundo(ev) {
  const p = proyectoActual(), c = camara(p);
  const r = $("#lienzo").getBoundingClientRect();
  return { x: (ev.clientX - r.left - c.x) / c.k, y: (ev.clientY - r.top - c.y) / c.k };
}

function nuevoId(p) {
  let n = p.bloques.length + 1;
  while (p.bloques.some((b) => b.id === `b${n}`)) n++;
  return `b${n}`;
}

function agregarBloque(p, x, y) {
  const b = { id: nuevoId(p), titulo: "Nuevo bloque", tipo: "tarea", estado: "pendiente", notas: "", fecha: "", etiquetas: [], x: Math.round(x), y: Math.round(y) };
  p.bloques.push(b);
  estado.seleccion = { tipo: "bloque", id: b.id };
  redibujar(); pintarPanel(true); guardarLuego(p);
}

function alDobleClic(ev) {
  if (ev.target.closest("[data-bloque]")) { pintarPanel(true); return; }
  const m = aMundo(ev);
  agregarBloque(proyectoActual(), m.x - ANCHO_BLOQUE / 2, m.y - 30);
}

function alRueda(ev) {
  ev.preventDefault();
  const p = proyectoActual(), c = camara(p);
  const r = $("#lienzo").getBoundingClientRect();
  const px = ev.clientX - r.left, py = ev.clientY - r.top;
  const k = Math.min(2.5, Math.max(0.25, c.k * (ev.deltaY < 0 ? 1.1 : 1 / 1.1)));
  c.x = px - ((px - c.x) * k) / c.k;
  c.y = py - ((py - c.y) * k) / c.k;
  c.k = k;
  redibujar();
}

function alPresionar(ev) {
  if (ev.button !== 0) return;
  const p = proyectoActual();
  const puerto = ev.target.closest("[data-puerto]");
  const bloque = ev.target.closest("[data-bloque]");
  const conexion = ev.target.closest("[data-conexion]");
  const inicio = { x: ev.clientX, y: ev.clientY };
  if (puerto) {
    estado.gesto = { tipo: "conectar", desde: puerto.dataset.puerto };
  } else if (bloque) {
    const b = p.bloques.find((x) => x.id === bloque.dataset.bloque);
    const m = aMundo(ev);
    estado.gesto = { tipo: "mover", b, dx: m.x - b.x, dy: m.y - b.y, movido: false };
    estado.seleccion = { tipo: "bloque", id: b.id };
    pintarPanel();
  } else if (conexion) {
    estado.seleccion = { tipo: "conexion", id: Number(conexion.dataset.conexion) };
    estado.gesto = null;
    pintarPanel(); redibujar();
    return;
  } else {
    const c = camara(p);
    estado.gesto = { tipo: "paneo", cx: c.x, cy: c.y, inicio };
    estado.seleccion = null;
    pintarPanel();
    $("#lienzo").classList.add("arrastrando");
  }
  redibujar();
  window.addEventListener("pointermove", alMover);
  window.addEventListener("pointerup", alSoltar, { once: true });
}

function alMover(ev) {
  const g = estado.gesto, p = proyectoActual();
  if (!g || !p) return;
  if (g.tipo === "paneo") {
    const c = camara(p);
    c.x = g.cx + ev.clientX - g.inicio.x;
    c.y = g.cy + ev.clientY - g.inicio.y;
    redibujar();
  } else if (g.tipo === "mover") {
    const m = aMundo(ev);
    g.b.x = Math.round(m.x - g.dx);
    g.b.y = Math.round(m.y - g.dy);
    g.movido = true;
    redibujar();
  } else if (g.tipo === "conectar") {
    const a = puntoSalida(p.bloques.find((b) => b.id === g.desde));
    const m = aMundo(ev);
    redibujar(`<path d="${curva(a, m)}" fill="none" stroke="#4f7cff" stroke-width="2" stroke-dasharray="5 4" pointer-events="none"/>`);
  }
}

function alSoltar(ev) {
  window.removeEventListener("pointermove", alMover);
  $("#lienzo")?.classList.remove("arrastrando");
  const g = estado.gesto, p = proyectoActual();
  estado.gesto = null;
  if (!g || !p) return;
  if (g.tipo === "mover" && g.movido) guardarLuego(p);
  if (g.tipo === "conectar") {
    const destino = document.elementFromPoint(ev.clientX, ev.clientY)?.closest("[data-bloque]");
    const hacia = destino?.dataset.bloque;
    if (hacia && hacia !== g.desde && !p.conexiones.some((c) => c.desde === g.desde && c.hacia === hacia)) {
      p.conexiones.push({ desde: g.desde, hacia, texto: "" });
      guardarLuego(p);
    }
  }
  redibujar();
}

function encajar(p) {
  const svg = $("#lienzo"), r = svg.getBoundingClientRect(), l = limites(p);
  const k = Math.min(1.2, Math.max(0.25, Math.min((r.width - 80) / l.w, (r.height - 80) / l.h)));
  estado.camara[p.id] = { k, x: (r.width - l.w * k) / 2 - l.x * k, y: (r.height - l.h * k) / 2 - l.y * k };
}

// Ordena en columnas según el flujo: cada bloque va a la derecha de sus previos.
function ordenar(p) {
  const nivel = {};
  const previos = (id) => p.conexiones.filter((c) => c.hacia === id).map((c) => c.desde);
  const calcular = (id, visitando = new Set()) => {
    if (nivel[id] !== undefined) return nivel[id];
    if (visitando.has(id)) return 0; // ciclo: lo corta
    visitando.add(id);
    const ps = previos(id).filter((x) => p.bloques.some((b) => b.id === x));
    nivel[id] = ps.length ? 1 + Math.max(...ps.map((x) => calcular(x, visitando))) : 0;
    return nivel[id];
  };
  p.bloques.forEach((b) => calcular(b.id));
  const columnas = {};
  p.bloques.forEach((b) => (columnas[nivel[b.id]] ||= []).push(b));
  for (const [n, bloques] of Object.entries(columnas)) {
    let y = 40;
    for (const b of bloques) { b.x = 60 + Number(n) * (ANCHO_BLOQUE + 90); b.y = y; y += altoBloque(b) + 40; }
  }
}

// ---------- Exportar a PNG desde el navegador ----------
function exportarProyecto(p) {
  const l = limites(p), m = 40;
  const W = Math.ceil(l.w + 2 * m), H = Math.ceil(l.h + 2 * m + 40);
  const cuerpo = `<rect width="${W}" height="${H}" fill="#ffffff"/>${defsFlechas()}
    <text x="${m}" y="${m}" font-size="18" font-weight="700" fill="#1f2533" font-family="${FUENTE}">${esc(p.nombre)}</text>
    <g transform="translate(${m - l.x},${m + 30 - l.y})">${contenidoProyecto(p, { interactivo: false })}</g>`;
  descargarPNG(cuerpo, W, H, `flujo-${p.id}.png`);
}

function descargarPNG(cuerpo, W, H, nombre) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${cuerpo}</svg>`;
  const img = new Image();
  img.onload = () => {
    const escala = 2;
    const canvas = document.createElement("canvas");
    canvas.width = W * escala; canvas.height = H * escala;
    const ctx = canvas.getContext("2d");
    ctx.scale(escala, escala);
    ctx.drawImage(img, 0, 0);
    const a = document.createElement("a");
    a.download = nombre;
    a.href = canvas.toDataURL("image/png");
    a.click();
  };
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

// ---------- Panel lateral de edición ----------
function pintarPanel(enfocar = false) {
  const panel = $("#panel");
  const p = proyectoActual();
  const s = estado.seleccion;
  if (estado.vista !== "proyecto" || !p || !s) { panel.classList.add("oculto"); panel.innerHTML = ""; return; }
  panel.classList.remove("oculto");

  if (s.tipo === "bloque") {
    const b = p.bloques.find((x) => x.id === s.id);
    if (!b) { estado.seleccion = null; return pintarPanel(); }
    const opciones = (dic, actual) => Object.entries(dic).map(([k, v]) => `<option value="${k}" ${k === actual ? "selected" : ""}>${v.nombre}</option>`).join("");
    panel.innerHTML = `<h3>Bloque</h3>
      <label>Título</label><textarea id="f-titulo" rows="2">${esc(b.titulo)}</textarea>
      <label>Tipo</label><select id="f-tipo">${opciones(TIPOS, b.tipo)}</select>
      <label>Estado</label><select id="f-estado">${opciones(ESTADOS, b.estado)}</select>
      <label>Dentro de (opcional)</label><select id="f-padre"><option value="">Ninguno: es un tema propio</option>${
        p.bloques.filter((x) => x.id !== b.id && x.padre !== b.id).map((x) => `<option value="${esc(x.id)}" ${x.id === b.padre ? "selected" : ""}>${esc(x.titulo)}</option>`).join("")}</select>
      <div class="ayuda">Si es un subelemento de otro bloque, en Columnas aparece debajo de él.</div>
      <label>Fecha (opcional)</label><input id="f-fecha" type="date" value="${esc(b.fecha)}">
      <label>Etiquetas</label><input id="f-etiquetas" value="${esc((b.etiquetas || []).join(", "))}">
      <div class="ayuda">Separadas por comas: herramientas, temas o recursos. Las verás en Relaciones.</div>
      <label>Notas</label><textarea id="f-notas" rows="6">${esc(b.notas)}</textarea>
      <div class="acciones"><button class="boton peligro" id="f-borrar">Eliminar bloque</button></div>`;
    const cambiar = (campo, valor) => { b[campo] = valor; redibujar(); guardarLuego(p); };
    $("#f-titulo").oninput = (e) => cambiar("titulo", e.target.value);
    $("#f-tipo").onchange = (e) => cambiar("tipo", e.target.value);
    $("#f-estado").onchange = (e) => cambiar("estado", e.target.value);
    $("#f-fecha").onchange = (e) => cambiar("fecha", e.target.value);
    $("#f-padre").onchange = (e) => { if (e.target.value) b.padre = e.target.value; else delete b.padre; guardarLuego(p); };
    $("#f-etiquetas").oninput = (e) => cambiar("etiquetas", e.target.value.split(",").map((x) => x.trim()).filter(Boolean));
    $("#f-notas").oninput = (e) => cambiar("notas", e.target.value);
    $("#f-borrar").onclick = () => borrarSeleccion();
    if (enfocar) { $("#f-titulo").focus(); $("#f-titulo").select(); }
  } else if (s.tipo === "conexion") {
    const c = p.conexiones[s.id];
    if (!c) { estado.seleccion = null; return pintarPanel(); }
    const nombre = (id) => esc(p.bloques.find((b) => b.id === id)?.titulo || id);
    panel.innerHTML = `<h3>Conexión</h3>
      <p>${nombre(c.desde)} → ${nombre(c.hacia)}</p>
      <label>Texto (opcional)</label><input id="f-texto" value="${esc(c.texto)}">
      <div class="acciones"><button class="boton peligro" id="f-borrar">Eliminar conexión</button></div>`;
    $("#f-texto").oninput = (e) => { c.texto = e.target.value; redibujar(); guardarLuego(p); };
    $("#f-borrar").onclick = () => borrarSeleccion();
  } else if (s.tipo === "proyecto") {
    panel.innerHTML = `<h3>Ajustes del proyecto</h3>
      <label>Nombre</label><input id="f-nombre" value="${esc(p.nombre)}">
      <label>Descripción</label><textarea id="f-desc" rows="3">${esc(p.descripcion)}</textarea>
      <label>Color</label><input id="f-color" type="color" value="${esc(p.color)}">
      <label><input id="f-ejemplo" type="checkbox" style="width:auto" ${p.ejemplo ? "checked" : ""}> Marcar como ejemplo</label>
      <div class="ayuda">Archivo: datos/proyectos/${esc(p.id)}.json</div>
      <div class="acciones"><button class="boton peligro" id="f-borrar-proyecto">Eliminar proyecto</button></div>`;
    const cambiar = (campo, valor) => { p[campo] = valor; pintarLateral(); guardarLuego(p); };
    $("#f-nombre").oninput = (e) => { cambiar("nombre", e.target.value); $(".herramientas h2").lastChild.textContent = " " + e.target.value; };
    $("#f-desc").oninput = (e) => cambiar("descripcion", e.target.value);
    $("#f-color").oninput = (e) => cambiar("color", e.target.value);
    $("#f-ejemplo").onchange = (e) => cambiar("ejemplo", e.target.checked);
    $("#f-borrar-proyecto").onclick = async () => {
      if (!confirm(`¿Eliminar "${p.nombre}"? Se borra su archivo (si usas git, puedes recuperarlo).`)) return;
      await api("DELETE", `/api/proyectos/${p.id}`);
      estado.proyectos = estado.proyectos.filter((x) => x.id !== p.id);
      ir("columnas");
    };
  }
}

function borrarSeleccion() {
  const p = proyectoActual(), s = estado.seleccion;
  if (!p || !s) return;
  if (s.tipo === "bloque") {
    p.bloques = p.bloques.filter((b) => b.id !== s.id);
    p.conexiones = p.conexiones.filter((c) => c.desde !== s.id && c.hacia !== s.id);
    p.bloques.forEach((b) => { if (b.padre === s.id) delete b.padre; });
  } else if (s.tipo === "conexion") {
    p.conexiones.splice(s.id, 1);
  } else return;
  estado.seleccion = null;
  redibujar(); pintarPanel(); guardarLuego(p);
}

// ---------- Eventos globales ----------
document.addEventListener("keydown", (ev) => {
  const escribiendo = ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName);
  if (escribiendo || estado.vista !== "proyecto") return;
  if (ev.key === "Delete" || ev.key === "Backspace") { ev.preventDefault(); borrarSeleccion(); }
  if (ev.key === "Escape") { estado.seleccion = null; redibujar(); pintarPanel(); }
});

document.addEventListener("click", (ev) => {
  const ciclar = ev.target.closest("[data-ciclar]");
  if (ciclar) {
    const [pid, bid] = ciclar.dataset.ciclar.split("|");
    const p = estado.proyectos.find((x) => x.id === pid), b = p?.bloques.find((x) => x.id === bid);
    if (b) { b.estado = SIGUIENTE_ESTADO[b.estado] || "en-curso"; guardarLuego(p); pintarColumnas(); }
    return;
  }
  const abrir = ev.target.closest("[data-abrir]");
  if (abrir) { const [pid, bid] = abrir.dataset.abrir.split("|"); ir("proyecto", pid, { tipo: "bloque", id: bid }); return; }
  const agregar = ev.target.closest("[data-agregar]");
  if (agregar) { const p = estado.proyectos.find((x) => x.id === agregar.dataset.agregar); if (p) agregarDesdeColumna(p); return; }
  const destino = ev.target.closest("[data-ir]");
  if (destino) ir("proyecto", destino.dataset.ir);
  const li = ev.target.closest("#lista-proyectos li");
  if (li) ir("proyecto", li.dataset.id);
  const pestana = ev.target.closest(".pestana");
  if (pestana) ir(pestana.dataset.vista);
});

$("#nuevo-proyecto").onclick = async () => {
  const nombre = prompt("Nombre del proyecto:");
  if (!nombre) return;
  const colores = ["#4f7cff", "#22a06b", "#e5a000", "#d6455d", "#8b5cf6", "#0ea5b7"];
  const p = await api("POST", "/api/proyectos", {
    nombre, descripcion: "", color: colores[estado.proyectos.length % colores.length], bloques: [], conexiones: [],
  });
  estado.proyectos.push(p);
  ir("proyecto", p.id);
};

window.addEventListener("hashchange", () => {
  if (estado.ignorarHash) { estado.ignorarHash = false; return; }
  leerRuta(); estado.seleccion = null; pintar();
});

(async function iniciar() {
  try {
    estado.proyectos = await api("GET", "/api/proyectos");
  } catch (e) {
    $("#principal").innerHTML = `<div class="tablero"><h1>No pude conectar con el servidor</h1><p>Abre la app con <code>python servidor.py</code>.</p></div>`;
    return;
  }
  leerRuta();
  pintar();
})();
