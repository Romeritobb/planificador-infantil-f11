/* ==========================================================================
   Aranda Riber Infantil C · Aplicación principal PWA
   ========================================================================== */

(function () {
  'use strict';

  const STORAGE_THEME = 'aranda_theme';
  const STORAGE_BOARD_CUSTOM = 'aranda_board_custom_v1';
  const state = {
    weekData: null,
    historyData: null,
    activeView: 'semana',
    activeDayId: null,
    doneMap: {},
    notesMap: {},
    timers: [],
    boards: new Map(), // blockId -> TacticalBoard
    blockRefs: new Map(), // blockId -> { block, equiposContainer, adapterContainer }
    openBlocks: new Set(),
    fsContext: null, // { board, sourceBoard, block }
    attendance: null,
    liveTeams: null,
    playersById: new Map(),
    presentPlayers: [],
    absentIds: new Set(),
    adapterAnalysis: null,
    adapterViewMode: 'adapted', // 'adapted' | 'original'
    boardCustomByDate: {}
  };

  function loadBoardCustom() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_BOARD_CUSTOM) || '{}');
      state.boardCustomByDate = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    } catch {
      state.boardCustomByDate = {};
    }
  }

  function saveBoardCustomLocal() {
    try {
      localStorage.setItem(STORAGE_BOARD_CUSTOM, JSON.stringify(state.boardCustomByDate || {}));
    } catch {}
  }

  function getActiveSessionDate() {
    return getActiveSession()?.fecha || '';
  }

  function getBlockCustomOverrides(blockId) {
    if (state.adapterViewMode === 'original') return {};
    const fecha = getActiveSessionDate();
    if (!fecha) return {};
    return state.boardCustomByDate[fecha]?.[blockId] || {};
  }

  function syncSiblingBoardOverrides(blockId, sourceBoard, map) {
    const mainBoard = state.boards.get(blockId);
    if (mainBoard && mainBoard !== sourceBoard && typeof mainBoard.setCustomOverrides === 'function') {
      mainBoard.setCustomOverrides(map);
    }
    if (state.fsContext && state.fsContext.block?.id === blockId && state.fsContext.board !== sourceBoard) {
      state.fsContext.board.setCustomOverrides(map);
    }
  }

  function isCustomBlockEmpty(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return true;
    if ('colors' in obj || 'steps' in obj) {
      const hasColors = obj.colors && typeof obj.colors === 'object' && Object.keys(obj.colors).length > 0;
      const hasSteps = Array.isArray(obj.steps) && obj.steps.length > 0;
      return !hasColors && !hasSteps;
    }
    return Object.keys(obj).length === 0;
  }

  function handleBlockCustomChange(blockId, overridesMap, sourceBoard) {
    const fecha = getActiveSessionDate();
    if (!fecha) return;
    if (!state.boardCustomByDate[fecha]) state.boardCustomByDate[fecha] = {};
    const clean = overridesMap && typeof overridesMap === 'object' ? overridesMap : {};
    if (isCustomBlockEmpty(clean)) {
      delete state.boardCustomByDate[fecha][blockId];
      if (Object.keys(state.boardCustomByDate[fecha]).length === 0) {
        delete state.boardCustomByDate[fecha];
      }
    } else {
      state.boardCustomByDate[fecha][blockId] = clean;
    }
    saveBoardCustomLocal();
    syncSiblingBoardOverrides(blockId, sourceBoard, clean);
    if (window.FirebaseSync && typeof window.FirebaseSync.isAuthenticated === 'function' && window.FirebaseSync.isAuthenticated()) {
      window.FirebaseSync.saveBoardCustom(fecha, state.boardCustomByDate[fecha] || {});
    }
  }

  function handleBlockCustomReset(blockId, sourceBoard) {
    const fecha = getActiveSessionDate();
    if (!fecha) return;
    if (state.boardCustomByDate[fecha]) {
      delete state.boardCustomByDate[fecha][blockId];
      if (Object.keys(state.boardCustomByDate[fecha]).length === 0) {
        delete state.boardCustomByDate[fecha];
      }
    }
    saveBoardCustomLocal();
    syncSiblingBoardOverrides(blockId, sourceBoard, {});
    if (window.FirebaseSync && typeof window.FirebaseSync.isAuthenticated === 'function' && window.FirebaseSync.isAuthenticated()) {
      window.FirebaseSync.saveBoardCustom(fecha, state.boardCustomByDate[fecha] || {});
    }
    showBanner('Pizarra de este ejercicio restablecida a sus pasos, balón y colores originales.');
    setTimeout(() => showBanner(''), 3000);
  }

  function applyRemoteBoardCustom(fecha, remoteBlocks) {
    if (!fecha) return;
    const clean = remoteBlocks && typeof remoteBlocks === 'object' && !Array.isArray(remoteBlocks) ? remoteBlocks : {};
    if (Object.keys(clean).length === 0) {
      delete state.boardCustomByDate[fecha];
    } else {
      state.boardCustomByDate[fecha] = clean;
    }
    saveBoardCustomLocal();

    if (fecha !== getActiveSessionDate()) return;
    for (const [blockId, board] of state.boards.entries()) {
      if (typeof board.setCustomOverrides === 'function') {
        board.setCustomOverrides(getBlockCustomOverrides(blockId));
      }
    }
    if (state.fsContext && state.fsContext.block && typeof state.fsContext.board.setCustomOverrides === 'function') {
      state.fsContext.board.setCustomOverrides(getBlockCustomOverrides(state.fsContext.block.id));
    }
  }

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
  const $adapterBar = $('adapter-bar');
  const $adapterSummary = $('adapter-summary');
  const $adapterSub = $('adapter-sub');
  const $btnAdapterApply = $('btn-adapter-apply');
  const $btnAdapterToggle = $('btn-adapter-toggle');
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

  function assignTaggedSlots(slots, items, forceColor) {
    const remaining = items.slice();
    const assigned = new Map();
    const unassignedSlots = [];

    for (const slot of slots) {
      if (remaining.length === 0) {
        unassignedSlots.push(slot);
        continue;
      }
      let bestIdx = 0;
      let bestScore = -1;
      for (let i = 0; i < remaining.length; i++) {
        const sc = posAffinityScore(slot.etiqueta, remaining[i].player);
        if (sc > bestScore) {
          bestScore = sc;
          bestIdx = i;
        }
      }
      const chosen = remaining.splice(bestIdx, 1)[0];
      const p = chosen.player;
      const realLabel = p.pos === 'POL'
        ? (slot.etiqueta && slot.etiqueta !== 'POL' ? slot.etiqueta : 'LAT')
        : p.pos;
      assigned.set(slot.id, {
        ...slot,
        equipo: forceColor || chosen.liveColor || slot.equipo,
        etiqueta: realLabel,
        nombre: p.nombre,
        oculto: false
      });
    }

    return { assigned, unassignedSlots, leftoverItems: remaining };
  }

  function buildLiveTaskMapping(block) {
    const adapterInfo = state.adapterAnalysis?.blocksById?.get(block.id) || null;
    const activeNotice = state.adapterViewMode === 'adapted' && state.adapterAnalysis?.isAdapted
      ? (adapterInfo?.boardNotice || '')
      : '';

    if (state.adapterViewMode === 'original') {
      return {
        isLive: false,
        isCleaned: false,
        equipos: block.equipos || [],
        pizarraJugadores: block.pizarra?.jugadores || [],
        notice: ''
      };
    }

    const origJug = block.pizarra?.jugadores || [];

    // Caso 1: reparto manual o sugerido en vivo desde Asistencia
    if (state.liveTeams && Array.isArray(state.liveTeams) && state.liveTeams.length > 0) {
      const resolvePlayers = (team) => (team.playerIds || [])
        .map((id) => state.playersById.get(id))
        .filter(Boolean);

      const equipos = state.liveTeams
        .map((t) => ({
          nombre: t.nombre,
          color: t.color,
          jugadores: resolvePlayers(t).map((p) => p.nombre)
        }))
        .filter((eq) => eq.jugadores.length > 0);

      if (origJug.length === 0) {
        return { isLive: true, isCleaned: false, equipos, pizarraJugadores: [], notice: activeNotice };
      }

      const assignedById = new Map();
      const byColor = new Map();
      for (const t of state.liveTeams) {
        byColor.set(t.color, resolvePlayers(t));
      }

      const porPresentes = [];
      for (const list of byColor.values()) {
        for (const p of list) {
          if (p.linea === 'POR') porPresentes.push({ player: p, liveColor: 'P' });
        }
      }

      const gkSlots = origJug.filter((j) => j.equipo === 'P');
      const fieldA = origJug.filter((j) => j.equipo === 'A');
      const fieldB = origJug.filter((j) => j.equipo === 'B');
      const fieldC = origJug.filter((j) => j.equipo === 'C');

      const usedGkNames = new Set();
      if (gkSlots.length > 0) {
        const gkRes = assignTaggedSlots(gkSlots, porPresentes, 'P');
        for (const [k, v] of gkRes.assigned.entries()) {
          assignedById.set(k, v);
          usedGkNames.add(v.nombre);
        }
        for (const slot of gkRes.unassignedSlots) {
          assignedById.set(slot.id, { ...slot, oculto: true });
        }
      }

      const makePool = (color) => (byColor.get(color) || [])
        .filter((p) => (
          gkSlots.length === 0
            ? p.linea !== 'POR'
            : !(p.linea === 'POR' && usedGkNames.has(p.nombre))
        ))
        .map((player) => ({ player, liveColor: color }));

      const poolA = makePool('A');
      const poolB = makePool('B');
      const poolG = makePool('G');
      const poolC = makePool('C');

      const unassignedSlots = [];
      const leftoverItems = [];
      const record = (res) => {
        for (const [k, v] of res.assigned.entries()) assignedById.set(k, v);
        unassignedSlots.push(...res.unassignedSlots);
        leftoverItems.push(...res.leftoverItems);
      };

      record(assignTaggedSlots(fieldA, poolA));
      record(assignTaggedSlots(fieldB, poolB));

      if (poolC.length > 0) {
        record(assignTaggedSlots(fieldC, poolC));
        leftoverItems.push(...poolG);
      } else if (poolG.length > 0) {
        record(assignTaggedSlots(fieldC, poolG));
      } else if (fieldB.length === 0 && fieldC.length > 0) {
        const resB = assignTaggedSlots(fieldC, leftoverItems.splice(0, leftoverItems.length));
        for (const [k, v] of resB.assigned.entries()) assignedById.set(k, v);
        unassignedSlots.push(...resB.unassignedSlots);
        leftoverItems.push(...resB.leftoverItems);
      } else {
        unassignedSlots.push(...fieldC);
      }

      if (unassignedSlots.length > 0) {
        const spillRes = assignTaggedSlots(unassignedSlots, leftoverItems);
        for (const [k, v] of spillRes.assigned.entries()) assignedById.set(k, v);
        for (const slot of spillRes.unassignedSlots) {
          assignedById.set(slot.id, { ...slot, oculto: true });
        }
      }

      const mapped = origJug.map((j) => assignedById.get(j.id) || j);
      return { isLive: true, isCleaned: false, equipos, pizarraJugadores: mapped, notice: activeNotice };
    }

    // Caso 2: sin reparto manual activo, pero hay bajas -> limpiar jugadores fantasma de la pizarra
    if (state.absentIds.size > 0 && state.playersById.size > 0) {
      const absentNames = new Set();
      for (const id of state.absentIds) {
        const p = state.playersById.get(id);
        if (p && p.nombre) absentNames.add(normalizeText(p.nombre));
      }

      const hasAbsentInBlock = (block.equipos || []).some((eq) =>
        (eq.jugadores || []).some((nm) => absentNames.has(normalizeText(nm)))
      ) || origJug.some((j) => j.nombre && absentNames.has(normalizeText(j.nombre)));

      if (hasAbsentInBlock) {
        const equipos = (block.equipos || []).map((eq) => ({
          ...eq,
          jugadores: (eq.jugadores || []).filter((nm) => !absentNames.has(normalizeText(nm)))
        })).filter((eq) => eq.jugadores.length > 0);

        const presentByName = new Map();
        for (const p of state.presentPlayers) {
          if (p && p.nombre) presentByName.set(normalizeText(p.nombre), p);
        }

        const usedNames = new Set();
        const mapped = origJug.map((j) => {
          const norm = normalizeText(j.nombre || '');
          if (norm && absentNames.has(norm)) {
            return { ...j, __vacant: true, oculto: true };
          }
          if (norm) usedNames.add(norm);
          return { ...j, oculto: false };
        });

        const gkSlotsPresent = origJug.some((j) => j.equipo === 'P');
        const freePresent = state.presentPlayers.filter((p) => (
          p && p.nombre && !usedNames.has(normalizeText(p.nombre))
        ));

        for (let i = 0; i < mapped.length; i++) {
          const slot = mapped[i];
          if (!slot.__vacant) continue;
          const isGkSlot = slot.equipo === 'P';
          const pool = freePresent.filter((p) => (
            isGkSlot ? p.linea === 'POR' : (gkSlotsPresent ? p.linea !== 'POR' : p.linea !== 'POR')
          ));
          if (pool.length === 0) {
            mapped[i] = { ...slot, __vacant: undefined, oculto: true };
            continue;
          }
          let bestIdx = 0;
          let bestScore = -1;
          for (let k = 0; k < pool.length; k++) {
            const sc = posAffinityScore(slot.etiqueta, pool[k]);
            if (sc > bestScore) { bestScore = sc; bestIdx = k; }
          }
          const chosen = pool[bestIdx];
          const removeAt = freePresent.indexOf(chosen);
          if (removeAt !== -1) freePresent.splice(removeAt, 1);
          const realLabel = chosen.pos === 'POL'
            ? (slot.etiqueta && slot.etiqueta !== 'POL' ? slot.etiqueta : 'LAT')
            : chosen.pos;
          mapped[i] = { ...slot, __vacant: undefined, etiqueta: realLabel, nombre: chosen.nombre, oculto: false };
        }

        return { isLive: false, isCleaned: true, equipos, pizarraJugadores: mapped, notice: activeNotice };
      }
    }

    return {
      isLive: false,
      isCleaned: false,
      equipos: block.equipos || [],
      pizarraJugadores: origJug,
      notice: activeNotice
    };
  }

  function renderBlockAdapterBox(container, block) {
    if (!container) return;
    const analysis = state.adapterAnalysis;
    const info = analysis?.blocksById?.get(block.id);
    if (!analysis || !analysis.isAdapted || state.adapterViewMode === 'original' || !info || !info.isPractical) {
      container.hidden = true;
      container.innerHTML = '';
      return;
    }

    const rows = [];
    if (info.formatLabel) {
      const note = info.tacticalNote ? ` <span class="muted-text">· ${escapeHtml(info.tacticalNote)}</span>` : '';
      rows.push(`<div class="adapter-row"><span class="adapter-tag is-format">Formato</span><strong>${escapeHtml(info.formatLabel)}</strong>${note}</div>`);
    }
    if (info.gkNote) {
      rows.push(`<div class="adapter-row"><span class="adapter-tag is-gk">Porterías</span><span>${escapeHtml(info.gkNote)}</span></div>`);
    }
    if (info.spaceNote) {
      rows.push(`<div class="adapter-row"><span class="adapter-tag is-space">Espacio</span><span>${escapeHtml(info.spaceNote)}</span></div>`);
    }

    if (rows.length === 0) {
      container.hidden = true;
      container.innerHTML = '';
      return;
    }
    container.hidden = false;
    container.innerHTML = rows.join('');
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
      const colKey = ['A', 'B', 'G', 'C', 'P'].includes(eq.color) ? eq.color : 'A';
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
    const liveBadge = mapping.isLive
      ? ' <span class="badge badge-ok">En vivo · Asistencia</span>'
      : (mapping.isCleaned ? ' <span class="badge badge-load">Adaptado · Sin bajas</span>' : '');
    container.innerHTML = `
      <div class="board-section-title">Reparto de petos / grupos${liveBadge}</div>
      <div class="task-teams-grid">${eqHtml}</div>
    `;
  }

  function getActiveSession() {
    const sesiones = state.weekData?.sesiones || [];
    return sesiones.find((s) => s.id === state.activeDayId) || sesiones[0] || null;
  }

  function refreshAdaptationUI() {
    const session = getActiveSession();
    const allPlayers = Array.from(state.playersById.values());
    if (window.SessionAdapter && session && allPlayers.length > 0 && state.presentPlayers.length > 0) {
      state.adapterAnalysis = window.SessionAdapter.analyzeSession(session, state.presentPlayers, allPlayers);
    } else if (window.SessionAdapter && session && allPlayers.length > 0 && state.absentIds.size === allPlayers.length) {
      state.adapterAnalysis = window.SessionAdapter.analyzeSession(session, [], allPlayers);
    } else {
      state.adapterAnalysis = null;
    }

    const a = state.adapterAnalysis;
    if ($adapterBar) {
      if (!a || !a.isAdapted) {
        $adapterBar.hidden = true;
      } else {
        $adapterBar.hidden = false;
        const d = a.deltaTotal;
        const deltaTxt = d < 0 ? `${d} baja${d === -1 ? '' : 's'}` : (d > 0 ? `+${d} extra` : 'mismo total, distinto nº POR');
        if ($adapterSummary) {
          $adapterSummary.textContent = `Adaptado en vivo a ${a.present.jug} JUG + ${a.present.por} POR (${deltaTxt})`;
        }
        if ($adapterSub) {
          $adapterSub.textContent = a.primarySuggestion
            ? `Sugerencia principal: ${a.primarySuggestion.formatLabel}${state.adapterViewMode === 'original' ? ' (viendo plan original)' : ''}`
            : `Previsto: ${a.planned.jug} JUG + ${a.planned.por} POR`;
        }
        if ($btnAdapterToggle) {
          $btnAdapterToggle.textContent = state.adapterViewMode === 'original' ? 'Ver adaptado' : 'Ver original';
        }
        if ($btnAdapterApply) {
          $btnAdapterApply.disabled = !a.primarySuggestion;
        }
      }
    }

    applyLiveTeamsToWeekUI();
  }

  function applyLiveTeamsToWeekUI() {
    for (const [blockId, ref] of state.blockRefs.entries()) {
      renderBlockAdapterBox(ref.adapterContainer, ref.block);
      renderBlockTeamsSection(ref.equiposContainer, ref.block);
      const board = state.boards.get(blockId);
      if (board && ref.block.pizarra) {
        const mapping = buildLiveTaskMapping(ref.block);
        board.updatePlayers(mapping.pizarraJugadores);
        board.setNotice(mapping.notice || '');
        if (typeof board.setCustomOverrides === 'function') {
          board.setCustomOverrides(getBlockCustomOverrides(blockId));
        }
      }
    }
    if (state.fsContext && state.fsContext.block?.pizarra) {
      const mapping = buildLiveTaskMapping(state.fsContext.block);
      state.fsContext.board.updatePlayers(mapping.pizarraJugadores);
      state.fsContext.board.setNotice(mapping.notice || '');
      if (typeof state.fsContext.board.setCustomOverrides === 'function') {
        state.fsContext.board.setCustomOverrides(getBlockCustomOverrides(state.fsContext.block.id));
      }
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
    if (window.FirebaseSync && typeof window.FirebaseSync.watchBoardCustom === 'function' && session.fecha) {
      window.FirebaseSync.watchBoardCustom(session.fecha);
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

    refreshAdaptationUI();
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

    // Bloque de adaptación offline en vivo (oculto si no hay bajas ni diferencias)
    const adapterBox = document.createElement('div');
    adapterBox.className = 'block-adapter-box';
    adapterBox.hidden = true;
    renderBlockAdapterBox(adapterBox, block);
    body.appendChild(adapterBox);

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

    state.blockRefs.set(block.id, { block, equiposContainer: eqWrap, adapterContainer: adapterBox });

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
        notice: mapping.notice || '',
        customOverrides: getBlockCustomOverrides(block.id),
        onCustomChange: (ov) => handleBlockCustomChange(block.id, ov, board),
        onCustomReset: () => handleBlockCustomReset(block.id, board),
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
      notice: mapping.notice || '',
      customOverrides: getBlockCustomOverrides(block.id),
      onCustomChange: (ov) => handleBlockCustomChange(block.id, ov, fsBoard),
      onCustomReset: () => handleBlockCustomReset(block.id, fsBoard),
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
        },
        onAttendanceChanged: (presentPlayers, absentIds, byId) => {
          state.presentPlayers = presentPlayers || [];
          state.absentIds = absentIds instanceof Set ? absentIds : new Set();
          state.playersById = byId || new Map();
          refreshAdaptationUI();
        }
      });
      window.__arandaAttendance = state.attendance;
      if (window.FirebaseSync && typeof window.FirebaseSync.attachAttendance === 'function') {
        window.FirebaseSync.attachAttendance(state.attendance);
      }
      state.attendance.load();
    }

    if ($btnAdapterApply) {
      $btnAdapterApply.addEventListener('click', () => {
        const sug = state.adapterAnalysis?.primarySuggestion;
        if (!sug || !state.attendance || typeof state.attendance.applySuggestedSplit !== 'function') return;
        state.adapterViewMode = 'adapted';
        state.attendance.applySuggestedSplit(sug.teamCount, sug.comodinesCount);
        refreshAdaptationUI();
      });
    }

    if ($btnAdapterToggle) {
      $btnAdapterToggle.addEventListener('click', () => {
        state.adapterViewMode = state.adapterViewMode === 'original' ? 'adapted' : 'original';
        refreshAdaptationUI();
      });
    }

    loadBoardCustom();
    window.__arandaBoardCustomHandler = {
      getActiveDate: getActiveSessionDate,
      getLocalBlocksForDate: (f) => state.boardCustomByDate[f] || {},
      applyRemoteBoardCustom
    };
    if (window.FirebaseSync && typeof window.FirebaseSync.attachBoardCustom === 'function') {
      window.FirebaseSync.attachBoardCustom(window.__arandaBoardCustomHandler);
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
