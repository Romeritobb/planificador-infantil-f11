/* ==========================================================================
   AttendanceManager · Asistencia, historial privado de faltas y equipos
   - Historial guardado EXCLUSIVAMENTE en localStorage del navegador.
   - Nunca escribe en archivos JSON del repositorio ni expone datos a jugadores.
   ========================================================================== */

(function () {
  'use strict';

  const STORAGE_KEY = 'aranda_attendance_state_v2';
  const HISTORY_KEY = 'aranda_attendance_history_v1';
  const REASONS = ['Justificada', 'Lesión', 'Sin avisar'];
  const DEFAULT_REASON = 'Justificada';
  const LINE_KEYS = ['POR', 'DEF', 'MED', 'ATA', 'POL'];
  const POS_ORDER = { POR: 0, DFC: 1, LAT: 2, MED: 3, DEL: 4, POL: 5 };

  const TEAM_PRESETS = {
    2: [
      { id: 'A', nombre: 'Azul (Aranda Riber)', color: 'A' },
      { id: 'B', nombre: 'Rojo (Rival)', color: 'B' }
    ],
    3: [
      { id: 'A', nombre: 'Azul', color: 'A' },
      { id: 'B', nombre: 'Rojo', color: 'B' },
      { id: 'G', nombre: 'Verde', color: 'G' }
    ]
  };

  const ZONE_LABELS = {
    A: 'Azul',
    B: 'Rojo',
    G: 'Verde',
    C: 'Comodines',
    ABSENT: 'Ausentes / Bajas'
  };

  function getLine(player) {
    if (player && LINE_KEYS.includes(player.linea)) return player.linea;
    if (player && player.pos === 'POR') return 'POR';
    if (player && (player.pos === 'DFC' || player.pos === 'LAT')) return 'DEF';
    if (player && player.pos === 'DEL') return 'ATA';
    if (player && player.pos === 'POL') return 'POL';
    return 'MED';
  }

  function normalizeText(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  }

  function normalizeReason(raw) {
    const n = normalizeText(raw);
    if (n === 'lesion') return 'Lesión';
    if (n === 'sin avisar') return 'Sin avisar';
    return 'Justificada';
  }

  function reasonSlug(reason) {
    const r = normalizeReason(reason);
    if (r === 'Lesión') return 'lesion';
    if (r === 'Sin avisar') return 'sin-avisar';
    return 'justificada';
  }

  function formatDateShort(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '';
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  }

  function todayIso() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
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

  function csvEscape(val) {
    const s = String(val ?? '');
    if (/[",\n;]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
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

  function downloadFile(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  class AttendanceManager {
    constructor(options = {}) {
      this.onNotify = options.onNotify || (() => {});
      this.onTeamsChanged = options.onTeamsChanged || (() => {});
      this.onAttendanceChanged = options.onAttendanceChanged || (() => {});
      this.players = [];
      this.byId = new Map();
      this.absentIds = new Set();
      this.absenceReasons = new Map(); // playerId -> reason
      this.teamCount = 2;
      this.teams = [];
      this.comodinesIds = [];
      this.hasLiveOverride = false;
      this.selectedPlayerId = null;
      this.dragPlayerId = null;

      // Contexto de fecha y sesión actual
      this.currentDate = todayIso();
      this.currentDayLabel = '';
      this.pendingSession = null;

      // Sincronización opcional en la nube (Firebase, solo index.html)
      this.cloudSync = null;
      this._remoteSessionOverrideDates = new Set();

      // Historial privado (localStorage)
      this.history = { version: 1, sessions: {} };
      this.sortBy = 'nombre'; // nombre | pct | faltas
      this.sortDir = 'asc';
      this.expandedHistoryIds = new Set();

      // Referencias DOM
      this.$count = document.getElementById('attendance-count');
      this.$grid = document.getElementById('attendance-grid');
      this.$btnAllPresent = document.getElementById('btn-all-present');
      this.$dateInput = document.getElementById('attendance-date');
      this.$dateStatus = document.getElementById('attendance-date-status');
      this.$btnSaveAttendance = document.getElementById('btn-save-attendance');
      this.$reasonsBox = document.getElementById('absence-reasons-box');
      this.$reasonsList = document.getElementById('absence-reasons-list');

      this.$btnTeams2 = document.getElementById('btn-make-teams-2');
      this.$btnTeams3 = document.getElementById('btn-make-teams-3');
      this.$btnCopyTeams = document.getElementById('btn-copy-teams');
      this.$btnResetTeams = document.getElementById('btn-reset-teams');
      this.$swapHint = document.getElementById('swap-hint');
      this.$quickMoveBar = document.getElementById('quick-move-bar');
      this.$teamsBoard = document.getElementById('teams-board');

      this.$historyTotal = document.getElementById('history-sessions-total');
      this.$sortBtns = Array.from(document.querySelectorAll('.sort-btn[data-sort]'));
      this.$faultsList = document.getElementById('faults-list');
      this.$savedSessionsList = document.getElementById('saved-sessions-list');
      this.$btnBackupExport = document.getElementById('btn-backup-export');
      this.$btnBackupImport = document.getElementById('btn-backup-import');
      this.$inputBackupImport = document.getElementById('input-backup-import');
      this.$btnExportCsv = document.getElementById('btn-export-csv');

      this._bindEvents();
      this._loadSavedState();
      this._loadHistory();
    }

    _bindEvents() {
      if (this.$btnAllPresent) {
        this.$btnAllPresent.addEventListener('click', () => {
          this.absentIds.clear();
          this.absenceReasons.clear();
          this.selectedPlayerId = null;
          this._reconcileZones();
          this._saveState();
          this.render();
          if (this.hasLiveOverride) this._emitTeamsChanged();
          if (this.cloudSync && this.cloudSync.isAuthenticated()) {
            this.cloudSync.saveSessionTeams(this.currentDate, this.getSessionTeamsPayload());
          }
          this.onNotify('Todos los jugadores marcados como presentes.');
        });
      }

      if (this.$dateInput) {
        this.$dateInput.addEventListener('change', () => {
          const val = this.$dateInput.value;
          if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return;
          this.currentDate = val;
          const existing = this.history.sessions[val];
          if (existing) {
            this.currentDayLabel = existing.dia || '';
            this._applyAbsencesFromMap(existing.absences || {});
            this._saveState();
          } else {
            this.currentDayLabel = '';
          }
          this.render();
          if (this.cloudSync && typeof this.cloudSync.watchSessionTeams === 'function') {
            this.cloudSync.watchSessionTeams(this.currentDate);
          }
        });
      }

      if (this.$btnSaveAttendance) {
        this.$btnSaveAttendance.addEventListener('click', () => this.saveCurrentSession());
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

      this.$sortBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
          const field = btn.dataset.sort;
          if (this.sortBy === field) {
            this.sortDir = this.sortDir === 'asc' ? 'desc' : 'asc';
          } else {
            this.sortBy = field;
            this.sortDir = field === 'nombre' ? 'asc' : (field === 'faltas' ? 'desc' : 'asc');
          }
          this.renderHistory();
        });
      });

      if (this.$btnBackupExport) {
        this.$btnBackupExport.addEventListener('click', () => this.exportBackupJson());
      }

      if (this.$btnBackupImport && this.$inputBackupImport) {
        this.$btnBackupImport.addEventListener('click', () => this.$inputBackupImport.click());
        this.$inputBackupImport.addEventListener('change', (e) => {
          const file = e.target.files && e.target.files[0];
          if (file) this.importBackupJson(file);
          e.target.value = '';
        });
      }

      if (this.$btnExportCsv) {
        this.$btnExportCsv.addEventListener('click', () => this.exportSummaryCsv());
      }
    }

    _loadSavedState() {
      try {
        const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
        if (Array.isArray(raw.absentIds)) {
          this.absentIds = new Set(raw.absentIds);
        }
        if (raw.absenceReasons && typeof raw.absenceReasons === 'object') {
          this.absenceReasons = new Map(
            Object.entries(raw.absenceReasons).map(([k, v]) => [k, normalizeReason(v)])
          );
        }
        if (raw.teamCount === 2 || raw.teamCount === 3) {
          this.teamCount = raw.teamCount;
        }
        if (Array.isArray(raw.teams)) {
          // Compatibilidad hacia atrás: si el antiguo 3er equipo tenía id/color 'C', migrar a 'G' (Verde)
          this.teams = raw.teams.map((t) => {
            if (this.teamCount === 3 && t && (t.id === 'C' || t.color === 'C')) {
              return {
                id: 'G',
                nombre: 'Verde',
                color: 'G',
                playerIds: Array.isArray(t.playerIds) ? t.playerIds : []
              };
            }
            return t;
          });
        }
        if (Array.isArray(raw.comodinesIds)) {
          this.comodinesIds = raw.comodinesIds;
        }
        if (typeof raw.hasLiveOverride === 'boolean') {
          this.hasLiveOverride = raw.hasLiveOverride;
        }
      } catch {}
    }

    _saveState() {
      try {
        const reasonsObj = {};
        for (const id of this.absentIds) {
          reasonsObj[id] = normalizeReason(this.absenceReasons.get(id) || DEFAULT_REASON);
        }
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
          absentIds: Array.from(this.absentIds),
          absenceReasons: reasonsObj,
          teamCount: this.teamCount,
          teams: this.teams,
          comodinesIds: this.comodinesIds,
          hasLiveOverride: this.hasLiveOverride
        }));
      } catch {}
    }

    _loadHistory() {
      try {
        const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || '{}');
        if (raw && raw.sessions && typeof raw.sessions === 'object') {
          this.history = { version: 1, sessions: raw.sessions };
          return;
        }
      } catch {}
      this.history = { version: 1, sessions: {} };
    }

    _saveHistory() {
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(this.history));
      } catch {}
    }

    _emitTeamsChanged() {
      if (!this.hasLiveOverride) {
        this.onTeamsChanged(null, this.byId, this.getPresentPlayers());
        return;
      }
      const livePayload = this.teams.map((t) => ({
        id: t.id,
        nombre: t.nombre,
        color: t.color,
        playerIds: t.playerIds.slice()
      }));
      if (this.comodinesIds.length > 0) {
        livePayload.push({
          id: 'C',
          nombre: 'Comodines',
          color: 'C',
          playerIds: this.comodinesIds.slice()
        });
      }
      this.onTeamsChanged(livePayload, this.byId, this.getPresentPlayers());
    }

    _emitAttendanceChanged() {
      if (this.players.length === 0) return;
      this.onAttendanceChanged(this.getPresentPlayers(), new Set(this.absentIds), this.byId);
    }

    _applyAbsencesFromMap(absMap) {
      this.absentIds.clear();
      this.absenceReasons.clear();
      for (const [id, reason] of Object.entries(absMap || {})) {
        if (this.byId.has(id)) {
          this.absentIds.add(id);
          this.absenceReasons.set(id, normalizeReason(reason));
        }
      }
    }

    _collectSessionAssignedNames(session) {
      const names = new Set();
      for (const b of (session?.bloques || [])) {
        if (Array.isArray(b.equipos)) {
          for (const eq of b.equipos) {
            for (const nm of (eq.jugadores || [])) {
              names.add(normalizeText(nm));
            }
          }
        }
        if (b.pizarra && Array.isArray(b.pizarra.jugadores)) {
          for (const j of b.pizarra.jugadores) {
            if (j && j.nombre) names.add(normalizeText(j.nombre));
          }
        }
      }
      return names;
    }

    setSessionContext(session) {
      if (!session) return;
      if (this.players.length === 0) {
        this.pendingSession = session;
        return;
      }

      const fecha = /^\d{4}-\d{2}-\d{2}$/.test(session.fecha || '') ? session.fecha : todayIso();
      this.currentDate = fecha;
      this.currentDayLabel = session.dia || '';
      if (this.$dateInput) this.$dateInput.value = fecha;

      const existing = this.history.sessions[fecha];
      if (existing) {
        this._applyAbsencesFromMap(existing.absences || {});
      } else {
        const assignedNames = this._collectSessionAssignedNames(session);
        if (assignedNames.size > 0) {
          this.absentIds.clear();
          this.absenceReasons.clear();
          for (const p of this.players) {
            if (!assignedNames.has(normalizeText(p.nombre))) {
              this.absentIds.add(p.id);
              this.absenceReasons.set(p.id, DEFAULT_REASON);
            }
          }
        }
      }

      this.selectedPlayerId = null;
      if (!this.hasLiveOverride && this.players.length > 0) {
        this.generateTeams(this.teamCount || 2, true, false);
        if (this.cloudSync && typeof this.cloudSync.watchSessionTeams === 'function') {
          this.cloudSync.watchSessionTeams(this.currentDate);
        }
        return;
      }
      this._reconcileZones();
      this._saveState();
      this.render();
      if (this.hasLiveOverride) this._emitTeamsChanged();
      if (this.cloudSync && typeof this.cloudSync.watchSessionTeams === 'function') {
        this.cloudSync.watchSessionTeams(this.currentDate);
      }
    }

    // ------------------- Hooks para Firebase Sync (anti-bucle) -------------------

    setCloudSync(syncBridge) {
      this.cloudSync = syncBridge || null;
      if (this.cloudSync && typeof this.cloudSync.watchSessionTeams === 'function' && this.currentDate) {
        this.cloudSync.watchSessionTeams(this.currentDate);
      }
    }

    getLocalHistorySessions() {
      try {
        return JSON.parse(JSON.stringify(this.history.sessions || {}));
      } catch {
        return {};
      }
    }

    getSessionTeamsPayload() {
      const reasonsObj = {};
      for (const id of this.absentIds) {
        reasonsObj[id] = normalizeReason(this.absenceReasons.get(id) || DEFAULT_REASON);
      }
      return {
        fecha: this.currentDate,
        dia: this.currentDayLabel || '',
        teamCount: this.teamCount,
        teams: this.teams.map((t) => ({
          id: t.id,
          nombre: t.nombre,
          color: t.color,
          playerIds: Array.isArray(t.playerIds) ? t.playerIds.slice() : []
        })),
        comodinesIds: this.comodinesIds.slice(),
        absentIds: Array.from(this.absentIds),
        absenceReasons: reasonsObj,
        hasLiveOverride: this.hasLiveOverride,
        updatedAt: new Date().toISOString()
      };
    }

    applyRemoteHistory(remoteSessionsMap) {
      const normalized = {};
      for (const [fecha, sess] of Object.entries(remoteSessionsMap || {})) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !sess || typeof sess !== 'object') continue;
        const cleanAbs = {};
        if (sess.absences && typeof sess.absences === 'object') {
          for (const [id, r] of Object.entries(sess.absences)) {
            if (this.byId.size === 0 || this.byId.has(id)) {
              cleanAbs[id] = normalizeReason(r);
            }
          }
        }
        const presentIds = Array.isArray(sess.presentIds)
          ? sess.presentIds.filter((id) => this.byId.size === 0 || this.byId.has(id))
          : this.players.filter((p) => !Object.prototype.hasOwnProperty.call(cleanAbs, p.id)).map((p) => p.id);
        normalized[fecha] = {
          fecha,
          dia: String(sess.dia || ''),
          updatedAt: String(sess.updatedAt || new Date().toISOString()),
          presentIds,
          absences: cleanAbs
        };
      }

      this.history.sessions = normalized;
      this._saveHistory();
      this.renderDateStatus();
      this.renderHistory();

      if (
        normalized[this.currentDate] &&
        !this._remoteSessionOverrideDates.has(this.currentDate) &&
        !this.hasLiveOverride
      ) {
        this._applyAbsencesFromMap(normalized[this.currentDate].absences || {});
        this._reconcileZones();
        this._saveState();
        this.renderAttendance();
        this.renderAbsenceReasons();
        this.renderTeams();
      }
    }

    applyRemoteSessionTeams(fecha, remoteDoc) {
      if (fecha !== this.currentDate) return;
      if (!remoteDoc) {
        if (this._remoteSessionOverrideDates.has(fecha)) {
          this._remoteSessionOverrideDates.delete(fecha);
          this.hasLiveOverride = false;
          this.generateTeams(this.teamCount || 2, true, false);
          this._emitTeamsChanged();
        }
        return;
      }

      this._remoteSessionOverrideDates.add(fecha);
      const tc = remoteDoc.teamCount === 3 ? 3 : 2;
      this.teamCount = tc;

      if (Array.isArray(remoteDoc.teams) && remoteDoc.teams.length > 0) {
        this.teams = remoteDoc.teams.map((t) => {
          if (tc === 3 && t && (t.id === 'C' || t.color === 'C')) {
            return {
              id: 'G',
              nombre: 'Verde',
              color: 'G',
              playerIds: Array.isArray(t.playerIds) ? t.playerIds.slice() : []
            };
          }
          return {
            id: String(t.id || t.color || 'A'),
            nombre: String(t.nombre || ZONE_LABELS[t.color] || 'Equipo'),
            color: String(t.color || t.id || 'A'),
            playerIds: Array.isArray(t.playerIds) ? t.playerIds.slice() : []
          };
        });
      }

      this.comodinesIds = Array.isArray(remoteDoc.comodinesIds) ? remoteDoc.comodinesIds.slice() : [];

      this.absentIds.clear();
      this.absenceReasons.clear();
      const absReasons = remoteDoc.absenceReasons && typeof remoteDoc.absenceReasons === 'object'
        ? remoteDoc.absenceReasons
        : {};
      if (Array.isArray(remoteDoc.absentIds)) {
        for (const id of remoteDoc.absentIds) {
          if (this.byId.size === 0 || this.byId.has(id)) {
            this.absentIds.add(id);
            this.absenceReasons.set(id, normalizeReason(absReasons[id] || DEFAULT_REASON));
          }
        }
      }

      this.hasLiveOverride = remoteDoc.hasLiveOverride !== false;
      this._reconcileZones();
      this._saveState();
      this.render();
      this._emitTeamsChanged();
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
          if (!this.byId.has(id)) {
            this.absentIds.delete(id);
            this.absenceReasons.delete(id);
          }
        }
        this._reconcileZones();

        if (this.$dateInput && !this.$dateInput.value) {
          this.$dateInput.value = this.currentDate;
        }

        if (this.pendingSession) {
          const s = this.pendingSession;
          this.pendingSession = null;
          this.setSessionContext(s);
          return;
        }

        if (this.teams.length === 0 && this.players.length > 0) {
          this.generateTeams(2, true, false);
        } else {
          this.render();
          if (this.hasLiveOverride) this._emitTeamsChanged();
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

    setAbsenceReason(playerId, reason) {
      if (!this.absentIds.has(playerId)) return;
      this.absenceReasons.set(playerId, normalizeReason(reason));
      this._saveState();
      this.renderAttendance();
      this.renderAbsenceReasons();
      this.renderTeams();
      if (this.cloudSync && this.cloudSync.isAuthenticated()) {
        this.cloudSync.saveSessionTeams(this.currentDate, this.getSessionTeamsPayload());
      }
    }

    toggleAbsent(playerId) {
      let removedFromTeam = false;
      if (this.absentIds.has(playerId)) {
        this.absentIds.delete(playerId);
        this.absenceReasons.delete(playerId);
      } else {
        this.absentIds.add(playerId);
        if (!this.absenceReasons.has(playerId)) {
          this.absenceReasons.set(playerId, DEFAULT_REASON);
        }
        for (const team of this.teams) {
          const idx = team.playerIds.indexOf(playerId);
          if (idx !== -1) {
            team.playerIds.splice(idx, 1);
            removedFromTeam = true;
          }
        }
        const cIdx = this.comodinesIds.indexOf(playerId);
        if (cIdx !== -1) {
          this.comodinesIds.splice(cIdx, 1);
          removedFromTeam = true;
        }
        if (this.selectedPlayerId === playerId) {
          this.selectedPlayerId = null;
        }
      }
      this._reconcileZones();
      this._saveState();
      this.render();
      if (this.hasLiveOverride) this._emitTeamsChanged();
      if (this.cloudSync && this.cloudSync.isAuthenticated()) {
        this.cloudSync.saveSessionTeams(this.currentDate, this.getSessionTeamsPayload());
      }
      if (removedFromTeam) {
        const p = this.byId.get(playerId);
        this.onNotify(`${p ? p.nombre : 'Jugador'} marcado baja y movido a Ausentes.`);
      }
    }

    saveCurrentSession() {
      const fecha = this.$dateInput ? this.$dateInput.value : this.currentDate;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
        this.onNotify('Selecciona una fecha válida antes de guardar la asistencia.', true);
        return;
      }

      this.currentDate = fecha;
      const isUpdate = Boolean(this.history.sessions[fecha]);
      const presentIds = [];
      const absences = {};

      for (const p of this.players) {
        if (this.absentIds.has(p.id)) {
          absences[p.id] = normalizeReason(this.absenceReasons.get(p.id) || DEFAULT_REASON);
        } else {
          presentIds.push(p.id);
        }
      }

      this.history.sessions[fecha] = {
        fecha,
        dia: this.currentDayLabel || (this.history.sessions[fecha]?.dia || ''),
        updatedAt: new Date().toISOString(),
        presentIds,
        absences
      };

      this._saveHistory();
      if (this.cloudSync && this.cloudSync.isAuthenticated()) {
        this.cloudSync.saveAttendance(fecha, this.history.sessions[fecha]);
      }
      this.renderDateStatus();
      this.renderHistory();

      const nFaltas = Object.keys(absences).length;
      if (isUpdate) {
        this.onNotify(`Asistencia actualizada sin duplicar para ${formatDateShort(fecha)} (${presentIds.length} presentes, ${nFaltas} falta${nFaltas === 1 ? '' : 's'}).`);
      } else {
        this.onNotify(`Asistencia guardada para ${formatDateShort(fecha)} (${presentIds.length} presentes, ${nFaltas} falta${nFaltas === 1 ? '' : 's'}).`);
      }
    }

    updateHistoryAbsenceReason(fecha, playerId, newReason) {
      const sess = this.history.sessions[fecha];
      if (!sess || !sess.absences || !(playerId in sess.absences)) return;
      const r = normalizeReason(newReason);
      sess.absences[playerId] = r;
      sess.updatedAt = new Date().toISOString();
      this._saveHistory();
      if (this.cloudSync && this.cloudSync.isAuthenticated()) {
        this.cloudSync.saveAttendance(fecha, this.history.sessions[fecha]);
      }

      if (this.currentDate === fecha && this.absentIds.has(playerId)) {
        this.absenceReasons.set(playerId, r);
        this._saveState();
        this.renderAttendance();
        this.renderAbsenceReasons();
      }
      this.renderHistory();
      const p = this.byId.get(playerId);
      this.onNotify(`Motivo actualizado para ${p ? p.nombre : 'jugador'} (${formatDateShort(fecha)}): ${r}.`);
    }

    removeHistoryAbsence(fecha, playerId) {
      const sess = this.history.sessions[fecha];
      if (!sess || !sess.absences || !(playerId in sess.absences)) return;
      delete sess.absences[playerId];
      if (!Array.isArray(sess.presentIds)) sess.presentIds = [];
      if (!sess.presentIds.includes(playerId)) sess.presentIds.push(playerId);
      sess.updatedAt = new Date().toISOString();
      this._saveHistory();
      if (this.cloudSync && this.cloudSync.isAuthenticated()) {
        this.cloudSync.saveAttendance(fecha, this.history.sessions[fecha]);
      }

      if (this.currentDate === fecha) {
        this.absentIds.delete(playerId);
        this.absenceReasons.delete(playerId);
        this._reconcileZones();
        this._saveState();
        this.renderAttendance();
        this.renderAbsenceReasons();
        this.renderTeams();
        if (this.hasLiveOverride) this._emitTeamsChanged();
      }
      this.renderHistory();
      const p = this.byId.get(playerId);
      this.onNotify(`Falta eliminada: ${p ? p.nombre : 'jugador'} pasa a presente el ${formatDateShort(fecha)}.`);
    }

    deleteHistorySession(fecha) {
      if (!this.history.sessions[fecha]) return;
      if (!window.confirm(`¿Borrar el registro completo de asistencia del ${formatDateShort(fecha)}?`)) return;
      delete this.history.sessions[fecha];
      this._saveHistory();
      if (this.cloudSync && this.cloudSync.isAuthenticated()) {
        this.cloudSync.deleteAttendance(fecha);
      }
      this.renderDateStatus();
      this.renderHistory();
      this.onNotify(`Registro del ${formatDateShort(fecha)} eliminado.`);
    }

    _computeStats() {
      const sessionKeys = Object.keys(this.history.sessions).sort((a, b) => b.localeCompare(a));
      const totalSessions = sessionKeys.length;

      const rows = this.players.map((p) => {
        let attended = 0;
        const counts = { Justificada: 0, 'Lesión': 0, 'Sin avisar': 0 };
        const details = [];

        for (const fecha of sessionKeys) {
          const sess = this.history.sessions[fecha];
          const abs = sess.absences || {};
          if (Object.prototype.hasOwnProperty.call(abs, p.id)) {
            const reason = normalizeReason(abs[p.id]);
            counts[reason] = (counts[reason] || 0) + 1;
            details.push({ fecha, dia: sess.dia || '', reason });
          } else {
            attended += 1;
          }
        }

        const totalAbsences = details.length;
        const pct = totalSessions > 0 ? Math.round((attended / totalSessions) * 100) : 100;
        return { player: p, totalSessions, attended, totalAbsences, counts, pct, details };
      });

      const dir = this.sortDir === 'desc' ? -1 : 1;
      rows.sort((a, b) => {
        if (this.sortBy === 'pct') {
          if (a.pct !== b.pct) return (a.pct - b.pct) * dir;
        } else if (this.sortBy === 'faltas') {
          if (a.totalAbsences !== b.totalAbsences) return (a.totalAbsences - b.totalAbsences) * dir;
        }
        return String(a.player.nombre).localeCompare(String(b.player.nombre), 'es') * (this.sortBy === 'nombre' ? dir : 1);
      });

      return { sessionKeys, totalSessions, rows };
    }

    exportBackupJson() {
      const fname = `backup_asistencia_aranda_riber_${todayIso()}.json`;
      const payload = JSON.stringify({
        club: 'Aranda Riber Infantil C',
        exportedAt: new Date().toISOString(),
        version: 1,
        sessions: this.history.sessions
      }, null, 2);
      downloadFile(payload, fname, 'application/json;charset=utf-8');
      this.onNotify(`Copia de seguridad descargada: ${fname}.`);
    }

    async importBackupJson(file) {
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed.sessions !== 'object' || Array.isArray(parsed.sessions)) {
          throw new Error('Formato inválido: falta el objeto sessions.');
        }

        let imported = 0;
        for (const [fecha, sess] of Object.entries(parsed.sessions)) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !sess || typeof sess !== 'object') continue;
          const cleanAbs = {};
          if (sess.absences && typeof sess.absences === 'object') {
            for (const [id, r] of Object.entries(sess.absences)) {
              if (this.byId.has(id)) cleanAbs[id] = normalizeReason(r);
            }
          }
          const presentIds = this.players
            .filter((p) => !Object.prototype.hasOwnProperty.call(cleanAbs, p.id))
            .map((p) => p.id);

          this.history.sessions[fecha] = {
            fecha,
            dia: String(sess.dia || ''),
            updatedAt: String(sess.updatedAt || new Date().toISOString()),
            presentIds,
            absences: cleanAbs
          };
          imported += 1;
        }

        this._saveHistory();
        if (this.cloudSync && this.cloudSync.isAuthenticated()) {
          for (const [f, sObj] of Object.entries(this.history.sessions)) {
            this.cloudSync.saveAttendance(f, sObj);
          }
        }
        if (this.history.sessions[this.currentDate]) {
          this._applyAbsencesFromMap(this.history.sessions[this.currentDate].absences);
          this._reconcileZones();
          this._saveState();
        }
        this.render();
        this.onNotify(`Copia importada: ${imported} sesión(es) cargadas en este navegador.`);
      } catch (err) {
        this.onNotify(`No se pudo importar el backup (${err.message}).`, true);
      }
    }

    exportSummaryCsv() {
      const { rows } = this._computeStats();
      const header = ['Jugador', 'Posicion', 'Linea', 'Sesiones', 'Asistencias', 'Faltas', 'Justificada', 'Lesion', 'Sin avisar', '% Asistencia'];
      const lines = [header.map(csvEscape).join(',')];

      for (const r of rows) {
        lines.push([
          r.player.nombre,
          r.player.pos,
          r.player.linea,
          r.totalSessions,
          r.attended,
          r.totalAbsences,
          r.counts.Justificada,
          r.counts['Lesión'],
          r.counts['Sin avisar'],
          `${r.pct}%`
        ].map(csvEscape).join(','));
      }

      const fname = `resumen_asistencia_aranda_riber_${todayIso()}.csv`;
      // BOM UTF-8 para apertura correcta en Excel y Google Sheets
      downloadFile('\uFEFF' + lines.join('\r\n') + '\r\n', fname, 'text/csv;charset=utf-8');
      this.onNotify(`Resumen CSV descargado: ${fname}.`);
    }

    // ------------------- Zonas flexibles (Drag & Drop + 2 toques) -------------------

    _reconcileZones() {
      const seen = new Set();
      for (const team of this.teams) {
        const clean = [];
        for (const id of (team.playerIds || [])) {
          if (this.byId.has(id) && !this.absentIds.has(id) && !seen.has(id)) {
            seen.add(id);
            clean.push(id);
          }
        }
        team.playerIds = this._sortTeamPlayers(clean);
      }

      const cleanCom = [];
      for (const id of (this.comodinesIds || [])) {
        if (this.byId.has(id) && !this.absentIds.has(id) && !seen.has(id)) {
          seen.add(id);
          cleanCom.push(id);
        }
      }
      this.comodinesIds = this._sortTeamPlayers(cleanCom);

      if (this.teams.length > 0) {
        for (const p of this.players) {
          if (!this.absentIds.has(p.id) && !seen.has(p.id)) {
            let smallest = this.teams[0];
            for (let i = 1; i < this.teams.length; i++) {
              if (this.teams[i].playerIds.length < smallest.playerIds.length) smallest = this.teams[i];
            }
            smallest.playerIds.push(p.id);
            seen.add(p.id);
          }
        }
        for (const team of this.teams) {
          team.playerIds = this._sortTeamPlayers(team.playerIds);
        }
      }

      if (this.selectedPlayerId && !this.byId.has(this.selectedPlayerId)) {
        this.selectedPlayerId = null;
      }
    }

    _getPlayerZone(playerId) {
      if (this.absentIds.has(playerId)) return 'ABSENT';
      if (this.comodinesIds.includes(playerId)) return 'C';
      for (const team of this.teams) {
        if (team.playerIds.includes(playerId)) return team.id;
      }
      return null;
    }

    _countGoalkeepers(playerList) {
      return playerList.filter((p) => getLine(p) === 'POR').length;
    }

    clearLiveOverride() {
      this.hasLiveOverride = false;
      this.selectedPlayerId = null;
      this.dragPlayerId = null;
      this._remoteSessionOverrideDates.delete(this.currentDate);
      this.generateTeams(this.teamCount || 2, true, false);
      this._emitTeamsChanged();
      if (this.cloudSync && this.cloudSync.isAuthenticated()) {
        this.cloudSync.deleteSessionTeams(this.currentDate);
      }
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
      this.selectedPlayerId = null;
      this.dragPlayerId = null;
      this.comodinesIds = [];

      const presets = TEAM_PRESETS[k];
      const buckets = presets.map((pr) => ({
        id: pr.id,
        nombre: pr.nombre,
        color: pr.color,
        playerIds: [],
        lineCounts: { POR: 0, DEF: 0, MED: 0, ATA: 0, POL: 0 }
      }));

      const byLine = { POR: [], DEF: [], MED: [], ATA: [], POL: [] };
      for (const p of present) byLine[getLine(p)].push(p);

      for (const lk of LINE_KEYS) {
        const grouped = new Map();
        for (const p of byLine[lk]) {
          if (!grouped.has(p.pos)) grouped.set(p.pos, []);
          grouped.get(p.pos).push(p);
        }
        const ordered = [];
        for (const list of grouped.values()) ordered.push(...shuffleArray(list));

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
          if (p && getLine(p) !== 'POR') { movePos = i; break; }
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
        if (this.cloudSync && this.cloudSync.isAuthenticated()) {
          this.cloudSync.saveSessionTeams(this.currentDate, this.getSessionTeamsPayload());
        }
      }
      if (!silent) {
        this.onNotify(`Equipos repartidos en ${k} grupos (${present.length} presentes) y pizarra 2D actualizada.`);
      }
    }

    applySuggestedSplit(teamCount, comodinesCount = 0) {
      const k = teamCount === 3 ? 3 : 2;
      const present = this.getPresentPlayers();
      if (present.length < k) {
        this.onNotify(`Necesitas al menos ${k} jugadores presentes para aplicar el reparto sugerido.`, true);
        return;
      }

      const maxCom = Math.max(0, present.length - k);
      const wantCom = Math.min(maxCom, Math.max(0, Number(comodinesCount) || 0));

      // Elegir comodines de campo con afinidad táctica (MED para 1 interior; LAT/POL para 2 exteriores)
      const candidates = present.filter((p) => getLine(p) !== 'POR');
      const scoreCom = (p) => {
        if (wantCom === 1) return p.pos === 'MED' ? 4 : (p.pos === 'LAT' ? 3 : (p.pos === 'POL' ? 2 : 1));
        if (wantCom >= 2) return (p.pos === 'LAT' || p.pos === 'POL') ? 4 : (p.pos === 'MED' ? 3 : 1);
        return 1;
      };
      const sortedCand = shuffleArray(candidates).sort((a, b) => scoreCom(b) - scoreCom(a));
      const chosenComIds = new Set(sortedCand.slice(0, wantCom).map((p) => p.id));

      this.teamCount = k;
      this.selectedPlayerId = null;
      this.dragPlayerId = null;
      this.comodinesIds = this._sortTeamPlayers(Array.from(chosenComIds));

      const teamPlayers = present.filter((p) => !chosenComIds.has(p.id));
      const presets = TEAM_PRESETS[k];
      const buckets = presets.map((pr) => ({
        id: pr.id,
        nombre: pr.nombre,
        color: pr.color,
        playerIds: [],
        lineCounts: { POR: 0, DEF: 0, MED: 0, ATA: 0, POL: 0 }
      }));

      const byLine = { POR: [], DEF: [], MED: [], ATA: [], POL: [] };
      for (const p of teamPlayers) byLine[getLine(p)].push(p);

      for (const lk of LINE_KEYS) {
        const ordered = shuffleArray(byLine[lk]);
        for (const player of ordered) {
          let bestIdx = 0;
          let minLine = Infinity;
          let minTotal = Infinity;
          const indices = shuffleArray(buckets.map((_, i) => i));
          for (const idx of indices) {
            const b = buckets[idx];
            if (b.lineCounts[lk] < minLine || (b.lineCounts[lk] === minLine && b.playerIds.length < minTotal)) {
              minLine = b.lineCounts[lk];
              minTotal = b.playerIds.length;
              bestIdx = idx;
            }
          }
          buckets[bestIdx].playerIds.push(player.id);
          buckets[bestIdx].lineCounts[lk] += 1;
        }
      }

      this.teams = buckets.map((b) => ({
        id: b.id,
        nombre: b.nombre,
        color: b.color,
        playerIds: this._sortTeamPlayers(b.playerIds)
      }));

      this.hasLiveOverride = true;
      this._saveState();
      this.render();
      this._emitTeamsChanged();
      if (this.cloudSync && this.cloudSync.isAuthenticated()) {
        this.cloudSync.saveSessionTeams(this.currentDate, this.getSessionTeamsPayload());
      }
      const comTxt = this.comodinesIds.length > 0 ? ` + ${this.comodinesIds.length} comodín${this.comodinesIds.length === 1 ? '' : 'es'}` : '';
      this.onNotify(`Reparto sugerido aplicado: ${k} equipos${comTxt} (pizarra 2D actualizada).`);
    }

    movePlayerToZone(playerId, targetZoneId) {
      const player = this.byId.get(playerId);
      if (!player) return;
      const validZones = ['A', 'B', 'G', 'C', 'ABSENT'];
      if (!validZones.includes(targetZoneId)) return;

      const currentZone = this._getPlayerZone(playerId);
      if (currentZone === targetZoneId) {
        this.selectedPlayerId = null;
        this.renderTeams();
        return;
      }

      // Quitar de todas las zonas actuales
      for (const team of this.teams) {
        team.playerIds = team.playerIds.filter((id) => id !== playerId);
      }
      this.comodinesIds = this.comodinesIds.filter((id) => id !== playerId);

      if (targetZoneId === 'ABSENT') {
        this.absentIds.add(playerId);
        if (!this.absenceReasons.has(playerId)) {
          this.absenceReasons.set(playerId, DEFAULT_REASON);
        }
      } else {
        this.absentIds.delete(playerId);
        this.absenceReasons.delete(playerId);
        if (targetZoneId === 'C') {
          this.comodinesIds.push(playerId);
          this.comodinesIds = this._sortTeamPlayers(this.comodinesIds);
        } else {
          let dest = this.teams.find((t) => t.id === targetZoneId);
          if (!dest && targetZoneId === 'G') {
            this.teamCount = 3;
            dest = { id: 'G', nombre: 'Verde', color: 'G', playerIds: [] };
            this.teams.push(dest);
          } else if (!dest) {
            const preset = (TEAM_PRESETS[2].find((pr) => pr.id === targetZoneId)) || { id: targetZoneId, nombre: ZONE_LABELS[targetZoneId] || targetZoneId, color: targetZoneId };
            dest = { id: preset.id, nombre: preset.nombre, color: preset.color, playerIds: [] };
            this.teams.push(dest);
          }
          dest.playerIds.push(playerId);
          dest.playerIds = this._sortTeamPlayers(dest.playerIds);
        }
      }

      this.selectedPlayerId = null;
      this.dragPlayerId = null;
      this.hasLiveOverride = true;
      this._saveState();
      this.render();
      this._emitTeamsChanged();
      if (this.cloudSync && this.cloudSync.isAuthenticated()) {
        this.cloudSync.saveSessionTeams(this.currentDate, this.getSessionTeamsPayload());
      }

      if (targetZoneId === 'ABSENT') {
        this.onNotify(`${player.nombre} movido a Ausentes / Bajas (pizarra 2D actualizada).`);
      } else {
        this.onNotify(`${player.nombre} movido a ${ZONE_LABELS[targetZoneId] || targetZoneId} (pizarra 2D actualizada).`);
      }
    }

    handlePlayerChipTap(zoneId, playerId) {
      if (!this.selectedPlayerId) {
        this.selectedPlayerId = playerId;
        this.renderTeams();
        return;
      }
      if (this.selectedPlayerId === playerId) {
        this.selectedPlayerId = null;
        this.renderTeams();
        return;
      }
      const selZone = this._getPlayerZone(this.selectedPlayerId);
      if (selZone && selZone !== zoneId) {
        this.movePlayerToZone(this.selectedPlayerId, zoneId);
        return;
      }
      // Si pulsa otro jugador de la misma zona, cambiamos la selección a ese jugador
      this.selectedPlayerId = playerId;
      this.renderTeams();
    }

    async copyTeamsWhatsApp() {
      if (!this.teams || this.teams.length === 0) {
        this.onNotify('Genera primero el reparto en 2 o 3 equipos.', true);
        return;
      }

      const activeTotal = this.teams.reduce((acc, t) => acc + t.playerIds.length, 0) + this.comodinesIds.length;
      const lines = [
        '👕 *Aranda Riber Infantil C · Reparto de petos*',
        `Presentes: ${activeTotal} jugadores`,
        ''
      ];

      for (const team of this.teams) {
        const icon = team.color === 'A' ? '🔵' : team.color === 'B' ? '🔴' : team.color === 'G' ? '🟢' : '🟡';
        const names = team.playerIds
          .map((id) => this.byId.get(id))
          .filter(Boolean)
          .map((p) => (p.linea === 'POR' ? `${p.nombre} (POR)` : p.nombre));
        lines.push(`${icon} *${team.nombre}* (${names.length}):`);
        lines.push(names.length > 0 ? names.join(', ') : '—');
        lines.push('');
      }

      if (this.comodinesIds.length > 0) {
        const comNames = this.comodinesIds
          .map((id) => this.byId.get(id))
          .filter(Boolean)
          .map((p) => (p.linea === 'POR' ? `${p.nombre} (POR)` : p.nombre));
        lines.push(`🟡 *Comodines* (${comNames.length}):`);
        lines.push(comNames.join(', '));
        lines.push('');
      }

      const message = lines.join('\n').trim();
      let copied = false;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        try { await navigator.clipboard.writeText(message); copied = true; } catch { copied = false; }
      }
      if (!copied) copied = fallbackCopyText(message);

      window.__lastTeamsShareText = message;
      if (copied) this.onNotify('Reparto de petos copiado para WhatsApp.');
      else window.prompt('Copia este reparto para WhatsApp:', message);
    }

    // ------------------- Renderizado -------------------

    render() {
      this.renderDateStatus();
      this.renderAttendance();
      this.renderAbsenceReasons();
      this.renderTeams();
      this.renderHistory();
      this._emitAttendanceChanged();
    }

    renderDateStatus() {
      if (!this.$dateStatus) return;
      if (this.$dateInput && this.$dateInput.value !== this.currentDate) {
        this.$dateInput.value = this.currentDate;
      }
      const existing = this.history.sessions[this.currentDate];
      if (existing) {
        this.$dateStatus.className = 'badge badge-ok';
        this.$dateStatus.textContent = `Registro guardado (${formatDateShort(this.currentDate)})`;
      } else if (this.currentDayLabel) {
        this.$dateStatus.className = 'badge badge-club';
        this.$dateStatus.textContent = `Pre-cargado desde ${this.currentDayLabel}`;
      } else {
        this.$dateStatus.className = 'badge badge-neutral';
        this.$dateStatus.textContent = 'Sin registrar';
      }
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
        const reason = isAbsent ? normalizeReason(this.absenceReasons.get(p.id) || DEFAULT_REASON) : '';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `attendance-pill${isAbsent ? ' is-absent' : ''}${p.linea === 'POR' ? ' is-gk' : ''}`;
        btn.setAttribute('aria-pressed', String(!isAbsent));
        btn.title = isAbsent ? `${p.nombre} (${reason}) — pulsa para marcar presente` : `${p.nombre} (Presente) — pulsa para marcar baja`;
        btn.innerHTML = `
          <span class="att-pos">${escapeHtml(p.pos)}</span>
          <span class="att-name">${escapeHtml(p.nombre)}</span>
          ${isAbsent
            ? `<span class="att-reason-tag is-${reasonSlug(reason)}">${escapeHtml(reason)}</span>`
            : `<span class="att-line">${escapeHtml(p.linea)}</span>`}
        `;
        btn.addEventListener('click', () => this.toggleAbsent(p.id));
        this.$grid.appendChild(btn);
      }
    }

    renderAbsenceReasons() {
      if (!this.$reasonsBox || !this.$reasonsList) return;
      const absents = this.players.filter((p) => this.absentIds.has(p.id));
      if (absents.length === 0) {
        this.$reasonsBox.hidden = true;
        this.$reasonsList.innerHTML = '';
        return;
      }

      this.$reasonsBox.hidden = false;
      this.$reasonsList.innerHTML = '';
      for (const p of absents) {
        const cur = normalizeReason(this.absenceReasons.get(p.id) || DEFAULT_REASON);
        const row = document.createElement('div');
        row.className = 'reason-row';

        const nameWrap = document.createElement('div');
        nameWrap.className = 'reason-player-name';
        nameWrap.innerHTML = `<strong>${escapeHtml(p.nombre)}</strong> <span class="muted-text">${escapeHtml(p.pos)}</span>`;
        row.appendChild(nameWrap);

        const btnGroup = document.createElement('div');
        btnGroup.className = 'reason-btn-group';
        for (const r of REASONS) {
          const b = document.createElement('button');
          b.type = 'button';
          const active = cur === r;
          b.className = `reason-btn is-${reasonSlug(r)}${active ? ' is-active' : ''}`;
          b.textContent = r;
          b.setAttribute('aria-pressed', String(active));
          b.addEventListener('click', () => this.setAbsenceReason(p.id, r));
          btnGroup.appendChild(b);
        }
        row.appendChild(btnGroup);
        this.$reasonsList.appendChild(row);
      }
    }

    renderQuickMoveBar() {
      if (!this.$quickMoveBar) return;
      if (!this.selectedPlayerId) {
        this.$quickMoveBar.hidden = true;
        this.$quickMoveBar.innerHTML = '';
        return;
      }
      const p = this.byId.get(this.selectedPlayerId);
      if (!p) {
        this.selectedPlayerId = null;
        this.$quickMoveBar.hidden = true;
        this.$quickMoveBar.innerHTML = '';
        return;
      }
      const currentZone = this._getPlayerZone(p.id);
      const targets = [
        { id: 'A', label: 'Azul', cls: 'is-a' },
        { id: 'B', label: 'Rojo', cls: 'is-b' },
        { id: 'G', label: 'Verde', cls: 'is-g' },
        { id: 'C', label: 'Comodín', cls: 'is-c' },
        { id: 'ABSENT', label: 'Baja', cls: 'is-x' }
      ];

      this.$quickMoveBar.hidden = false;
      this.$quickMoveBar.innerHTML = '';

      const lbl = document.createElement('span');
      lbl.className = 'quick-move-label';
      lbl.textContent = `Mover a ${p.nombre} (${p.pos}):`;
      this.$quickMoveBar.appendChild(lbl);

      const group = document.createElement('div');
      group.className = 'quick-move-btns';
      for (const t of targets) {
        const isCurrent = currentZone === t.id;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `quick-move-btn ${t.cls}${isCurrent ? ' is-current' : ''}`;
        btn.textContent = t.label;
        btn.disabled = isCurrent;
        btn.addEventListener('click', () => this.movePlayerToZone(p.id, t.id));
        group.appendChild(btn);
      }

      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'quick-move-cancel';
      cancel.title = 'Cancelar selección';
      cancel.textContent = '✕';
      cancel.addEventListener('click', () => {
        this.selectedPlayerId = null;
        this.renderTeams();
      });
      group.appendChild(cancel);
      this.$quickMoveBar.appendChild(group);
    }

    _buildDropZone(zone) {
      const { id, nombre, color, players, isAbsentZone } = zone;
      const col = document.createElement('div');
      const selectedZone = this.selectedPlayerId ? this._getPlayerZone(this.selectedPlayerId) : null;
      const isTarget = Boolean(this.selectedPlayerId && selectedZone !== id);
      col.className = `task-team-box team-color-${color} drop-zone${isTarget ? ' is-drop-target' : ''}`;
      col.dataset.zoneId = id;

      const porCount = this._countGoalkeepers(players);
      const headerLabel = `${nombre} (${players.length} · ${porCount} POR)`;

      const lc = { POR: 0, DEF: 0, MED: 0, ATA: 0, POL: 0 };
      for (const p of players) lc[getLine(p)] += 1;

      const head = document.createElement('div');
      head.className = 'team-box-head';
      head.innerHTML = `
        <strong><i class="dot dot-${color.toLowerCase()}"></i>${escapeHtml(headerLabel)}</strong>
        <span class="zone-head-right">
          ${isTarget ? '<span class="drop-target-pill">⬇ Mover aquí</span>' : ''}
        </span>
      `;
      col.appendChild(head);

      const stats = document.createElement('div');
      stats.className = 'team-line-stats';
      stats.textContent = isAbsentZone
        ? 'Arrastra o pulsa aquí para marcar baja (motivo arriba)'
        : `POR ${lc.POR} · DEF ${lc.DEF} · MED ${lc.MED} · ATA ${lc.ATA} · POL ${lc.POL}`;
      col.appendChild(stats);

      const list = document.createElement('div');
      list.className = 'team-swap-list';

      if (players.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'zone-empty-drop';
        empty.textContent = isTarget ? 'Pulsa o suelta aquí para mover' : 'Sin jugadores asignados';
        list.appendChild(empty);
      } else {
        for (const p of players) {
          const isSel = Boolean(this.selectedPlayerId === p.id);
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.draggable = true;
          chip.dataset.playerId = p.id;
          chip.className = `team-swap-btn${isSel ? ' is-selected' : ''}${isAbsentZone ? ' is-absent-chip' : ''}`;
          const rightTag = isAbsentZone
            ? `<span class="att-reason-tag is-${reasonSlug(this.absenceReasons.get(p.id) || DEFAULT_REASON)}">${escapeHtml(normalizeReason(this.absenceReasons.get(p.id) || DEFAULT_REASON))}</span>`
            : `<span class="swap-pos">${escapeHtml(p.linea)}</span>`;
          chip.innerHTML = `
            <span class="drag-grip" aria-hidden="true">⋮⋮</span>
            <span class="swap-pos-badge">${escapeHtml(p.pos)}</span>
            <span class="swap-name">${escapeHtml(p.nombre)}</span>
            ${rightTag}
          `;
          chip.addEventListener('click', (ev) => {
            ev.stopPropagation();
            this.handlePlayerChipTap(id, p.id);
          });
          chip.addEventListener('dragstart', (ev) => {
            this.dragPlayerId = p.id;
            chip.classList.add('is-dragging');
            if (ev.dataTransfer) {
              ev.dataTransfer.effectAllowed = 'move';
              ev.dataTransfer.setData('text/plain', p.id);
            }
          });
          chip.addEventListener('dragend', () => {
            this.dragPlayerId = null;
            chip.classList.remove('is-dragging');
            this.$teamsBoard.querySelectorAll('.drop-zone.is-drop-hover').forEach((el) => el.classList.remove('is-drop-hover'));
          });
          list.appendChild(chip);
        }
      }

      col.appendChild(list);

      // Click directo en la caja destino (móvil / 2 toques)
      col.addEventListener('click', () => {
        if (isTarget && this.selectedPlayerId) {
          this.movePlayerToZone(this.selectedPlayerId, id);
        }
      });

      // Drag & Drop en la columna completa
      col.addEventListener('dragover', (ev) => {
        ev.preventDefault();
        if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
        col.classList.add('is-drop-hover');
      });
      col.addEventListener('dragleave', (ev) => {
        if (!col.contains(ev.relatedTarget)) {
          col.classList.remove('is-drop-hover');
        }
      });
      col.addEventListener('drop', (ev) => {
        ev.preventDefault();
        col.classList.remove('is-drop-hover');
        const pid = this.dragPlayerId || (ev.dataTransfer ? ev.dataTransfer.getData('text/plain') : '');
        if (pid && this.byId.has(pid)) {
          this.movePlayerToZone(pid, id);
        }
        this.dragPlayerId = null;
      });

      return col;
    }

    renderTeams() {
      if (!this.$teamsBoard) return;
      if (this.$btnResetTeams) this.$btnResetTeams.hidden = !this.hasLiveOverride;

      if (this.$swapHint) {
        if (this.selectedPlayerId) {
          const p = this.byId.get(this.selectedPlayerId);
          this.$swapHint.textContent = `Seleccionado: ${p ? p.nombre : ''} — toca cualquier zona resaltada o usa la barra rápida (toca de nuevo para cancelar).`;
          this.$swapHint.classList.add('is-active');
        } else if (this.hasLiveOverride) {
          this.$swapHint.textContent = 'Sincronizado en vivo con la pizarra 2D. Arrastra o toca un jugador para moverlo libremente.';
          this.$swapHint.classList.remove('is-active');
        } else {
          this.$swapHint.textContent = 'Arrastra un jugador a cualquier zona o tócalo para moverlo (sin límite por equipo).';
          this.$swapHint.classList.remove('is-active');
        }
      }

      this.renderQuickMoveBar();

      if (this.teams.length === 0) {
        this.$teamsBoard.innerHTML = '<div class="empty-state">Pulsa «Equilibrar 2 equipos» o «Equilibrar 3 equipos» para repartir a los presentes.</div>';
        return;
      }

      this.$teamsBoard.innerHTML = '';

      // Fila superior: equipos activos (2 o 3)
      const mainGrid = document.createElement('div');
      mainGrid.className = `teams-columns cols-${this.teams.length}`;
      for (const team of this.teams) {
        const players = team.playerIds.map((id) => this.byId.get(id)).filter(Boolean);
        mainGrid.appendChild(this._buildDropZone({
          id: team.id,
          nombre: team.nombre,
          color: team.color,
          players,
          isAbsentZone: false
        }));
      }
      this.$teamsBoard.appendChild(mainGrid);

      // Fila inferior: Comodines + Ausentes / Bajas
      const extraGrid = document.createElement('div');
      extraGrid.className = 'teams-extra-zones';

      const comPlayers = this.comodinesIds.map((id) => this.byId.get(id)).filter(Boolean);
      extraGrid.appendChild(this._buildDropZone({
        id: 'C',
        nombre: 'Comodines',
        color: 'C',
        players: comPlayers,
        isAbsentZone: false
      }));

      const absentPlayers = this.players.filter((p) => this.absentIds.has(p.id));
      extraGrid.appendChild(this._buildDropZone({
        id: 'ABSENT',
        nombre: 'Ausentes / Bajas',
        color: 'X',
        players: absentPlayers,
        isAbsentZone: true
      }));

      this.$teamsBoard.appendChild(extraGrid);
    }

    renderHistory() {
      if (!this.$faultsList || !this.$historyTotal) return;
      const { sessionKeys, totalSessions, rows } = this._computeStats();
      this.$historyTotal.textContent = `Sesiones registradas: ${totalSessions}`;

      const labels = { nombre: 'Nombre', pct: '% Asistencia', faltas: 'Nº Faltas' };
      this.$sortBtns.forEach((btn) => {
        const f = btn.dataset.sort;
        const active = this.sortBy === f;
        btn.classList.toggle('is-active', active);
        btn.textContent = `${labels[f]}${active ? (this.sortDir === 'asc' ? ' ↑' : ' ↓') : ''}`;
      });

      this.$faultsList.innerHTML = '';
      for (const r of rows) {
        const p = r.player;
        const isOpen = this.expandedHistoryIds.has(p.id);
        const item = document.createElement('div');
        item.className = `fault-row${isOpen ? ' is-open' : ''}`;

        const head = document.createElement('button');
        head.type = 'button';
        head.className = 'fault-row-head';
        head.setAttribute('aria-expanded', String(isOpen));

        const badgesHtml = [
          r.counts.Justificada > 0 ? `<span class="reason-badge is-justificada">Just. ${r.counts.Justificada}</span>` : '',
          r.counts['Lesión'] > 0 ? `<span class="reason-badge is-lesion">Lesión ${r.counts['Lesión']}</span>` : '',
          r.counts['Sin avisar'] > 0 ? `<span class="reason-badge is-sin-avisar">Sin avisar ${r.counts['Sin avisar']}</span>` : ''
        ].filter(Boolean).join('');

        const pctClass = totalSessions === 0 ? '' : (r.pct >= 80 ? 'is-good' : r.pct >= 60 ? 'is-mid' : 'is-low');
        head.innerHTML = `
          <div class="fault-player-info">
            <span class="swap-pos-badge">${escapeHtml(p.pos)}</span>
            <strong>${escapeHtml(p.nombre)}</strong>
          </div>
          <div class="fault-stats">
            <span class="fault-ratio">${r.attended}/${totalSessions}</span>
            <span class="badge ${r.totalAbsences > 0 ? 'badge-load' : 'badge-neutral'}">${r.totalAbsences} falta${r.totalAbsences === 1 ? '' : 's'}</span>
            <span class="fault-pct ${pctClass}">${totalSessions === 0 ? '—' : `${r.pct}%`}</span>
            <span class="block-chevron" aria-hidden="true">▾</span>
          </div>
          ${badgesHtml ? `<div class="fault-badges-row">${badgesHtml}</div>` : ''}
        `;

        head.addEventListener('click', () => {
          if (this.expandedHistoryIds.has(p.id)) this.expandedHistoryIds.delete(p.id);
          else this.expandedHistoryIds.add(p.id);
          this.renderHistory();
        });
        item.appendChild(head);

        if (isOpen) {
          const detail = document.createElement('div');
          detail.className = 'fault-detail';
          if (r.details.length === 0) {
            detail.innerHTML = `<p class="muted-text">${totalSessions === 0 ? 'Todavía no hay sesiones guardadas.' : 'Sin faltas registradas.'}</p>`;
          } else {
            for (const d of r.details) {
              const dRow = document.createElement('div');
              dRow.className = 'fault-detail-item';
              const dateTxt = d.dia ? `${d.dia} · ${formatDateShort(d.fecha)}` : formatDateShort(d.fecha);
              const top = document.createElement('div');
              top.className = 'fault-detail-date';
              top.innerHTML = `<strong>${escapeHtml(dateTxt)}</strong>`;
              const delBtn = document.createElement('button');
              delBtn.type = 'button';
              delBtn.className = 'btn btn-danger btn-xs';
              delBtn.textContent = 'Quitar falta';
              delBtn.addEventListener('click', () => this.removeHistoryAbsence(d.fecha, p.id));
              top.appendChild(delBtn);
              dRow.appendChild(top);

              const rGroup = document.createElement('div');
              rGroup.className = 'reason-btn-group';
              for (const rs of REASONS) {
                const rb = document.createElement('button');
                rb.type = 'button';
                const active = d.reason === rs;
                rb.className = `reason-btn is-${reasonSlug(rs)}${active ? ' is-active' : ''}`;
                rb.textContent = rs;
                rb.addEventListener('click', () => this.updateHistoryAbsenceReason(d.fecha, p.id, rs));
                rGroup.appendChild(rb);
              }
              dRow.appendChild(rGroup);
              detail.appendChild(dRow);
            }
          }
          item.appendChild(detail);
        }

        this.$faultsList.appendChild(item);
      }

      // Sesiones guardadas para borrar una fecha completa en caso de error
      if (this.$savedSessionsList) {
        this.$savedSessionsList.innerHTML = '';
        if (sessionKeys.length === 0) {
          this.$savedSessionsList.innerHTML = '<p class="muted-text">No hay sesiones registradas todavía.</p>';
        } else {
          for (const fecha of sessionKeys) {
            const sess = this.history.sessions[fecha];
            const nAbs = Object.keys(sess.absences || {}).length;
            const nPres = this.players.length - nAbs;
            const sRow = document.createElement('div');
            sRow.className = 'saved-session-row';
            sRow.innerHTML = `<span><strong>${escapeHtml(formatDateShort(fecha))}</strong>${sess.dia ? ` (${escapeHtml(sess.dia)})` : ''} · ${nPres} presentes, ${nAbs} falta${nAbs === 1 ? '' : 's'}</span>`;
            const bDel = document.createElement('button');
            bDel.type = 'button';
            bDel.className = 'btn btn-danger btn-xs';
            bDel.textContent = 'Borrar sesión';
            bDel.addEventListener('click', () => this.deleteHistorySession(fecha));
            sRow.appendChild(bDel);
            this.$savedSessionsList.appendChild(sRow);
          }
        }
      }
    }
  }

  window.AttendanceManager = AttendanceManager;
})();
