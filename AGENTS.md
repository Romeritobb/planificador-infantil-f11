# Reglas Fijas de Planificación — Aranda Riber Infantil C

Este archivo define las reglas permanentes del proyecto para diseñar sesiones, generar `data/semana_actual.json`, mantener `data/historial.json` y respetar la identidad visual de la PWA.

---

## 1. Identidad y colores fijos
- **Club / Equipo:** Aranda Riber Infantil C
- **Equipo propio (`A`):** Azul (`#2563EB`)
- **Porteros (`P`):** Verde (`#16A34A`)
- **Rival (`B`):** Rojo (`#DC2626`)
- **Comodines (`C`):** Amarillo (`#FACC15`, texto oscuro `#090D16`)

---

## 2. Contexto del equipo e instalaciones
- **Categoría:** Infantil (Fútbol 11).
- **Plantilla habitual:** 2 porteros (`POR`) y 18 jugadores de campo (`JUG`) — 20 en total.
- **Horario:** Lunes y Miércoles, **75 minutos exactos** cada sesión.
- **Regla de participación:** Evitar filas largas o jugadores parados. **No hacer ejercicios específicos de porteros**: si el ejercicio requiere porteros se integran; si no, no.
- **Campo disponible para entrenar:** Campo de **Fútbol 7 que ocupa el medio campo de Fútbol 11**. El largo del campo de F7 equivale al ancho del medio campo de F11, por lo que a mitad de una banda larga se encuentra la portería fija de F11.
- **Material:** Material habitual de partido + **una portería supletoria de F11** para enfrentar a la portería fija de F11 cuando la tarea lo requiera.

---

## 3. Estructura metodológica fija (75 min exactos)

### LUNES (Carga física moderada + componente táctico/corrección)
- **Bloque 0 — Pizarra táctica inicial (5–8 min):** Breve charla visual sobre correcciones del último partido y objetivo de la semana. *(Sin animación obligatoria)*
- **Bloque 1 — Activación con intención (12 min):** Rondo, posesión o rueda de pase orientada al principio semanal (ej. 2 grupos simultáneos para cero colas).
- **Bloque 2 — Tarea Principal sectorial/analítica-global (25 min):** Espacios medios, alta densidad de toques y corrección táctica.
- **Bloque 3 — Juego Condicionado (20–23 min):** 10vs10 o formato reducido con reglas de puntuación ligadas al objetivo semanal.
- **Bloque 4 — Vuelta a la calma y feedback (7–10 min):** *(Sin animación obligatoria)*

> Suma obligatoria de `duracionMin` del Lunes = **75 minutos**.

### MIÉRCOLES (Mayor carga física + transferencia real al partido)
- **Bloque 1 — Activación dinámica y competitiva (12–15 min):** Calentamiento con balón a ritmo alto.
- **Bloque 2 — Tarea Principal de alta exigencia (22–25 min):** Espacios amplios, transiciones, oleadas o situaciones reales de F11 con mayor desgaste físico.
- **Bloque 3 — Juego Real Condicionado (25 min):** 10vs10 (9+POR vs 9+POR) en campo entero o 3/4 de campo (adaptado a medio campo F11 con portería supletoria) a ritmo de partido.
- **Bloque 4 — Balón Parado (ABP) + vuelta a la calma (10–12 min):** *(La parte de ABP puede incluir animación si es práctica).*

> Suma obligatoria de `duracionMin` del Miércoles = **75 minutos**.

---

## 4. Memoria y no repetición
- Antes de diseñar un microciclo nuevo, **leer siempre `data/historial.json`**.
- **Prohibido repetir exactamente la misma tarea de las últimas 4 semanas.** Si se repite un objetivo táctico, proponer una variante nueva (cambio de espacio, comodines, superioridad o regla de puntuación).
- Al generar un nuevo `data/semana_actual.json`, **archivar automáticamente el resumen de la semana anterior en `data/historial.json`** (sin borrar nada del histórico). Se puede ejecutar:
  ```powershell
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts/archivar_semana.ps1
  ```

---

## 5. Animaciones tácticas y esquema JSON

### Regla de animación
- **Toda tarea práctica** (excepto pizarra inicial Bloque 0 o estiramientos/vuelta a la calma) debe incluir el objeto `pizarra` con **al menos 4 a 6 pasos (`pasos`)** realistas.
- Coordenadas normalizadas **`0` a `100`** en ambos ejes:
  - `X`: largo del campo (`0` = fondo izquierdo, `100` = fondo derecho).
  - `Y`: ancho del campo (`0` = banda superior, `100` = banda inferior).
- Cada paso debe incluir: `titulo`, `texto` (breve nota explicativa), `duracionMs`, `posiciones` (mapa `jugadorId -> [x, y]`), `balon` (`[x, y]` o `null`) y `flechas` (`pase`, `carrera`, `conduccion`).

### Tipos de terreno soportados (`pizarra.terreno`)
- `"campo_f7_transversal"` — Campo de F7 real del entrenamiento con la portería fija de F11 en la mitad de la banda superior (`x=50, y=0`).
- `"medio_campo_f11"` — Medio campo de F11 horizontal con portería fija en `x=0, y=50` (añadir portería supletoria en `x=100, y=50` con `material`).
- `"campo_completo"` — Campo completo F11 horizontal.
- `"area"` — Zona de área y frontal ampliada (ideal para ABP o finalización).
- `"rectangulo"` — Espacio de juego reducido / rondo configurable con `zonas` y `material`.

### Material soportado (`pizarra.material[].tipo`)
- `"cono"` (`x`, `y`, `color`)
- `"pica"` (`x`, `y`, `color`)
- `"porteria"` (`x`, `y`, `rotacion` en grados, opcional `supletoria: true`)
- `"mini_porteria"` (`x`, `y`, `rotacion` en grados)

### Flechas soportadas (`pasos[].flechas[].tipo`)
- `"pase"` (línea discontinua)
- `"carrera"` (línea continua)
- `"conduccion"` (línea ondulada)

### Esquema `data/semana_actual.json`
```json
{
  "microcicloId": "2026-S52",
  "titulo": "Título del microciclo",
  "fechaInicio": "2026-12-21",
  "fechaFin": "2026-12-27",
  "objetivoSemanal": "Objetivo táctico principal",
  "cargaSemanal": "Media-Alta (RPE 7/10)",
  "plantillaBase": { "porteros": 2, "jugadores": 18 },
  "sesiones": [
    {
      "id": "lunes",
      "dia": "Lunes",
      "fecha": "2026-12-21",
      "objetivoDia": "Objetivo táctico del día",
      "cargaEstimada": "Moderada · 75 min",
      "bloques": [
        {
          "id": "lun-b1",
          "nombre": "Nombre de la tarea",
          "tipo": "Juego de posición",
          "objetivoTactico": "Salida de balón",
          "duracionMin": 12,
          "timer": { "series": 2, "trabajoSeg": 330, "descansoSeg": 60 },
          "espacio": "30x25 m",
          "repartoJugadores": "2 POR + 18 JUG",
          "equipos": [
            { "nombre": "Azul (Aranda Riber)", "color": "A", "jugadores": ["Lucas", "Mario"] },
            { "nombre": "Rojo (Rival)", "color": "B", "jugadores": ["Diego", "Álex"] }
          ],
          "visible_jugadores": true,
          "descripcion_jugador": "Frase breve y motivadora pensada para los jugadores (sin jerga compleja ni críticas del partido anterior).",
          "descripcion": "Descripción breve para cuerpo técnico.",
          "consignas": ["Consigna 1", "Consigna 2", "Consigna 3"],
          "pizarra": {
            "terreno": "campo_f7_transversal",
            "colores": { "A": "#2563EB", "B": "#DC2626", "C": "#FACC15", "P": "#16A34A" },
            "zonas": [],
            "material": [],
            "jugadores": [
              { "id": "P1", "equipo": "P", "etiqueta": "POR", "nombre": "Tibi" },
              { "id": "A4", "equipo": "A", "etiqueta": "DFC", "nombre": "Bruno" }
            ],
            "pasos": [
              {
                "titulo": "Paso 1",
                "texto": "Explicación breve del movimiento.",
                "duracionMs": 2200,
                "posiciones": { "P1": [8, 50], "A4": [26, 30] },
                "balon": [11, 50],
                "flechas": [
                  { "tipo": "pase", "desde": [11, 50], "hasta": [25, 31] }
                ]
              }
            ]
          }
        }
      ]
    }
  ]
}
```

### Esquema `data/historial.json`
```json
{
  "sesiones": [
    {
      "microcicloId": "2026-S51",
      "fecha": "2026-12-14",
      "dia": "Lunes",
      "objetivoDia": "Objetivo de la sesión",
      "tareas": [
        {
          "nombre": "Nombre de la tarea",
          "objetivoTactico": "Objetivo táctico",
          "tipo": "Tipo de tarea",
          "espacio": "35x30 m",
          "duracionMin": 20
        }
      ]
    }
  ]
}
```

### Validación antes de publicar
Antes de hacer `git push` o ejecutar `publicar.bat`, regenerar `data/jugadores.json` con `scripts/generar_jugadores.ps1` y comprobar que `scripts/validar_json.ps1` devuelva código `0`.

---

## 6. Regla de exportación para jugadores (`data/jugadores.json`)
- En cada sesión de `data/semana_actual.json`, **marcar `visible_jugadores: false`** en bloques de pizarra inicial (Bloque 0), charlas, feedback y vuelta a la calma pasiva; y **`visible_jugadores: true`** en tareas prácticas con balón (y ABP cuando aplique).
- En todo bloque con `visible_jugadores: true`, redactar siempre el campo **`descripcion_jugador`**: 1–2 frases sencillas, claras y motivadoras pensadas para jugadores Infantil, sin jerga táctica compleja ni críticas o fallos del partido anterior.
- **Cada vez que se actualice `data/semana_actual.json`, regenerar automáticamente `data/jugadores.json`** ejecutando:
  ```powershell
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts/generar_jugadores.ps1
  ```
- `data/jugadores.json` es de **solo lectura y lista blanca estricta**: contiene únicamente `microcicloId`, `sesiones[].id`, `sesiones[].dia`, `sesiones[].fecha`, `sesiones[].duracionTotalMin` y `sesiones[].ejercicios[]` (`id`, `nombre`, `duracionMin`, `espacio`, `descripcion_jugador` y `pizarra` si existe). Nunca debe incluir bloques ocultos, `consignas`, `objetivoSemanal`, `objetivoDia`, `cargaEstimada`, `descripcion`, `timer`, notas ni historial.

### Esquema `data/jugadores.json`
```json
{
  "microcicloId": "2026-S52",
  "club": "Aranda Riber Infantil C",
  "sesiones": [
    {
      "id": "lunes",
      "dia": "Lunes",
      "fecha": "2026-12-21",
      "duracionTotalMin": 14,
      "ejercicios": [
        {
          "id": "lun-b1-demo",
          "nombre": "Nombre de la tarea",
          "duracionMin": 14,
          "espacio": "Campo F7 transversal",
          "descripcion_jugador": "Explicación corta y motivadora para los jugadores.",
          "equipos": [
            { "nombre": "Azul (Aranda Riber)", "color": "A", "jugadores": ["Lucas", "Mario"] }
          ],
          "pizarra": { "terreno": "...", "colores": {}, "zonas": [], "material": [], "jugadores": [], "pasos": [] }
        }
      ]
    }
  ]
}
```

---

## 7. Reglas de plantilla y reparto de equipos (`data/plantilla.json`)
- **Leer siempre `data/plantilla.json`** antes de generar `data/semana_actual.json` y `data/jugadores.json`.
- Cuando el entrenador indique **bajas** en su mensaje semanal, excluir a esos jugadores del reparto y ajustar las tareas y grupos al número exacto de asistentes.
- Al crear **2 o 3 equipos** para tareas y juegos condicionados, equilibrar siempre porteros y líneas (**`POR`, `DEF`, `MED`, `ATA`, `POL`**) y asignar los nombres concretos a `equipos[]` y a `pizarra.jugadores[]` (`etiqueta`: posición o iniciales, `nombre`: nombre de pila/apodo).
- **Privacidad estricta:** nunca incluir **apellidos** ni **valoraciones de nivel** de jugadores en `plantilla.json`, `semana_actual.json`, `jugadores.json` ni en la web.

### Esquema `data/plantilla.json` (array raíz)
```json
[
  { "id": "p1", "nombre": "Tibi", "pos": "POR", "linea": "POR" },
  { "id": "j1", "nombre": "Bruno", "pos": "DFC", "linea": "DEF" }
]
```
- `pos` válidas: `POR`, `DFC`, `LAT`, `MED`, `DEL`, `POL`.
- `linea` válidas: `POR`, `DEF`, `MED`, `ATA`, `POL`.
- **Posición real en ejercicios:** `"POL"` en `plantilla.json` indica únicamente que el jugador aún no tiene rol fijo en el equipo; en las fichas de cada ejercicio (`pizarra.jugadores[].etiqueta`) debe figurar **siempre la posición real** que ocupa en esa tarea (`POR`, `DFC`, `LAT`, `MED`, `DEL`, etc.), nunca `"POL"`.

---

## 8. Etiquetas para el Adaptador Inteligente Offline (`js/adaptador.js`)
- En cada bloque de `data/semana_actual.json`, añadir siempre:
  - `"formato_base"`: uno de estos valores exactos: `"subgrupos"`, `"2_equipos"`, `"3_equipos"`, `"abp"` o `"sin_balon"`.
  - `"jugadores_previstos"`: `{ "por": X, "jug": Y }` (ej. `{ "por": 2, "jug": 16 }`).
- Estas etiquetas permiten que el adaptador offline de la vista del entrenador (`index.html`) calcule instantáneamente la adaptación exacta de equipos, comodines, porterías y espacio cuando hay bajas de última hora.
