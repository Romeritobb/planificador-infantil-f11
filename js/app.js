/* ==========================================================================
   Aranda Riber Infantil C · Aplicación principal PWA
   ========================================================================== */

(function () {
  'use strict';

  const STORAGE_THEME = 'aranda_theme';
  const state = {
    weekData: null,
    historyData: null,
    activeView: 'semana',
    activeDayId: null,
    doneMap: {},
    notesMap: {},
    timers: [],
    boards: new Map(), // blockId -> TacticalBoard
    blockRefs: new Map(), // blockId -> { block, equiposContainer }
    openBlocks: new Set(),
    fsContext: null, // { board, sourceBoard, block }
    attendance: null,
    liveTeams: null,
    playersById: new Map()
  };

  // Referencias DOM
  const $ = (id) => document.getElementById(id);
  const $networkDot = $('network-dot');
  const $networkLabel = $('network-label');
  const $banner = $('global-banner');
  const $btnRefresh = $('btn-refresh');
  const $btnTheme = $('btn-theme');
  const $themeIcon = $('theme-icon');
  const $themeLabel = $('theme-label');
  const $metaTheme = $('meta-theme-color');

  const $tabSemana = $('tab-semana');
  const $tabAsistencia = $('tab-asistencia');
  const $tabHistorial = $('tab-historial');
  const $viewSemana = $('view-semana');
  const $viewAsistencia = $('view-asistencia');
  const $viewHistorial = $('view-historial');

  const $weekId = $('week-id');
  const $weekDates = $('week-dates');
  const $weekTitle = $('week-title');
  const $weekObjective = $('week-objective');
  const $weekLoad = $('week-load');
  const $weekSquad = $('week-squad');
  const $weekProgress = $('week-progress');
  const $btnExportNotes = $('btn-export-notes');

  const $daySelector = $('day-selector');
  const $daySummary = $('day-summary');
  const $dayDate = $('day-date');
  const $dayObjective = $('day-objective');
  const $dayLoad = $('day-load');
  const $dayTotalMin = $('day-total-min');
  const $btnSharePlayers = $('btn-share-players');
  const $shareHint = $('share-hint');
  const $blocksContainer = $('blocks-container');

  const $historySearch = $('history-search');
  const $historyObjective = $('history-objective');
  const $historyType = $('history-type');
  const $historyCount = $('history-count');
  const $btnClearFilters = $('btn-clear-filters');
  const $historyContainer = $('history-container');

  const $fsModal = $('board-fullscreen-modal');
  const $fsTitle = $('fs-title');
  const $fsTerrainBadge = $('fs-terrain-badge');
  const $fsHost = $('fs-board-host');
  const $btnFsClose = $('btn-fs-close');

  // ------------------- Utilidades -------------------

  function normalizeText(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatDateShort(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '';
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  }

  function showBanner(msg, isError = false) {
    if (!msg) {
      $banner.hidden = true;
      return;
    }
    $banner.hidden = false;
    $banner.textContent = msg;
    $banner.classList.toggle('is-error', isError);
  }

  function updateNetworkUI() {
    const online = navigator.onLine;
    $networkDot.classList.toggle('is-online', online);
    $networkDot.classList.toggle('is-offline', !online);
    $networkLabel.textContent = online ? 'En línea · listo offline' : 'Sin conexión (caché local)';
  }

  // ------------------- Tema Oscuro / Sol -------------------

  function applyTheme(theme) {
    const finalTheme = theme === 'sun' ? 'sun' : 'dark';
    document.documentElement.setAttribute('data-theme', finalTheme);
    localStorage.setItem(STORAGE_THEME, finalTheme);
    if (finalTheme === 'sun') {
      $themeIcon.textContent = '🌙';
      $themeLabel.textContent = 'Oscuro';
      $btnTheme.title = 'Cambiar a modo Oscuro';
      $metaTheme.setAttribute('content', '#1E40AF');
    } else {
      $themeIcon.textContent = '☀️';
      $themeLabel.textContent = 'Sol';
      $btnTheme.title = 'Cambiar a modo Sol';
      $metaTheme.setAttribute('content', '#090E1A');
    }
  }

  // ------------------- Persistencia local -------------------

  function loadWeekLocalState(microcicloId) {
    const id = microcicloId || 'default';
    try {
      state.doneMap = JSON.parse(localStorage.getItem(`aranda_done_${id}`) || '{}');
    } catch {
      state.doneMap = {};
    }
    try {
      state.notesMap = JSON.parse(localStorage.getItem(`aranda_notes_${id}`) || '{}');
    } catch {
      state.notesMap = {};
    }
  }

  function saveDoneMap() {
    const id = state.weekData?.microcicloId || 'default';
    try {
      localStorage.setItem(`aranda_done_${id}`, JSON.stringify(state.doneMap));
    } catch {}
  }

  function saveNotesMap() {
    const id = state.weekData?.microcicloId || 'default';
    try {
      localStorage.setItem(`aranda_notes_${id}`, JSON.stringify(state.notesMap));
    } catch {}
  }

  function updateWeekProgress() {
    const sesiones = state.weekData?.sesiones || [];
    let total = 0;
    let done = 0;
    for (const s of sesiones) {
      for (const b of s.bloques || []) {
        total += 1;
        if (state.doneMap[b.id]) done += 1;
      }
    }
    $weekProgress.textContent = `${done} / ${total}`;
  }

  function exportNotes() {
    if (!state.weekData) return;
    const w = state.weekData;
    const lines = [
      `ARANDA RIBER INFANTIL C - NOTAS DE ENTRENAMIENTO`,
      `Microciclo: ${w.microcicloId} | ${w.titulo || ''}`,
      `Fechas: ${formatDateShort(w.fechaInicio)} - ${formatDateShort(w.fechaFin)}`,
      `Objetivo semanal: ${w.objetivoSemanal || ''}`,
      ''
    ];

    for (const s of w.sesiones || []) {
      lines.push(`=== ${String(s.dia || '').toUpperCase()} (${formatDateShort(s.fecha)}) ===`);
      lines.push(`Objetivo: ${s.objetivoDia || ''}`);
      for (const b of s.bloques || []) {
        const mark = state.doneMap[b.id] ? '[X]' : '[ ]';
        lines.push(`  ${mark} ${b.nombre} (${b.duracionMin || 0} min)`);
        const note = (state.notesMap[b.id] || '').trim();
        if (note) {
          lines.push(`      Nota: ${note}`);
        }
      }
      lines.push('');
    }

    const text = lines.join('\n');
    const filename = `notas_${w.microcicloId || 'microciclo'}.txt`;
    try {
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showBanner(`Notas exportadas en ${filename}.`);
      setTimeout(() => showBanner(''), 3000);
    } catch {
      if (navigator.clipboard) {
        navigator.clipboard.writeText(text).then(() => {
          showBanner('Notas copiadas al portapapeles.');
          setTimeout(() => showBanner(''), 3000);
        });
      }
    }
  }

  // ------------------- Carga de JSON -------------------

  async function fetchJson(path) {
    const res = await fetch(path, { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} al cargar ${path}`);
    }
    return res.json();
  }

  async function loadData(isManualRefresh = false) {
    if (isManualRefresh) {
      showBanner('Actualizando datos…');
    }
    const errors = [];

    try {
      state.weekData = await fetchJson('./data/semana_actual.json');
      loadWeekLocalState(state.weekData.microcicloId);
    } catch (err) {
      errors.push(err.message);
    }

    try {
      state.historyData = await fetchJson('./data/historial.json');
    } catch (err) {
      errors.push(err.message);
    }

    if (errors.length > 0) {
      const isFileProto = window.location.protocol === 'file:';
      const extra = isFileProto
        ? ' Las PWAs no pueden cargar JSON desde file://; ábrela con servidor HTTP local o GitHub Pages.'
        : ' Comprueba la conexión o valida los JSON con scripts/validar_json.ps1.';
      showBanner(`No se pudieron cargar los datos (${errors.join(' · ')}).${extra}`, true);
    } else if (isManualRefresh) {
      showBanner('Datos actualizados correctamente.');
      setTimeout(() => showBanner(''), 2500);
    } else {
      showBanner('');
    }

    if (state.weekData) {
      renderWeek();
    }
    if (state.historyData) {
      populateHistoryFilters();
      renderHistory();
    }
  }

  // ------------------- Render Vista Semana -------------------

  function destroyActiveDayWidgets() {
    for (const t of state.timers) t.destroy();
    state.timers = [];
    for (const b of state.boards.values()) b.destroy();
    state.boards.clear();
    state.blockRefs.clear();
  }

  function posAffinityScore(slotLabel, player) {
    const lbl = String(slotLabel || '').toUpperCase();
    const pos = String(player?.pos || '').toUpperCase();
    const lin = String(player?.linea || '').toUpperCase();
    if (lbl === pos) return 4;
    if ((lbl === 'DFC' || lbl === 'LAT') && lin === 'DEF') return 3;
    if (lbl === 'MED' && lin === 'MED') return 3;
    if (lbl === 'DEL' && lin === 'ATA') return 3;
    if ((lbl === 'POL' || lbl === 'LAT' || lbl === 'DEL') && lin === 'POL') return 2;
    return 1;
  }

  function assignSlotsFromPool(slots, poolPlayers) {
    const remaining = poolPlayers.slice();
    const assigned = new Map();
    const unassignedSlots = [];

    // Coincidencia greedy por afinidad de posición
    for (const slot of slots) {
      if (remaining.length === 0) {
        unassignedSlots.push(slot);
        continue;
      }
      let bestIdx = 0;
      let bestScore = -1;
      for (let i = 0; i < remaining.length; i++) {
        const sc = posAffinityScore(slot.etiqueta, remaining[i]);
        if (sc > bestScore) {
          bestScore = sc;
          bestIdx = i;
        }
      }
      const chosen = remaining.splice(bestIdx, 1)[0];
      const realLabel = chosen.pos === 'POL'
        ? (slot.etiqueta && slot.etiqueta !== 'POL' ? slot.etiqueta : 'LAT')
        : chosen.pos;
      assigned.set(slot.id, {
        ...slot,
        etiqueta: realLabel,
        nombre: chosen.nombre,
        oculto: false
      });
    }

    return { assigned, unassignedSlots, leftoverPlayers: remaining };
  }

  function buildLiveTaskMapping(block) {
    if (!state.liveTeams || !Array.isArray(state.liveTeams) || state.liveTeams.length === 0) {
      return {
        isLive: false,
        equipos: block.equipos || [],
        pizarraJugadores: block.pizarra?.jugadores || []
      };
    }

    const resolvePlayers = (team) => (team.playerIds || [])
      .map((id) => state.playersById.get(id))
      .filter(Boolean);

    const equipos = state.liveTeams.map((t) => ({
      nombre: t.nombre,
      color: t.color,
      jugadores: resolvePlayers(t).map((p) => p.nombre)
    }));

    const origJug = block.pizarra?.jugadores || [];
    if (origJug.length === 0) {
      return { isLive: true, equipos, pizarraJugadores: [] };
    }

    const assignedById = new Map();
    const byColor = new Map();
    for (const t of state.liveTeams) {
      byColor.set(t.color, resolvePlayers(t));
    }

    const porPresentes = [];
    for (const list of byColor.values()) {
      for (const p of list) {
        if (p.linea === 'POR') porPresentes.push(p);
      }
    }

    const gkSlots = origJug.filter((j) => j.equipo === 'P');
    const fieldA = origJug.filter((j) => j.equipo === 'A');
    const fieldB = origJug.filter((j) => j.equipo === 'B');
    const fieldC = origJug.filter((j) => j.equipo === 'C');

    // Porteros presentes primero solo si la tarea tiene fichas de portero
    const usedGkNames = new Set();
    if (gkSlots.length > 0) {
      const gkRes = assignSlotsFromPool(gkSlots, porPresentes);
      for (const [k, v] of gkRes.assigned.entries()) {
        assignedById.set(k, v);
        usedGkNames.add(v.nombre);
      }
      for (const slot of gkRes.unassignedSlots) {
        assignedById.set(slot.id, { ...slot, oculto: true });
      }
    }

    // En tareas sin porteros (gkSlots === 0), excluir POR para no desplazar jugadores de campo
    const fieldOnly = (list) => list.filter((p) => (
      gkSlots.length === 0
        ? p.linea !== 'POR'
        : !(p.linea === 'POR' && usedGkNames.has(p.nombre))
    ));

    const poolA = fieldOnly(byColor.get('A') || []);
    const poolB = fieldOnly(byColor.get('B') || []);
    const poolC = fieldOnly(byColor.get('C') || []);

    const unassignedSlots = [];
    const leftoverPlayers = [];
    const record = (res) => {
      for (const [k, v] of res.assigned.entries()) assignedById.set(k, v);
      unassignedSlots.push(...res.unassignedSlots);
      leftoverPlayers.push(...res.leftoverPlayers);
    };

    if (poolC.length > 0 && fieldC.length === 0) {
      // Caso A: 3 equipos en vivo en una tarea de 2 colores
      const extraA = [];
      const extraB = [];
      poolC.forEach((p, idx) => (idx % 2 === 0 ? extraA : extraB).push(p));
      record(assignSlotsFromPool(fieldA, poolA.concat(extraA)));
      record(assignSlotsFromPool(fieldB, poolB.concat(extraB)));
    } else if (poolC.length === 0 && fieldC.length > 0 && fieldB.length === 0) {
      // Caso B: 2 equipos en vivo en una tarea A + C (ej. 4 carriles sin rojo)
      record(assignSlotsFromPool(fieldA, poolA));
      record(assignSlotsFromPool(fieldC, poolB));
    } else if (poolC.length === 0 && fieldC.length > 0 && fieldB.length > 0) {
      // Caso C: 2 equipos en vivo en una tarea A + B + C (ej. doble sector 5v2)
      const resA = assignSlotsFromPool(fieldA, poolA);
      const resB = assignSlotsFromPool(fieldB, poolB);
      for (const [k, v] of resA.assigned.entries()) assignedById.set(k, v);
      for (const [k, v] of resB.assigned.entries()) assignedById.set(k, v);
      unassignedSlots.push(...resA.unassignedSlots, ...resB.unassignedSlots);
      record(assignSlotsFromPool(fieldC, resA.leftoverPlayers.concat(resB.leftoverPlayers)));
    } else {
      // Caso D: coincidencia directa de colores (ej. 3 equipos con C o 2 equipos sin C)
      record(assignSlotsFromPool(fieldA, poolA));
      record(assignSlotsFromPool(fieldB, poolB));
      record(assignSlotsFromPool(fieldC, poolC));
    }

    // Pasada final de reparto: cubrir cualquier ficha libre con los jugadores sobrantes
    if (unassignedSlots.length > 0) {
      const spillRes = assignSlotsFromPool(unassignedSlots, leftoverPlayers);
      for (const [k, v] of spillRes.assigned.entries()) assignedById.set(k, v);
      for (const slot of spillRes.unassignedSlots) {
        assignedById.set(slot.id, { ...slot, oculto: true });
      }
    }

    const mapped = origJug.map((j) => assignedById.get(j.id) || j);
    return { isLive: true, equipos, pizarraJugadores: mapped };
  }

  function renderBlockTeamsSection(container, block) {
    if (!container) return;
    const mapping = buildLiveTaskMapping(block);
    const list = Array.isArray(mapping.equipos) ? mapping.equipos : [];
    if (list.length === 0) {
      container.hidden = true;
      container.innerHTML = '';
      return;
    }

    container.hidden = false;
    const eqHtml = list.map((eq) => {
      const colKey = ['A', 'B', 'C', 'P'].includes(eq.color) ? eq.color : 'A';
      const chips = (eq.jugadores || []).map((nm) => `<span class="team-player-chip">${escapeHtml(nm)}</span>`).join('');
      return `
        <div class="task-team-box team-color-${colKey}">
          <div class="team-box-head">
            <strong><i class="dot dot-${colKey.toLowerCase()}"></i>${escapeHtml(eq.nombre || 'Equipo')}</strong>
            <span class="badge badge-neutral">${(eq.jugadores || []).length}</span>
          </div>
          <div class="team-chips-wrap">${chips}</div>
        </div>
      `;
    }).join('');
    const liveBadge = mapping.isLive ? ' <span class="badge badge-ok">En vivo · Asistencia</span>' : '';
    container.innerHTML = `
      <div class="board-section-title">Reparto de petos / grupos${liveBadge}</div>
      <div class="task-teams-grid">${eqHtml}</div>
    `;
  }

  function applyLiveTeamsToWeekUI() {
    for (const [blockId, ref] of state.blockRefs.entries()) {
      renderBlockTeamsSection(ref.equiposContainer, ref.block);
      const board = state.boards.get(blockId);
      if (board && ref.block.pizarra) {
        const mapping = buildLiveTaskMapping(ref.block);
        board.updatePlayers(mapping.pizarraJugadores);
      }
    }
    if (state.fsContext && state.fsContext.block?.pizarra) {
      const mapping = buildLiveTaskMapping(state.fsContext.block);
      state.fsContext.board.updatePlayers(mapping.pizarraJugadores);
    }
  }

  function renderWeek() {
    const w = state.weekData;
    $weekId.textContent = w.microcicloId || 'Semana';
    $weekDates.textContent = `${formatDateShort(w.fechaInicio)} – ${formatDateShort(w.fechaFin)}`;
    $weekTitle.textContent = w.titulo || 'Microciclo activo';
    $weekObjective.textContent = w.objetivoSemanal || '';
    $weekLoad.textContent = w.cargaSemanal || '—';
    const por = w.plantillaBase?.porteros ?? 2;
    const jug = w.plantillaBase?.jugadores ?? 18;
    $weekSquad.textContent = `${por} POR + ${jug} JUG (${por + jug})`;
    updateWeekProgress();

    const sesiones = Array.isArray(w.sesiones) ? w.sesiones : [];
    if (sesiones.length === 0) {
      $daySelector.innerHTML = '';
      $daySummary.hidden = true;
      $blocksContainer.innerHTML = '<div class="card empty-state">No hay sesiones en semana_actual.json.</div>';
      return;
    }

    if (!state.activeDayId || !sesiones.some((s) => s.id === state.activeDayId)) {
      state.activeDayId = sesiones[0].id;
    }

    $daySelector.innerHTML = '';
    for (const s of sesiones) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.role = 'tab';
      btn.className = 'day-btn' + (s.id === state.activeDayId ? ' is-active' : '');
      btn.setAttribute('aria-selected', String(s.id === state.activeDayId));
      btn.innerHTML = `<strong>${escapeHtml(s.dia || s.id)}</strong><span>${escapeHtml(formatDateShort(s.fecha))} · ${(s.bloques || []).length} bloque(s)</span>`;
      btn.addEventListener('click', () => {
        if (state.activeDayId === s.id) return;
        state.activeDayId = s.id;
        state.openBlocks.clear();
        renderWeek();
      });
      $daySelector.appendChild(btn);
    }

    const activeSession = sesiones.find((s) => s.id === state.activeDayId) || sesiones[0];
    renderDay(activeSession);
  }

  function renderDay(session) {
    destroyActiveDayWidgets();

    const bloques = Array.isArray(session.bloques) ? session.bloques : [];
    const totalMin = bloques.reduce((acc, b) => acc + (Number(b.duracionMin) || 0), 0);

    $daySummary.hidden = false;
    $dayDate.textContent = `${session.dia || ''} · ${formatDateShort(session.fecha)}`;
    $dayObjective.textContent = session.objetivoDia || '';
    $dayLoad.textContent = session.cargaEstimada || 'Carga media';
    $dayTotalMin.textContent = `${totalMin} min`;

    if (state.attendance && typeof state.attendance.setSessionContext === 'function') {
      state.attendance.setSessionContext(session);
    }

    const visibleBlocks = bloques.filter((b) => b.visible_jugadores === true);
    if ($btnSharePlayers) {
      $btnSharePlayers.textContent = `📲 Pasar ${session.dia || 'día'} a jugadores`;
      $btnSharePlayers.disabled = visibleBlocks.length === 0;
    }
    if ($shareHint) {
      $shareHint.textContent = visibleBlocks.length > 0
        ? `${visibleBlocks.length} ejercicio${visibleBlocks.length === 1 ? '' : 's'} visible${visibleBlocks.length === 1 ? '' : 's'} · listo para WhatsApp`
        : 'Sin ejercicios marcados como visibles para jugadores';
    }

    $blocksContainer.innerHTML = '';
    if (bloques.length === 0) {
      $blocksContainer.innerHTML = '<div class="card empty-state">Sin bloques definidos para este día.</div>';
      return;
    }

    // Abrir por defecto el primer bloque para mostrar la pizarra de inmediato
    if (state.openBlocks.size === 0) {
      state.openBlocks.add(bloques[0].id);
    }

    for (const block of bloques) {
      const card = createBlockCard(block);
      $blocksContainer.appendChild(card);
    }
  }

  function createBlockCard(block) {
    const isOpen = state.openBlocks.has(block.id);
    const isDone = Boolean(state.doneMap[block.id]);

    const card = document.createElement('article');
    card.className = `block-card${isOpen ? ' is-open' : ''}${isDone ? ' is-done' : ''}`;
    card.dataset.blockId = block.id;

    // Header
    const header = document.createElement('div');
    header.className = 'block-header';

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'block-toggle';
    toggle.setAttribute('aria-expanded', String(isOpen));
    toggle.innerHTML = `
      <div class="block-toggle-main">
        <div class="block-top-meta">
          <span class="badge badge-club">${escapeHtml(block.tipo || 'Tarea')}</span>
          <span class="badge badge-neutral">${escapeHtml(block.duracionMin || 0)} min</span>
          ${block.objetivoTactico ? `<span class="badge badge-ok">${escapeHtml(block.objetivoTactico)}</span>` : ''}
          ${block.visible_jugadores === false ? '<span class="badge badge-internal">Solo cuerpo técnico</span>' : ''}
        </div>
        <h3 class="block-title">${escapeHtml(block.nombre || 'Bloque')}</h3>
      </div>
      <span class="block-chevron" aria-hidden="true">▾</span>
    `;

    const checkLabel = document.createElement('label');
    checkLabel.className = 'done-check-wrap';
    checkLabel.title = 'Marcar bloque completado';
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.className = 'done-check';
    check.checked = isDone;
    check.setAttribute('aria-label', `Marcar ${block.nombre} como completado`);
    check.addEventListener('change', () => {
      state.doneMap[block.id] = check.checked;
      card.classList.toggle('is-done', check.checked);
      saveDoneMap();
      updateWeekProgress();
    });
    checkLabel.appendChild(check);

    header.appendChild(toggle);
    header.appendChild(checkLabel);
    card.appendChild(header);

    // Body
    const body = document.createElement('div');
    body.className = 'block-body';
    body.hidden = !isOpen;

    // Especificaciones
    const specs = document.createElement('div');
    specs.className = 'block-specs';
    specs.innerHTML = `
      <div class="meta-pill">
        <span class="meta-k">Espacio</span>
        <span class="meta-v">${escapeHtml(block.espacio || '—')}</span>
      </div>
      <div class="meta-pill">
        <span class="meta-k">Reparto jugadores</span>
        <span class="meta-v">${escapeHtml(block.repartoJugadores || '—')}</span>
      </div>
    `;
    body.appendChild(specs);

    // Descripción
    if (block.descripcion) {
      const desc = document.createElement('p');
      desc.className = 'block-desc';
      desc.textContent = block.descripcion;
      body.appendChild(desc);
    }

    // Consignas
    if (Array.isArray(block.consignas) && block.consignas.length > 0) {
      const cBox = document.createElement('div');
      cBox.className = 'consignas-box';
      const items = block.consignas.map((c) => `<li>${escapeHtml(c)}</li>`).join('');
      cBox.innerHTML = `
        <div class="consignas-title">3 consignas clave del entrenador</div>
        <ul class="consignas-list">${items}</ul>
      `;
      body.appendChild(cBox);
    }

    // Reparto de petos / equipos (sincronizado con Asistencia en vivo)
    const eqWrap = document.createElement('div');
    eqWrap.className = 'task-teams-section';
    renderBlockTeamsSection(eqWrap, block);
    body.appendChild(eqWrap);

    state.blockRefs.set(block.id, { block, equiposContainer: eqWrap });

    // Cronómetro
    const timerEl = document.createElement('div');
    body.appendChild(timerEl);
    const timer = new window.BlockTimer(block.timer, block.duracionMin, timerEl);
    state.timers.push(timer);

    // Pizarra táctica animada (si existe)
    let boardHost = null;
    const ensureBoard = () => {
      if (!block.pizarra || !boardHost) return;
      if (state.boards.has(block.id)) {
        requestAnimationFrame(() => state.boards.get(block.id)?.resize());
        return;
      }
      const mapping = buildLiveTaskMapping(block);
      const pizarraData = { ...block.pizarra, jugadores: mapping.pizarraJugadores };
      const board = new window.TacticalBoard(pizarraData, boardHost, {
        onFullscreen: (srcBoard) => openFullscreen(block, srcBoard)
      });
      state.boards.set(block.id, board);
    };

    if (block.pizarra) {
      const bWrap = document.createElement('div');
      const lbl = document.createElement('div');
      lbl.className = 'board-section-title';
      lbl.textContent = `Pizarra táctica animada · ${window.TacticalBoard.terrainLabel(block.pizarra.terreno)}`;
      boardHost = document.createElement('div');
      bWrap.appendChild(lbl);
      bWrap.appendChild(boardHost);
      body.appendChild(bWrap);
    }

    // Notas rápidas de campo
    const notesBox = document.createElement('div');
    notesBox.className = 'notes-box';
    const noteId = `note-${block.id}`;
    notesBox.innerHTML = `<label class="field-label" for="${escapeHtml(noteId)}">Notas rápidas de campo</label>`;
    const textarea = document.createElement('textarea');
    textarea.id = noteId;
    textarea.className = 'notes-input';
    textarea.placeholder = 'Anota correcciones, jugadores destacados o ajustes para la próxima sesión…';
    textarea.value = state.notesMap[block.id] || '';
    textarea.addEventListener('input', () => {
      state.notesMap[block.id] = textarea.value;
      saveNotesMap();
    });
    notesBox.appendChild(textarea);
    body.appendChild(notesBox);

    card.appendChild(body);

    // Toggle despliegue
    toggle.addEventListener('click', () => {
      const willOpen = body.hidden;
      body.hidden = !willOpen;
      card.classList.toggle('is-open', willOpen);
      toggle.setAttribute('aria-expanded', String(willOpen));
      if (willOpen) {
        state.openBlocks.add(block.id);
        requestAnimationFrame(ensureBoard);
      } else {
        state.openBlocks.delete(block.id);
        const existing = state.boards.get(block.id);
        if (existing) existing.pause();
      }
    });

    if (isOpen && block.pizarra) {
      requestAnimationFrame(ensureBoard);
    }

    return card;
  }

  // ------------------- Modal Pantalla Completa -------------------

  function openFullscreen(block, sourceBoard) {
    if (!block?.pizarra) return;
    const prevState = sourceBoard.getState();
    sourceBoard.pause();

    $fsTitle.textContent = block.nombre || 'Pizarra táctica';
    $fsTerrainBadge.textContent = window.TacticalBoard.terrainLabel(block.pizarra.terreno);
    $fsModal.hidden = false;
    document.body.classList.add('modal-open');

    const mapping = buildLiveTaskMapping(block);
    const pizarraData = { ...block.pizarra, jugadores: mapping.pizarraJugadores };
    const fsBoard = new window.TacticalBoard(pizarraData, $fsHost, {
      isFullscreen: true,
      strokes: prevState.strokes, // mismo array: trazos compartidos en tiempo real
      initialStep: prevState.stepIndex,
      initialSpeed: prevState.speed,
      showNames: prevState.showNames,
      highlightPlayer: prevState.highlightPlayer,
      autoPlay: prevState.isPlaying
    });

    state.fsContext = { board: fsBoard, sourceBoard, block };
    requestAnimationFrame(() => fsBoard.resize());
  }

  function closeFullscreen() {
    if (!state.fsContext) return;
    const { board, sourceBoard } = state.fsContext;
    const finalState = board.getState();
    board.destroy();
    $fsHost.innerHTML = '';
    $fsModal.hidden = true;
    document.body.classList.remove('modal-open');
    state.fsContext = null;

    if (sourceBoard) {
      sourceBoard.syncFromState(finalState);
      requestAnimationFrame(() => sourceBoard.resize());
    }
  }

  // ------------------- Vista Historial -------------------

  function populateHistoryFilters() {
    const sesiones = state.historyData?.sesiones || [];
    const objectives = new Set();
    const types = new Set();

    for (const s of sesiones) {
      for (const t of s.tareas || []) {
        if (t.objetivoTactico) objectives.add(t.objetivoTactico);
        if (t.tipo) types.add(t.tipo);
      }
    }

    const prevObj = $historyObjective.value;
    const prevType = $historyType.value;

    $historyObjective.innerHTML = '<option value="">Todos los objetivos</option>';
    Array.from(objectives).sort((a, b) => a.localeCompare(b, 'es')).forEach((obj) => {
      const opt = document.createElement('option');
      opt.value = obj;
      opt.textContent = obj;
      $historyObjective.appendChild(opt);
    });
    if (objectives.has(prevObj)) $historyObjective.value = prevObj;

    $historyType.innerHTML = '<option value="">Todos los tipos</option>';
    Array.from(types).sort((a, b) => a.localeCompare(b, 'es')).forEach((tp) => {
      const opt = document.createElement('option');
      opt.value = tp;
      opt.textContent = tp;
      $historyType.appendChild(opt);
    });
    if (types.has(prevType)) $historyType.value = prevType;
  }

  function renderHistory() {
    const sesiones = state.historyData?.sesiones || [];
    const q = normalizeText($historySearch.value.trim());
    const objFilter = $historyObjective.value;
    const typeFilter = $historyType.value;

    const filtered = [];
    let taskCount = 0;

    for (const s of sesiones) {
      const tareas = (s.tareas || []).filter((t) => {
        if (objFilter && t.objetivoTactico !== objFilter) return false;
        if (typeFilter && t.tipo !== typeFilter) return false;
        if (q) {
          const hay = normalizeText(`${s.microcicloId} ${s.dia} ${s.objetivoDia} ${t.nombre} ${t.objetivoTactico} ${t.tipo} ${t.espacio}`);
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      if (tareas.length > 0) {
        filtered.push({ ...s, tareas });
        taskCount += tareas.length;
      }
    }

    $historyCount.textContent = `${filtered.length} sesión(es) · ${taskCount} tarea(s)`;
    $historyContainer.innerHTML = '';

    if (filtered.length === 0) {
      $historyContainer.innerHTML = '<div class="card empty-state">No hay tareas archivadas que coincidan con los filtros.</div>';
      return;
    }

    for (const s of filtered) {
      const card = document.createElement('article');
      card.className = 'card history-card';
      const tasksHtml = s.tareas.map((t) => `
        <div class="history-task">
          <div class="history-task-name">${escapeHtml(t.nombre)}</div>
          <div class="history-task-meta">
            ${t.objetivoTactico ? `<span class="badge badge-ok">${escapeHtml(t.objetivoTactico)}</span>` : ''}
            ${t.tipo ? `<span class="badge badge-club">${escapeHtml(t.tipo)}</span>` : ''}
            ${t.espacio ? `<span class="badge badge-neutral">${escapeHtml(t.espacio)}</span>` : ''}
            ${t.duracionMin ? `<span class="badge badge-neutral">${escapeHtml(t.duracionMin)} min</span>` : ''}
          </div>
        </div>
      `).join('');

      card.innerHTML = `
        <div class="history-card-head">
          <div>
            <div>
              <span class="badge badge-club">${escapeHtml(s.microcicloId || 'Histórico')}</span>
              <span class="badge badge-neutral">${escapeHtml(s.dia || '')} · ${escapeHtml(formatDateShort(s.fecha))}</span>
            </div>
            <h3 class="history-card-title">${escapeHtml(s.objetivoDia || 'Sesión archivada')}</h3>
          </div>
        </div>
        <div class="history-tasks">${tasksHtml}</div>
      `;
      $historyContainer.appendChild(card);
    }
  }

  // ------------------- Navegación y eventos -------------------

  function switchView(view) {
    state.activeView = view;
    const isWeek = view === 'semana';
    const isAtt = view === 'asistencia';
    const isHist = view === 'historial';
    $viewSemana.hidden = !isWeek;
    if ($viewAsistencia) $viewAsistencia.hidden = !isAtt;
    $viewHistorial.hidden = !isHist;
    $tabSemana.classList.toggle('is-active', isWeek);
    if ($tabAsistencia) $tabAsistencia.classList.toggle('is-active', isAtt);
    $tabHistorial.classList.toggle('is-active', isHist);

    if (isWeek) {
      for (const b of state.boards.values()) {
        requestAnimationFrame(() => b.resize());
      }
    }
  }

  function fallbackCopyText(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }

  async function shareActiveDayForPlayers() {
    const sesiones = state.weekData?.sesiones || [];
    const session = sesiones.find((s) => s.id === state.activeDayId);
    if (!session) return;

    const visibles = (session.bloques || []).filter((b) => b.visible_jugadores === true);
    if (visibles.length === 0) {
      showBanner(`No hay ejercicios marcados para jugadores en ${session.dia || 'esta sesión'}.`, true);
      return;
    }

    const totalMin = visibles.reduce((acc, b) => acc + (Number(b.duracionMin) || 0), 0);
    const link = new URL(`./jugadores.html?dia=${encodeURIComponent(session.id)}`, window.location.href).toString();
    const lines = [
      '⚽ *Aranda Riber Infantil C*',
      `📅 Entrenamiento del *${session.dia || ''}* (${formatDateShort(session.fecha)}) · ${totalMin} min`,
      '',
      '*Ejercicios de hoy:*',
      ...visibles.map((b, idx) => `${idx + 1}. ${b.nombre} (${b.duracionMin || 0} min)`),
      '',
      '👀 Mira las animaciones aquí antes de entrenar:',
      link
    ];
    const message = lines.join('\n');

    let copied = false;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(message);
        copied = true;
      } catch {
        copied = false;
      }
    }
    if (!copied) {
      copied = fallbackCopyText(message);
    }

    window.__lastPlayersShareText = message;
    if (copied) {
      showBanner(`Mensaje de WhatsApp copiado para ${session.dia} (${visibles.length} ejercicio${visibles.length === 1 ? '' : 's'}). Los bloques internos no se incluyeron.`);
      setTimeout(() => showBanner(''), 4500);
    } else {
      window.prompt('Copia este mensaje para WhatsApp:', message);
    }
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (window.location.protocol === 'file:') return;
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  function init() {
    applyTheme(localStorage.getItem(STORAGE_THEME) || 'dark');
    updateNetworkUI();

    window.addEventListener('online', updateNetworkUI);
    window.addEventListener('offline', updateNetworkUI);

    $btnTheme.addEventListener('click', () => {
      const cur = document.documentElement.getAttribute('data-theme');
      applyTheme(cur === 'sun' ? 'dark' : 'sun');
    });

    $btnRefresh.addEventListener('click', () => loadData(true));
    $btnExportNotes.addEventListener('click', exportNotes);
    if ($btnSharePlayers) {
      $btnSharePlayers.addEventListener('click', shareActiveDayForPlayers);
    }

    $tabSemana.addEventListener('click', () => switchView('semana'));
    if ($tabAsistencia) $tabAsistencia.addEventListener('click', () => switchView('asistencia'));
    $tabHistorial.addEventListener('click', () => switchView('historial'));

    $historySearch.addEventListener('input', renderHistory);
    $historyObjective.addEventListener('change', renderHistory);
    $historyType.addEventListener('change', renderHistory);
    $btnClearFilters.addEventListener('click', () => {
      $historySearch.value = '';
      $historyObjective.value = '';
      $historyType.value = '';
      renderHistory();
    });

    $btnFsClose.addEventListener('click', closeFullscreen);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && state.fsContext) {
        closeFullscreen();
      }
    });

    if (window.AttendanceManager) {
      state.attendance = new window.AttendanceManager({
        onNotify: (msg, isErr) => {
          showBanner(msg, Boolean(isErr));
          if (!isErr) setTimeout(() => showBanner(''), 3500);
        },
        onTeamsChanged: (liveTeams, byId) => {
          state.liveTeams = liveTeams;
          state.playersById = byId || new Map();
          applyLiveTeamsToWeekUI();
        }
      });
      state.attendance.load();
    }

    loadData(false);
    registerServiceWorker();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
