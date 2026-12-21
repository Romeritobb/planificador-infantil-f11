# Aranda Riber Infantil C · Cuaderno Táctico PWA

PWA mobile-first (HTML/CSS/JS sin build ni dependencias) con cuaderno de entrenamientos, cronómetro de series/descansos, historial buscable y pizarra táctica animada 2D con dibujo libre.

## Estructura
- `index.html`, `css/styles.css`, `js/` — Vista del cuerpo técnico, cronómetro y motor Canvas 2D.
- `jugadores.html`, `js/jugadores.js` — Vista independiente de solo lectura para jugadores (sin menús, sin historial y sin datos internos).
- `data/plantilla.json` — Plantilla de los 20 jugadores (`{ id, nombre, pos, linea }`) usando solo nombre de pila/apodo (sin apellidos ni valoraciones).
- `data/semana_actual.json` — Microciclo activo (Lunes y Miércoles).
- `data/jugadores.json` — Versión ligera y pública generada automáticamente con solo bloques `visible_jugadores: true`, `descripcion_jugador` y reparto de petos.
- `data/historial.json` — Registro histórico para búsquedas y evitar repeticiones.
- `manifest.json`, `sw.js`, `icons/` — Soporte PWA instalable y offline (`Network-First` para los JSON).
- `scripts/generar_jugadores.ps1` — Regenera `data/jugadores.json` aplicando lista blanca estricta.
- `archivar_semana.bat` — Archiva `semana_actual.json` en `historial.json` sin duplicar.
- `publicar.bat` — Regenera `data/jugadores.json`, valida los JSON y hace `git add / commit / push` a GitHub Pages.
- `AGENTS.md` — Reglas permanentes de planificación para Aranda Riber Infantil C (colores, plantilla 2 POR + 18 JUG, campo F7 transversal / medio campo F11 con portería supletoria, estructura fija de 75 min, esquema JSON y regla de exportación para jugadores).

## Flujo semanal en Windows
1. **Cerrar semana anterior:** ejecuta `archivar_semana.bat` (mueve el resumen de `data/semana_actual.json` a `data/historial.json`).
2. **Preparar nueva semana:** edita o genera el nuevo `data/semana_actual.json` siguiendo `AGENTS.md` (con `visible_jugadores` y `descripcion_jugador`).
3. **Publicar:** ejecuta `publicar.bat`. Primero regenera `data/jugadores.json` con `scripts/generar_jugadores.ps1`, valida sintaxis, coherencia y ausencia de datos internos con `scripts/validar_json.ps1`, y luego sube los cambios a GitHub.

## Compartir con jugadores por WhatsApp
1. En la vista de entrenador, selecciona **Lunes** o **Miércoles**.
2. Pulsa **📲 Pasar Lunes/Miércoles a jugadores**.
3. Se copia al portapapeles un mensaje corto para WhatsApp con el listado de ejercicios visibles (sin pizarra inicial, feedback ni consignas) y el enlace directo `jugadores.html?dia=lunes` (o `miercoles`).
4. Al abrir ese enlace en el móvil, los jugadores ven únicamente la secuencia de ejercicios del día, el reparto de petos y la animación 2D en modo solo lectura (**Play/Pausa**, **Reiniciar** y toggle **Nombres**).
5. Con el selector **¿Quién eres?** de la parte superior, cada jugador elige su nombre para resaltar su peto y su ficha con un halo dorado en las animaciones.

## Asistencia, faltas privadas y reparto de equipos (solo entrenador)
En la pestaña **Asistencia / Faltas**:
- Toma automáticamente la fecha de Lunes/Miércoles (editable) y pre-desmarca a quienes no estén asignados en esa sesión.
- Para cada baja puedes elegir en 1 toque el motivo: **Justificada**, **Lesión** o **Sin avisar** y pulsar **💾 Guardar asistencia del día** (si ya existe esa fecha, actualiza sin duplicar).
- Todo el historial de faltas se guarda **exclusivamente en `localStorage`** de tu navegador (nunca se escribe en los JSON del repositorio ni se muestra en `jugadores.html`).
- Al pie de la pestaña puedes **exportar/importar copia `.json`** (para cambiar de móvil) y **exportar tabla resumen en `.csv`** para Excel o Google Sheets.
- Pulsa **⚖️ 2 equipos** o **⚖️ 3 equipos** para equilibrar automáticamente a los presentes por `linea` (`POR`, `DEF`, `MED`, `ATA`, `POL`).
- Pulsa en dos jugadores de equipos distintos para intercambiarlos.
- Los cambios se reflejan **al instante** en los repartos de petos y en los nombres de las pizarras 2D (con botón **↺ Reparto original** para volver a `semana_actual.json`).
- Pulsa **📋 Copiar petos WhatsApp** para copiar el reparto listo para pegar en el grupo.

## Puesta en marcha en GitHub Pages
1. Crea un repositorio en GitHub (ej. `pizarra-aranda-infantil-c`).
2. En esta carpeta ejecuta:
   ```cmd
   git init -b main
   git remote add origin https://github.com/TU_USUARIO/pizarra-aranda-infantil-c.git
   ```
3. Ejecuta `publicar.bat` para hacer la primera subida.
4. En GitHub → **Settings → Pages → Build and deployment**, elige **Deploy from a branch** → `main` / `/ (root)`.
5. Abre la URL en el móvil y pulsa **Añadir a pantalla de inicio**.

## Probar en local
Los navegadores bloquean `fetch()` y Service Workers si abres `index.html` con doble clic (`file://`). Para probar en local sirve la carpeta por HTTP (por ejemplo con `npx serve`, `python -m http.server` o la extensión Live Server de tu editor).

## Controles destacados
- **Modo Oscuro / Sol:** botón superior derecho para ver bien con focos nocturnos o sol directo.
- **Pizarra táctica 2D:** Play/Pausa, paso anterior/siguiente, reiniciar, velocidad `0.5x / 1x / 1.5x`, selector de pasos, botón **Pantalla completa** (mantiene pasos y trazos al girar el móvil) y modo **Dibujar** con colores, deshacer y borrar.
- **Cronómetro integrado:** soporte de series/descansos, aviso sonoro + vibración y bloqueo de pantalla encendida (*Wake Lock*).
- **Notas y check:** se guardan automáticamente en el móvil y se exportan con **Exportar notas**.
