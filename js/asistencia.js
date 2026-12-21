/* ==========================================================================
   AttendanceManager · Control de asistencia y reparto equilibrado por línea
   Lee ./data/plantilla.json (array raíz: { id, nombre, pos, linea })
   ========================================================================== */

(function () {
  'use strict';

  const STORAGE_KEY = 'aranda_attendance_state_v2';
  const LINE_KEYS = ['POR', 'DEF', 'MED', 'ATA', 'POL'];
  const POS_ORDER = {
    POR: 0,
    DFC: 1,
    LAT: 2,
    MED: 3,
    DEL: 4,
    POL: 5
  };

  const TEAM_PRESETS = {
    2: [
      { id: 'A', nombre: 'Azul (Aranda Riber)', color: 'A' },
      { id: 'B', nombre: 'Rojo (Rival)', color: 'B' }
    ],
    3: [
      { id: 'A', nombre: 'Azul', color: 'A' },
      { id: 'B', nombre: 'Rojo', color: 'B' },
      { id: 'C', nombre: 'Amarillo', color: 'C' }
    ]
  };

  function getLine(player) {
    if (player && LINE_KEYS.includes(player.linea)) return player.linea;
    if (player && player.pos === 'POR') return 'POR';
    if (player && (player.pos === 'DFC' || player.pos === 'LAT')) return 'DEF';
    if (player && player.pos === 'DEL') return 'ATA';
    if (player && player.pos === 'POL') return 'POL';
    return 'MED';
  }

  function shuffleArray(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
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
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }

  class AttendanceManager {
    constructor(options = {}) {
      this.onNotify = options.onNotify || (() => {});
      this.onTeamsChanged = options.onTeamsChanged || (() => {});
      this.players = [];
      this.byId = new Map();
      this.absentIds = new Set();
      this.teamCount = 2;
      this.teams = []; // Array<{ id, nombre, color, playerIds: string[] }>
      this.hasLiveOverride = false;
      this.selectedSwap = null; // { teamIdx, playerId }

      this.$count = document.getElementById('attendance-count');
      this.$grid = document.getElementById('attendance-grid');
      this.$btnAllPresent = document.getElementById('btn-all-present');
      this.$btnTeams2 = document.getElementById('btn-make-teams-2');
      this.$btnTeams3 = document.getElementById('btn-make-teams-3');
      this.$btnCopyTeams = document.getElementById('btn-copy-teams');
      this.$btnResetTeams = document.getElementById('btn-reset-teams');
      this.$swapHint = document.getElementById('swap-hint');
      this.$teamsBoard = document.getElementById('teams-board');

      this._bindEvents();
      this._loadSavedState();
    }

    _bindEvents() {
      if (this.$btnAllPresent) {
        this.$btnAllPresent.addEventListener('click', () => {
          this.absentIds.clear();
          this.selectedSwap = null;
          this._saveState();
          this.render();
          if (this.hasLiveOverride) {
            this._emitTeamsChanged();
          }
          this.onNotify('Todos los jugadores marcados como presentes.');
        });
      }

      if (this.$btnTeams2) {
        this.$btnTeams2.addEventListener('click', () => this.generateTeams(2));
      }

      if (this.$btnTeams3) {
        this.$btnTeams3.addEventListener('click', () => this.generateTeams(3));
      }

      if (this.$btnCopyTeams) {
        this.$btnCopyTeams.addEventListener('click', () => this.copyTeamsWhatsApp());
      }

      if (this.$btnResetTeams) {
        this.$btnResetTeams.addEventListener('click', () => this.clearLiveOverride());
      }
    }

    _loadSavedState() {
      try {
        const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
        if (Array.isArray(raw.absentIds)) {
          this.absentIds = new Set(raw.absentIds);
        }
        if (raw.teamCount === 2 || raw.teamCount === 3) {
          this.teamCount = raw.teamCount;
        }
        if (Array.isArray(raw.teams)) {
          this.teams = raw.teams;
        }
        if (typeof raw.hasLiveOverride === 'boolean') {
          this.hasLiveOverride = raw.hasLiveOverride;
        }
      } catch {}
    }

    _saveState() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
          absentIds: Array.from(this.absentIds),
          teamCount: this.teamCount,
          teams: this.teams,
          hasLiveOverride: this.hasLiveOverride
        }));
      } catch {}
    }

    _emitTeamsChanged() {
      this.onTeamsChanged(this.hasLiveOverride ? this.teams : null, this.byId, this.getPresentPlayers());
    }

    async load() {
      try {
        const res = await fetch('./data/plantilla.json', { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        this.players = Array.isArray(data)
          ? data
          : (Array.isArray(data?.jugadores) ? data.jugadores : []);
        this.byId.clear();
        for (const p of this.players) {
          this.byId.set(p.id, p);
        }
        for (const id of Array.from(this.absentIds)) {
          if (!this.byId.has(id)) this.absentIds.delete(id);
        }
        for (const team of this.teams) {
          team.playerIds = (team.playerIds || []).filter((id) => this.byId.has(id) && !this.absentIds.has(id));
        }
        if (this.teams.length === 0 && this.players.length > 0) {
          this.generateTeams(2, true, false);
        } else {
          this.render();
          if (this.hasLiveOverride) {
            this._emitTeamsChanged();
          }
        }
      } catch (err) {
        if (this.$grid) {
          this.$grid.innerHTML = `<div class="empty-state">No se pudo cargar data/plantilla.json (${escapeHtml(err.message)}).</div>`;
        }
      }
    }

    getPresentPlayers() {
      return this.players.filter((p) => !this.absentIds.has(p.id));
    }

    toggleAbsent(playerId) {
      let removedFromTeam = false;
      if (this.absentIds.has(playerId)) {
        this.absentIds.delete(playerId);
      } else {
        this.absentIds.add(playerId);
        for (const team of this.teams) {
          const idx = team.playerIds.indexOf(playerId);
          if (idx !== -1) {
            team.playerIds.splice(idx, 1);
            removedFromTeam = true;
          }
        }
        if (this.selectedSwap && this.selectedSwap.playerId === playerId) {
          this.selectedSwap = null;
        }
      }
      this._saveState();
      this.render();
      if (this.hasLiveOverride) {
        this._emitTeamsChanged();
      }
      if (removedFromTeam) {
        const p = this.byId.get(playerId);
        this.onNotify(`${p ? p.nombre : 'Jugador'} marcado baja y retirado de los equipos y la pizarra.`);
      }
    }

    clearLiveOverride() {
      this.hasLiveOverride = false;
      this.selectedSwap = null;
      this._saveState();
      this.render();
      this._emitTeamsChanged();
      this.onNotify('Pizarra restaurada al reparto original de semana_actual.json.');
    }

    _sortTeamPlayers(playerIds) {
      return playerIds.slice().sort((a, b) => {
        const pa = this.byId.get(a);
        const pb = this.byId.get(b);
        if (!pa || !pb) return 0;
        const oa = POS_ORDER[pa.pos] ?? 99;
        const ob = POS_ORDER[pb.pos] ?? 99;
        if (oa !== ob) return oa - ob;
        return String(pa.nombre).localeCompare(String(pb.nombre), 'es');
      });
    }

    generateTeams(count, silent = false, activateLive = true) {
      const k = count === 3 ? 3 : 2;
      const present = this.getPresentPlayers();
      if (present.length < k) {
        this.onNotify(`Necesitas al menos ${k} jugadores presentes para repartir en ${k} equipos.`, true);
        return;
      }

      this.teamCount = k;
      this.selectedSwap = null;

      const presets = TEAM_PRESETS[k];
      const buckets = presets.map((pr) => ({
        id: pr.id,
        nombre: pr.nombre,
        color: pr.color,
        playerIds: [],
        lineCounts: { POR: 0, DEF: 0, MED: 0, ATA: 0, POL: 0 }
      }));

      const byLine = { POR: [], DEF: [], MED: [], ATA: [], POL: [] };
      for (const p of present) {
        byLine[getLine(p)].push(p);
      }

      for (const lk of LINE_KEYS) {
        const grouped = new Map();
        for (const p of byLine[lk]) {
          if (!grouped.has(p.pos)) grouped.set(p.pos, []);
          grouped.get(p.pos).push(p);
        }
        const ordered = [];
        for (const list of grouped.values()) {
          ordered.push(...shuffleArray(list));
        }

        for (const player of ordered) {
          let bestIdx = 0;
          let minLine = Infinity;
          let minTotal = Infinity;
          const indices = shuffleArray(buckets.map((_, i) => i));
          for (const idx of indices) {
            const b = buckets[idx];
            const lc = b.lineCounts[lk];
            const tc = b.playerIds.length;
            if (lc < minLine || (lc === minLine && tc < minTotal)) {
              minLine = lc;
              minTotal = tc;
              bestIdx = idx;
            }
          }
          buckets[bestIdx].playerIds.push(player.id);
          buckets[bestIdx].lineCounts[lk] += 1;
        }
      }

      let guard = 0;
      while (guard < 20) {
        guard++;
        let maxIdx = 0;
        let minIdx = 0;
        for (let i = 1; i < buckets.length; i++) {
          if (buckets[i].playerIds.length > buckets[maxIdx].playerIds.length) maxIdx = i;
          if (buckets[i].playerIds.length < buckets[minIdx].playerIds.length) minIdx = i;
        }
        if (buckets[maxIdx].playerIds.length - buckets[minIdx].playerIds.length <= 1) break;
        let movePos = buckets[maxIdx].playerIds.length - 1;
        for (let i = buckets[maxIdx].playerIds.length - 1; i >= 0; i--) {
          const p = this.byId.get(buckets[maxIdx].playerIds[i]);
          if (p && getLine(p) !== 'POR') {
            movePos = i;
            break;
          }
        }
        const [movedId] = buckets[maxIdx].playerIds.splice(movePos, 1);
        buckets[minIdx].playerIds.push(movedId);
      }

      this.teams = buckets.map((b) => ({
        id: b.id,
        nombre: b.nombre,
        color: b.color,
        playerIds: this._sortTeamPlayers(b.playerIds)
      }));

      this.hasLiveOverride = Boolean(activateLive);
      this._saveState();
      this.render();
      if (this.hasLiveOverride) {
        this._emitTeamsChanged();
      }
      if (!silent) {
        this.onNotify(`Equipos repartidos en ${k} grupos (${present.length} presentes) y pizarra 2D actualizada.`);
      }
    }

    handlePlayerSwapTap(teamIdx, playerId) {
      if (!this.selectedSwap) {
        this.selectedSwap = { teamIdx, playerId };
        this.renderTeams();
        return;
      }

      if (this.selectedSwap.teamIdx === teamIdx && this.selectedSwap.playerId === playerId) {
        this.selectedSwap = null;
        this.renderTeams();
        return;
      }

      const tA = this.teams[this.selectedSwap.teamIdx];
      const tB = this.teams[teamIdx];
      if (!tA || !tB) {
        this.selectedSwap = null;
        this.renderTeams();
        return;
      }

      const iA = tA.playerIds.indexOf(this.selectedSwap.playerId);
      const iB = tB.playerIds.indexOf(playerId);
      if (iA !== -1 && iB !== -1 && this.selectedSwap.teamIdx !== teamIdx) {
        const tmp = tA.playerIds[iA];
        tA.playerIds[iA] = tB.playerIds[iB];
        tB.playerIds[iB] = tmp;
        tA.playerIds = this._sortTeamPlayers(tA.playerIds);
        tB.playerIds = this._sortTeamPlayers(tB.playerIds);
        const pA = this.byId.get(tmp);
        const pB = this.byId.get(playerId);
        this.hasLiveOverride = true;
        this._saveState();
        this.selectedSwap = null;
        this.renderTeams();
        this._emitTeamsChanged();
        this.onNotify(`Intercambiados: ${pA ? pA.nombre : ''} ↔ ${pB ? pB.nombre : ''} (pizarra 2D actualizada).`);
        return;
      }

      this.selectedSwap = null;
      this.renderTeams();
    }

    async copyTeamsWhatsApp() {
      if (!this.teams || this.teams.length === 0) {
        this.onNotify('Genera primero el reparto en 2 o 3 equipos.', true);
        return;
      }

      const total = this.teams.reduce((acc, t) => acc + t.playerIds.length, 0);
      const lines = [
        '👕 *Aranda Riber Infantil C · Reparto de petos*',
        `Presentes: ${total} jugadores`,
        ''
      ];

      for (const team of this.teams) {
        const icon = team.color === 'A' ? '🔵' : team.color === 'B' ? '🔴' : team.color === 'C' ? '🟡' : '🟢';
        const names = team.playerIds
          .map((id) => this.byId.get(id))
          .filter(Boolean)
          .map((p) => (p.linea === 'POR' ? `${p.nombre} (POR)` : p.nombre));
        lines.push(`${icon} *${team.nombre}* (${names.length}):`);
        lines.push(names.length > 0 ? names.join(', ') : '—');
        lines.push('');
      }

      const message = lines.join('\n').trim();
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

      window.__lastTeamsShareText = message;
      if (copied) {
        this.onNotify('Reparto de petos copiado para WhatsApp.');
      } else {
        window.prompt('Copia este reparto para WhatsApp:', message);
      }
    }

    render() {
      this.renderAttendance();
      this.renderTeams();
    }

    renderAttendance() {
      if (!this.$grid || !this.$count) return;
      const present = this.getPresentPlayers();
      const porCount = present.filter((p) => getLine(p) === 'POR').length;
      const fieldCount = present.length - porCount;
      this.$count.textContent = `Presentes: ${present.length} / ${this.players.length} (${porCount} POR + ${fieldCount} JUG)`;

      this.$grid.innerHTML = '';
      for (const p of this.players) {
        const isAbsent = this.absentIds.has(p.id);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `attendance-pill${isAbsent ? ' is-absent' : ''}${p.linea === 'POR' ? ' is-gk' : ''}`;
        btn.setAttribute('aria-pressed', String(!isAbsent));
        btn.title = isAbsent ? `${p.nombre} (Baja) — pulsa para marcar presente` : `${p.nombre} (Presente) — pulsa para marcar baja`;
        btn.innerHTML = `
          <span class="att-pos">${escapeHtml(p.pos)}</span>
          <span class="att-name">${escapeHtml(p.nombre)}</span>
          <span class="att-line">${escapeHtml(p.linea)}</span>
        `;
        btn.addEventListener('click', () => this.toggleAbsent(p.id));
        this.$grid.appendChild(btn);
      }
    }

    renderTeams() {
      if (!this.$teamsBoard) return;

      if (this.$btnResetTeams) {
        this.$btnResetTeams.hidden = !this.hasLiveOverride;
      }

      if (this.$swapHint) {
        if (this.selectedSwap) {
          const p = this.byId.get(this.selectedSwap.playerId);
          this.$swapHint.textContent = `Seleccionado: ${p ? p.nombre : ''} — pulsa otro jugador de otro equipo para intercambiar (o vuelve a pulsar para cancelar).`;
          this.$swapHint.classList.add('is-active');
        } else if (this.hasLiveOverride) {
          this.$swapHint.textContent = 'Sincronizado en vivo con la pizarra 2D. Pulsa dos jugadores para intercambiarlos.';
          this.$swapHint.classList.remove('is-active');
        } else {
          this.$swapHint.textContent = 'Pulsa en dos jugadores de equipos distintos para intercambiarlos y actualizar la pizarra 2D.';
          this.$swapHint.classList.remove('is-active');
        }
      }

      if (this.teams.length === 0) {
        this.$teamsBoard.innerHTML = '<div class="empty-state">Pulsa «2 equipos» o «3 equipos» para repartir a los presentes.</div>';
        return;
      }

      this.$teamsBoard.innerHTML = '';
      this.$teamsBoard.className = `teams-columns cols-${this.teams.length}`;

      this.teams.forEach((team, teamIdx) => {
        const col = document.createElement('div');
        col.className = `task-team-box team-color-${team.color}`;

        const lc = { POR: 0, DEF: 0, MED: 0, ATA: 0, POL: 0 };
        const players = team.playerIds.map((id) => this.byId.get(id)).filter(Boolean);
        for (const p of players) {
          lc[getLine(p)] += 1;
        }

        col.innerHTML = `
          <div class="team-box-head">
            <strong><i class="dot dot-${team.color.toLowerCase()}"></i>${escapeHtml(team.nombre)}</strong>
            <span class="badge badge-neutral">${players.length}</span>
          </div>
          <div class="team-line-stats">POR ${lc.POR} · DEF ${lc.DEF} · MED ${lc.MED} · ATA ${lc.ATA} · POL ${lc.POL}</div>
        `;

        const list = document.createElement('div');
        list.className = 'team-swap-list';
        for (const p of players) {
          const isSel = Boolean(this.selectedSwap && this.selectedSwap.teamIdx === teamIdx && this.selectedSwap.playerId === p.id);
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = `team-swap-btn${isSel ? ' is-selected' : ''}`;
          chip.innerHTML = `
            <span class="swap-pos-badge">${escapeHtml(p.pos)}</span>
            <span class="swap-name">${escapeHtml(p.nombre)}</span>
            <span class="swap-pos">${escapeHtml(p.linea)}</span>
          `;
          chip.addEventListener('click', () => this.handlePlayerSwapTap(teamIdx, p.id));
          list.appendChild(chip);
        }
        col.appendChild(list);
        this.$teamsBoard.appendChild(col);
      });
    }
  }

  window.AttendanceManager = AttendanceManager;
})();
