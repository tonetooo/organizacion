# organizacion

Un organizador de proyectos que corre en tu computador. Cada proyecto es un
lienzo donde creas **bloques** (tareas, hitos, recursos, ideas), los conectas
con flechas para armar su flujo de trabajo y les pones **etiquetas** para ver
con qué herramientas o temas se relaciona cada uno.

Todo se guarda en archivos JSON dentro de este repositorio, así que puedes
versionarlo con git, y hay un script que genera imágenes PNG de tus planes.

![Tablero](imagenes/tablero.png)

## Qué tiene

- **Tablero**: todos tus proyectos con su avance, lo que está *listo para
  empezar* (bloques cuyos pasos previos ya están hechos) y lo que tiene fecha.
- **Lienzo por proyecto**: crea, mueve y conecta bloques. Cada bloque tiene
  tipo, estado (pendiente, en curso, hecho), fecha opcional, etiquetas y notas.
- **Relaciones**: un mapa que une cada proyecto con las etiquetas de sus
  bloques, para ver qué proyectos comparten herramientas o temas.
- **Imágenes**: botón *Exportar PNG* en la app, o `exportar.py` para
  generarlas todas de una vez sin abrir el navegador.

![Flujo de ejemplo](imagenes/flujo-hermes.png)

## Instalar

Necesitas Python 3.10 o más nuevo. La app no necesita nada más.

```bash
git clone https://github.com/tonetooo/organizacion.git
cd organizacion
```

Solo para exportar imágenes desde la terminal, instala Pillow (una vez):

```bash
python -m pip install -r requirements.txt
```

En Windows, si `python` no funciona, usa `py` en su lugar.

## Abrir la app

```bash
python servidor.py
```

Se abre sola en el navegador en <http://localhost:8000>. Para detenerla,
presiona `Ctrl+C` en la terminal.

Opciones: `python servidor.py --puerto 8080` para usar otro puerto, y
`--sin-navegador` para que no abra el navegador.

## Cómo se usa el lienzo

| Quieres | Haz esto |
| --- | --- |
| Crear un bloque | Doble clic en un espacio vacío, o el botón **+ Bloque** |
| Editar un bloque | Clic en el bloque y cambia los campos del panel derecho |
| Moverlo | Arrástralo |
| Conectar dos bloques | Arrastra el círculo azul del borde derecho hasta otro bloque |
| Ponerle texto a una flecha | Clic en la flecha y escribe en el panel |
| Borrar | Selecciona el bloque o la flecha y presiona `Supr` |
| Moverte por el lienzo | Arrastra el fondo; usa la rueda del mouse para acercar o alejar |
| Ordenar el flujo en columnas | Botón **Ordenar** |
| Cambiar nombre, color o borrar el proyecto | Botón **Ajustes del proyecto** |

Los cambios se guardan solos (arriba a la derecha dice *Guardado*).

## Dónde quedan tus datos

Cada proyecto es un archivo en `datos/proyectos/`, por ejemplo
`datos/proyectos/hermes.json`:

```json
{
  "nombre": "Proyecto HERMES",
  "descripcion": "La placa y el servidor del nodo.",
  "color": "#e5a000",
  "bloques": [
    {
      "id": "b1", "titulo": "Placa", "tipo": "recurso", "estado": "pendiente",
      "fecha": "", "etiquetas": ["electrónica"], "notas": "", "x": 60, "y": 60
    }
  ],
  "conexiones": [{ "desde": "b1", "hacia": "b3", "texto": "" }]
}
```

- `tipo`: `tarea`, `hito`, `recurso` o `idea`.
- `estado`: `pendiente`, `en-curso` o `hecho`.
- `fecha`: vacía o con formato `AAAA-MM-DD`.

Puedes editar estos archivos a mano (o pedirle a Claude que los edite) y
recargar la página. Para crear un proyecto nuevo, usa **+ Nuevo proyecto** en
la app o copia uno de estos archivos con otro nombre.

Los cuatro proyectos que vienen están marcados como **ejemplo**: sus pasos son
genéricos y no tienen fechas. Cámbialos por los tuyos y desmarca *ejemplo* en
**Ajustes del proyecto**.

## Exportar imágenes

```bash
python exportar.py                     # tablero, relaciones y un flujo por proyecto
python exportar.py --proyecto hermes   # solo un proyecto
```

Las imágenes quedan en `imagenes/`.

## Archivos

```
servidor.py           servidor local (solo biblioteca estándar de Python)
exportar.py           genera las imágenes PNG (usa Pillow)
web/                  la app: index.html, app.js, estilos.css
datos/proyectos/      un archivo JSON por proyecto
imagenes/             imágenes exportadas
```

## Ojo: este repositorio es público

Cualquiera puede ver lo que subas aquí, incluidos tus proyectos y notas. Si
vas a guardar cosas personales, conviene hacerlo privado en GitHub:
*Settings → General → Danger Zone → Change repository visibility*.
