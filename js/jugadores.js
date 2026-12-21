/* ==========================================================================
   Vista de solo lectura para jugadores · Aranda Riber Infantil C
   Carga UNICAMENTE ./data/jugadores.json
   ========================================================================== */

(function () {
  'use strict';

  const STORAGE_THEME = 'aranda_theme';
  const STORAGE_ME = 'aranda_player_me';
  const boards = [];
  let payload = null;
  let activeSessionId = null;
  let selectedPlayer = '';

  const $ = (id) => document.getElementById(id);
  const $headerSub = $('player-header-sub');
  const $btnTheme = $('btn-theme');
  const $themeIcon = $('theme-icon');
  const $themeLabel = $('theme-label');
  const $metaTheme = $('meta-theme-color');
  const $banner = $('player-banner');
  const $daySelector = $('player-day-selector');
  const $dayCard = $('player-day-card');
  const $dayDate = $('player-day-date');
  const $dayTitle = $('player-day-title');
  const $dayDuration = $('player-day-duration');
  const $dayCount = $('player-day-count');
  const $whoami = $('player-whoami');
  const $whoamiBadge = $('player-whoami-badge');
  const $exercises = $('player-exercises');

  function normalizeText(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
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

  function applyTheme(theme) {
    const finalTheme = theme === 'sun' ? 'sun' : 'dark';
    document.documentElement.setAttribute('data-theme', finalTheme);
    try { localStorage.setItem(STORAGE_THEME, finalTheme); } catch {}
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

  function destroyBoards() {
    while (boards.length > 0) {
      boards.pop().destroy();
    }
  }

  function collectSessionPlayerNames(session) {
    const namesMap = new Map(); // norm -> displayName

    // Usar primero todos los nombres de plantilla.json incluidos en jugadores.json
    if (Array.isArray(payload?.plantillaNombres)) {
      for (const nm of payload.plantillaNombres) {
        const key = normalizeText(nm);
        if (key && !namesMap.has(key)) namesMap.set(key, String(nm));
      }
    }

    const list = Array.isArray(session.ejercicios)
      ? session.ejercicios
      : (session.ejercicios ? [session.ejercicios] : []);

    for (const ej of list) {
      if (Array.isArray(ej.equipos)) {
        for (const eq of ej.equipos) {
          for (const nm of eq.jugadores || []) {
            const key = normalizeText(nm);
            if (key && !namesMap.has(key)) namesMap.set(key, String(nm));
          }
        }
      }
      if (ej.pizarra && Array.isArray(ej.pizarra.jugadores)) {
        for (const j of ej.pizarra.jugadores) {
          if (j && j.nombre) {
            const key = normalizeText(j.nombre);
            if (key && !namesMap.has(key)) namesMap.set(key, String(j.nombre));
          }
        }
      }
    }

    return Array.from(namesMap.values()).sort((a, b) => a.localeCompare(b, 'es'));
  }

  function populateWhoAmI(session) {
    if (!$whoami) return;
    const names = collectSessionPlayerNames(session);
    const bar = $whoami.closest('.player-whoami-bar');
    if (names.length === 0) {
      if (bar) bar.hidden = true;
      selectedPlayer = '';
      return;
    }
    if (bar) bar.hidden = false;

    let saved = '';
    try { saved = localStorage.getItem(STORAGE_ME) || ''; } catch {}
    const savedNorm = normalizeText(saved);

    $whoami.innerHTML = '<option value="">Ver entrenamiento general</option>';
    let matchedValue = '';
    for (const nm of names) {
      const opt = document.createElement('option');
      opt.value = nm;
      opt.textContent = nm;
      if (savedNorm && normalizeText(nm) === savedNorm) {
        matchedValue = nm;
      }
      $whoami.appendChild(opt);
    }

    selectedPlayer = matchedValue;
    $whoami.value = matchedValue;
  }

  function applyWhoAmIHighlights() {
    const target = normalizeText(selectedPlayer);

    const boxes = $exercises.querySelectorAll('.task-team-box');
    let foundAny = false;
    boxes.forEach((box) => {
      const chips = Array.from(box.querySelectorAll('.team-player-chip'));
      let hasMe = false;
      chips.forEach((chip) => {
        const isMe = Boolean(target && normalizeText(chip.dataset.playerName) === target);
        chip.classList.toggle('is-me', isMe);
        if (isMe) {
          hasMe = true;
          foundAny = true;
        }
      });
      box.classList.toggle('is-my-team', hasMe);
      const myBadge = box.querySelector('.my-team-tag');
      if (myBadge) myBadge.hidden = !hasMe;
    });

    if ($whoamiBadge) {
      if (!target) {
        $whoamiBadge.hidden = true;
      } else {
        $whoamiBadge.hidden = false;
        $whoamiBadge.textContent = foundAny
          ? `Resaltando a ${selectedPlayer}: tu peto y tu ficha brillan en dorado.`
          : `Hola ${selectedPlayer}: hoy no apareces asignado en estos ejercicios.`;
      }
    }

    for (const board of boards) {
      board.setHighlightPlayer(selectedPlayer);
    }
  }

  function renderSession(session) {
    destroyBoards();

    const list = Array.isArray(session.ejercicios)
      ? session.ejercicios
      : (session.ejercicios ? [session.ejercicios] : []);
    const totalMin = Number(session.duracionTotalMin) ||
      list.reduce((acc, ej) => acc + (Number(ej.duracionMin) || 0), 0);

    $headerSub.textContent = `Entrenamiento · ${session.dia || 'Hoy'}`;
    document.title = `${session.dia || 'Entrenamiento'} · Aranda Riber Infantil C`;

    $dayCard.hidden = false;
    $dayDate.textContent = formatDateShort(session.fecha);
    $dayTitle.textContent = `Entrenamiento del ${session.dia || ''}`.trim();
    $dayDuration.textContent = `${totalMin} min`;
    $dayCount.textContent = `${list.length} ejercicio${list.length === 1 ? '' : 's'}`;

    populateWhoAmI(session);

    $exercises.innerHTML = '';
    if (list.length === 0) {
      $exercises.innerHTML = '<div class="card empty-state">Hoy no hay ejercicios publicados para jugadores.</div>';
      return;
    }

    list.forEach((ej, idx) => {
      const card = document.createElement('article');
      card.className = 'card player-exercise-card';

      const head = document.createElement('div');
      head.className = 'player-exercise-head';
      head.innerHTML = `
        <div class="player-exercise-num">${idx + 1}</div>
        <div class="player-exercise-title-wrap">
          <h3 class="player-exercise-title">${escapeHtml(ej.nombre || `Ejercicio ${idx + 1}`)}</h3>
          <div class="player-exercise-meta">
            <span class="badge badge-club">${escapeHtml(ej.duracionMin || 0)} min</span>
            ${ej.espacio ? `<span class="badge badge-neutral">${escapeHtml(ej.espacio)}</span>` : ''}
          </div>
        </div>
      `;
      card.appendChild(head);

      if (ej.descripcion_jugador) {
        const desc = document.createElement('p');
        desc.className = 'player-exercise-desc';
        desc.textContent = ej.descripcion_jugador;
        card.appendChild(desc);
      }

      if (Array.isArray(ej.equipos) && ej.equipos.length > 0) {
        const eqWrap = document.createElement('div');
        eqWrap.className = 'task-teams-section';
        const eqHtml = ej.equipos.map((eq) => {
          const colKey = ['A', 'B', 'C', 'P'].includes(eq.color) ? eq.color : 'A';
          const chips = (eq.jugadores || []).map((nm) => (
            `<span class="team-player-chip" data-player-name="${escapeHtml(nm)}">${escapeHtml(nm)}</span>`
          )).join('');
          return `
            <div class="task-team-box team-color-${colKey}" data-team-color="${colKey}">
              <div class="team-box-head">
                <strong><i class="dot dot-${colKey.toLowerCase()}"></i>${escapeHtml(eq.nombre || 'Equipo')}</strong>
                <span class="badge my-team-tag" hidden>Tu peto</span>
              </div>
              <div class="team-chips-wrap">${chips}</div>
            </div>
          `;
        }).join('');
        eqWrap.innerHTML = `
          <div class="board-section-title">Equipos y petos</div>
          <div class="task-teams-grid">${eqHtml}</div>
        `;
        card.appendChild(eqWrap);
      }

      if (ej.pizarra) {
        const boardHost = document.createElement('div');
        card.appendChild(boardHost);
        const board = new window.TacticalBoard(ej.pizarra, boardHost, {
          readOnly: true,
          highlightPlayer: selectedPlayer
        });
        boards.push(board);
      }

      $exercises.appendChild(card);
    });

    applyWhoAmIHighlights();
  }

  function renderSelector(sesiones) {
    $daySelector.hidden = false;
    $daySelector.innerHTML = '';
    for (const s of sesiones) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.role = 'tab';
      btn.className = 'day-btn' + (s.id === activeSessionId ? ' is-active' : '');
      btn.setAttribute('aria-selected', String(s.id === activeSessionId));
      const count = Array.isArray(s.ejercicios) ? s.ejercicios.length : (s.ejercicios ? 1 : 0);
      btn.innerHTML = `<strong>${escapeHtml(s.dia || s.id)}</strong><span>${escapeHtml(formatDateShort(s.fecha))} · ${count} ejercicio${count === 1 ? '' : 's'}</span>`;
      btn.addEventListener('click', () => {
        activeSessionId = s.id;
        renderSelector(sesiones);
        renderSession(s);
      });
      $daySelector.appendChild(btn);
    }
  }

  async function init() {
    let savedTheme = 'dark';
    try { savedTheme = localStorage.getItem(STORAGE_THEME) || 'dark'; } catch {}
    applyTheme(savedTheme);

    $btnTheme.addEventListener('click', () => {
      const cur = document.documentElement.getAttribute('data-theme');
      applyTheme(cur === 'sun' ? 'dark' : 'sun');
    });

    if ($whoami) {
      $whoami.addEventListener('change', () => {
        selectedPlayer = $whoami.value || '';
        try {
          if (selectedPlayer) localStorage.setItem(STORAGE_ME, selectedPlayer);
          else localStorage.removeItem(STORAGE_ME);
        } catch {}
        applyWhoAmIHighlights();
      });
    }

    if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    try {
      const res = await fetch('./data/jugadores.json', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      payload = await res.json();
    } catch {
      showBanner('No se pudo cargar el entrenamiento ahora mismo. Inténtalo de nuevo en un momento.', true);
      return;
    }

    const sesiones = Array.isArray(payload?.sesiones)
      ? payload.sesiones
      : (payload?.sesiones ? [payload.sesiones] : []);

    if (sesiones.length === 0) {
      showBanner('Todavía no hay entrenamientos publicados para esta semana.');
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const diaParam = normalizeText(params.get('dia'));
    const matched = diaParam
      ? sesiones.find((s) => normalizeText(s.id) === diaParam || normalizeText(s.dia) === diaParam)
      : null;

    if (matched) {
      activeSessionId = matched.id;
      $daySelector.hidden = true;
      renderSession(matched);
    } else {
      activeSessionId = sesiones[0].id;
      renderSelector(sesiones);
      renderSession(sesiones[0]);
      if (diaParam) {
        showBanner('No se encontró ese día; te mostramos la sesión disponible.');
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
