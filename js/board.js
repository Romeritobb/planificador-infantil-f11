/* ==========================================================================
   TacticalBoard · Motor Canvas 2D High-DPI con interpolación y dibujo libre
   Coordenadas normalizadas: X (0..100 largo), Y (0..100 ancho)
   Colores fijos Aranda Riber Infantil C:
     A (Aranda Riber): #2563EB (Azul)
     B (Rival):        #DC2626 (Rojo)
     P (Porteros):     #16A34A (Verde)
     C (Comodines):    #FACC15 (Amarillo)
   ========================================================================== */

(function () {
  'use strict';

  const DEFAULT_COLORS = {
    A: '#2563EB',
    B: '#DC2626',
    G: '#10B981',
    P: '#16A34A',
    C: '#FACC15'
  };

  const EDIT_COLORS = [
    { id: 'azul', label: 'Azul', hex: '#2563EB' },
    { id: 'rojo', label: 'Rojo', hex: '#DC2626' },
    { id: 'verde', label: 'Verde', hex: '#16A34A' },
    { id: 'amarillo', label: 'Amarillo', hex: '#FACC15' },
    { id: 'gris', label: 'Gris', hex: '#64748B' },
    { id: 'morado', label: 'Morado', hex: '#9333EA' }
  ];

  const BALL_EDIT_ID = '__BALL__';

  function readXY(pt) {
    if (!pt) return null;
    if (Array.isArray(pt) && pt.length >= 2) {
      const x = Number(pt[0]);
      const y = Number(pt[1]);
      if (Number.isFinite(x) && Number.isFinite(y)) return { x, y };
      return null;
    }
    if (typeof pt === 'object' && pt !== null) {
      const x = Number(pt.x);
      const y = Number(pt.y);
      if (Number.isFinite(x) && Number.isFinite(y)) return { x, y };
    }
    return null;
  }

  function cloneStep(step) {
    const s = step && typeof step === 'object' ? step : {};
    const posiciones = {};
    if (s.posiciones && typeof s.posiciones === 'object') {
      for (const [id, pt] of Object.entries(s.posiciones)) {
        const xy = readXY(pt);
        if (xy) posiciones[id] = { x: xy.x, y: xy.y };
      }
    }
    const flechas = Array.isArray(s.flechas)
      ? s.flechas
        .map((f) => {
          if (!f || typeof f !== 'object') return null;
          const desde = readXY(f.desde);
          const hasta = readXY(f.hasta);
          if (!desde || !hasta) return null;
          const out = { tipo: String(f.tipo || 'carrera'), desde, hasta };
          if (typeof f.color === 'string' && f.color) out.color = f.color;
          return out;
        })
        .filter(Boolean)
      : [];
    const balon = readXY(s.balon);
    return {
      titulo: String(s.titulo || ''),
      texto: String(s.texto || ''),
      duracionMs: Math.max(700, Number(s.duracionMs) || 2200),
      posiciones,
      balon: balon ? { x: balon.x, y: balon.y } : null,
      flechas
    };
  }

  function normalizeCustomData(raw, basePasos) {
    const out = { colors: {}, steps: null };
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;

    // Formato v15: { colors: { [id]: hex }, steps?: [...] }
    if ('colors' in raw || 'steps' in raw) {
      if (raw.colors && typeof raw.colors === 'object' && !Array.isArray(raw.colors)) {
        for (const [id, hex] of Object.entries(raw.colors)) {
          if (typeof hex === 'string' && hex) out.colors[id] = hex;
        }
      }
      if (Array.isArray(raw.steps) && raw.steps.length > 0) {
        out.steps = raw.steps.map(cloneStep);
      }
      return out;
    }

    // Compatibilidad retroactiva con formato v14 plano: { [slotId]: { x?, y?, color? } }
    let hasFrame0Pos = false;
    const frame0Patches = {};
    for (const [id, val] of Object.entries(raw)) {
      if (!val || typeof val !== 'object') continue;
      if (typeof val.color === 'string' && val.color) {
        out.colors[id] = val.color;
      }
      const xy = readXY(val);
      if (xy) {
        frame0Patches[id] = xy;
        hasFrame0Pos = true;
      }
    }
    if (hasFrame0Pos && Array.isArray(basePasos) && basePasos.length > 0) {
      out.steps = basePasos.map(cloneStep);
      for (const [id, xy] of Object.entries(frame0Patches)) {
        out.steps[0].posiciones[id] = { x: xy.x, y: xy.y };
      }
    }
    return out;
  }

  function serializeCustomData(customData) {
    if (!customData || typeof customData !== 'object') return {};
    const colors = {};
    if (customData.colors && typeof customData.colors === 'object') {
      for (const [id, hex] of Object.entries(customData.colors)) {
        if (typeof hex === 'string' && hex) colors[id] = hex;
      }
    }
    const hasColors = Object.keys(colors).length > 0;
    const hasSteps = Array.isArray(customData.steps) && customData.steps.length > 0;
    if (!hasColors && !hasSteps) return {};
    const out = { colors };
    if (hasSteps) {
      out.steps = customData.steps.map(cloneStep);
    }
    return out;
  }

  const TERRAIN_LABELS = {
    campo_f7_transversal: 'F7 sobre medio F11',
    medio_campo_f11: 'Medio campo F11',
    campo_completo: 'Campo completo F11',
    area: 'Área y frontal',
    rectangulo: 'Espacio reducido'
  };

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function clamp01(v) {
    return Math.max(0, Math.min(1, v));
  }

  function normalizeName(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  }

  function isLightHex(hex) {
    if (!hex || typeof hex !== 'string' || !hex.startsWith('#')) return false;
    const raw = hex.slice(1);
    const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
    if (full.length !== 6) return false;
    const r = parseInt(full.slice(0, 2), 16);
    const g = parseInt(full.slice(2, 4), 16);
    const b = parseInt(full.slice(4, 6), 16);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return lum > 0.62;
  }

  class TacticalBoard {
    constructor(data, hostEl, options = {}) {
      this.data = data || {};
      this.hostEl = hostEl;
      this.onFullscreen = options.onFullscreen || null;
      this.isFullscreen = Boolean(options.isFullscreen);
      this.readOnly = Boolean(options.readOnly);
      this.showNames = options.showNames !== undefined ? Boolean(options.showNames) : true;
      this.highlightPlayer = options.highlightPlayer ? normalizeName(options.highlightPlayer) : '';
      this.notice = String(options.notice || '');

      this.colors = Object.assign({}, DEFAULT_COLORS, this.data.colores || {});
      this.jugadores = Array.isArray(this.data.jugadores) ? this.data.jugadores : [];
      const rawPasos = Array.isArray(this.data.pasos) && this.data.pasos.length > 0
        ? this.data.pasos
        : [{ titulo: 'Inicio', texto: 'Sin pasos definidos.', duracionMs: 2000, posiciones: {}, balon: null, flechas: [] }];
      this.basePasos = rawPasos.map(cloneStep);
      this.customData = normalizeCustomData(options.customOverrides, this.basePasos);
      this.pasos = this.customData.steps || this.basePasos;
      this.zonas = Array.isArray(this.data.zonas) ? this.data.zonas : [];
      this.material = Array.isArray(this.data.material) ? this.data.material : [];
      this.terreno = this.data.terreno || 'medio_campo_f11';

      // Estado de animación
      this.stepIndex = 0;
      this.interp = 0; // 0..1 entre stepIndex y stepIndex+1
      this.isPlaying = false;
      this.speed = 1;
      this.rafId = null;
      this.lastFrameMs = null;

      // Estado de dibujo libre (compartible con el modal de pantalla completa)
      this.strokes = Array.isArray(options.strokes) ? options.strokes : [];
      this.drawMode = false;
      this.drawColor = '#FFFFFF';
      this.activeStroke = null;

      // Estado de edición paso a paso (keyframes, balón y color local del bloque)
      this.onCustomChange = options.onCustomChange || null;
      this.onCustomReset = options.onCustomReset || null;
      this.editMode = false;
      this.selectedEditId = null;
      this.draggingEditId = null;
      this._dragMoved = false;
      this._dragOffset = [0, 0];

      // Métricas canvas
      this.width = 0;
      this.height = 0;
      this.dpr = 1;
      this.field = { x: 0, y: 0, w: 0, h: 0 };

      this._mount();
      this._bindEvents();
      this._setupResize();

      if (typeof options.initialStep === 'number') {
        this.setStep(options.initialStep, false);
      } else {
        this._syncUI();
      }
      if (typeof options.initialSpeed === 'number') {
        this.setSpeed(options.initialSpeed);
      }
      if (options.autoPlay) {
        this.play();
      }
    }

    static terrainLabel(key) {
      return TERRAIN_LABELS[key] || 'Pizarra 2D';
    }

    _mount() {
      const tpl = document.getElementById('tpl-board');
      const node = tpl.content.firstElementChild.cloneNode(true);
      this.hostEl.innerHTML = '';
      this.hostEl.appendChild(node);
      this.$root = node;

      this.$canvas = node.querySelector('.board-canvas');
      this.ctx = this.$canvas.getContext('2d');
      this.$stepPill = node.querySelector('[data-role="step-pill"]');
      this.$stepTitle = node.querySelector('[data-role="step-title"]');
      this.$stepText = node.querySelector('[data-role="step-text"]');
      this.$playBtn = node.querySelector('[data-action="play"]');
      this.$prevBtn = node.querySelector('[data-action="prev"]');
      this.$nextBtn = node.querySelector('[data-action="next"]');
      this.$resetBtn = node.querySelector('[data-action="reset"]');
      this.$namesToggle = node.querySelector('[data-action="toggle-names"]');
      this.$fsBtn = node.querySelector('[data-action="fullscreen"]');
      this.$range = node.querySelector('.step-range');
      this.$dots = node.querySelector('[data-role="step-dots"]');
      this.$speedBtns = Array.from(node.querySelectorAll('[data-speed]'));

      this.$drawToggle = node.querySelector('[data-action="draw-toggle"]');
      this.$drawTools = node.querySelector('[data-role="draw-tools"]');
      this.$swatches = Array.from(node.querySelectorAll('.swatch'));
      this.$undoBtn = node.querySelector('[data-action="undo"]');
      this.$clearBtn = node.querySelector('[data-action="clear"]');
      this.$speedGroup = node.querySelector('.speed-group');
      this.$scrubber = node.querySelector('.board-scrubber');
      this.$drawBar = node.querySelector('.board-draw-bar');

      this.hasPlayerNames = this.jugadores.some((j) => Boolean(j && j.nombre));
      if (this.$namesToggle) {
        if (!this.hasPlayerNames) {
          this.$namesToggle.hidden = true;
        } else {
          this.$namesToggle.classList.toggle('is-active', this.showNames);
          this.$namesToggle.setAttribute('aria-pressed', String(this.showNames));
        }
      }

      if (this.readOnly) {
        this.$root.classList.add('is-readonly');
        if (this.$prevBtn) this.$prevBtn.hidden = true;
        if (this.$nextBtn) this.$nextBtn.hidden = true;
        if (this.$fsBtn) this.$fsBtn.hidden = true;
        if (this.$speedGroup) this.$speedGroup.hidden = true;
        if (this.$scrubber) this.$scrubber.hidden = true;
        if (this.$drawBar) this.$drawBar.hidden = true;
        if (this.$resetBtn) this.$resetBtn.textContent = '↺ Reiniciar';
      } else {
        if (this.isFullscreen && this.$fsBtn) {
          this.$fsBtn.hidden = true;
        }
        this._mountEditUI(node);
      }

      this._rebuildStepControls();
    }

    _hasCustomData() {
      return (
        Object.keys(this.customData.colors || {}).length > 0 ||
        (Array.isArray(this.customData.steps) && this.customData.steps.length > 0)
      );
    }

    _ensureEditableSteps() {
      if (!Array.isArray(this.customData.steps) || this.customData.steps.length === 0) {
        this.customData.steps = this.basePasos.map(cloneStep);
      }
      this.pasos = this.customData.steps;
    }

    _rebuildStepControls() {
      const total = this.pasos.length;
      if (this.stepIndex >= total) this.stepIndex = Math.max(0, total - 1);
      if (this.stepIndex < 0) this.stepIndex = 0;

      const maxIdx = Math.max(0, total - 1);
      if (this.$range) {
        this.$range.max = String(maxIdx);
      }
      if (this.$dots) {
        this.$dots.innerHTML = '';
        this.$dotBtns = this.pasos.map((_, idx) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'step-dot-btn';
          btn.textContent = String(idx + 1);
          btn.title = this.pasos[idx].titulo || `Paso ${idx + 1}`;
          btn.addEventListener('click', () => this.setStep(idx, true));
          this.$dots.appendChild(btn);
          return btn;
        });
      }

      if (this.$editStepsList) {
        this.$editStepsList.innerHTML = '';
        this.$editStepBtns = this.pasos.map((s, idx) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'edit-step-btn' + (idx === this.stepIndex ? ' is-active' : '');
          btn.textContent = `Paso ${idx + 1}`;
          btn.title = s.titulo || `Paso ${idx + 1}`;
          btn.addEventListener('click', () => this.setStep(idx, true));
          this.$editStepsList.appendChild(btn);
          return btn;
        });
      }

      if (this.$editStepDelBtn) {
        this.$editStepDelBtn.disabled = total <= 2;
      }

      this._syncUI();
    }

    _bindEvents() {
      this.$playBtn.addEventListener('click', () => {
        if (this.isPlaying) this.pause();
        else this.play();
      });

      this.$prevBtn.addEventListener('click', () => {
        this.setStep(Math.max(0, this.stepIndex - 1), true);
      });

      this.$nextBtn.addEventListener('click', () => {
        this.setStep(Math.min(this.pasos.length - 1, this.stepIndex + 1), true);
      });

      this.$resetBtn.addEventListener('click', () => this.reset());

      if (this.$namesToggle) {
        this.$namesToggle.addEventListener('click', () => {
          this.setShowNames(!this.showNames);
        });
      }

      if (this.readOnly) {
        return;
      }

      if (this.$editToggle) {
        this.$editToggle.addEventListener('click', () => {
          this.setEditMode(!this.editMode);
        });
      }
      if (this.$editDoneBtn) {
        this.$editDoneBtn.addEventListener('click', () => {
          this.setEditMode(false);
        });
      }
      if (this.$editResetBtn) {
        this.$editResetBtn.addEventListener('click', () => {
          this.customData = { colors: {}, steps: null };
          this.pasos = this.basePasos;
          this.selectedEditId = null;
          this.draggingEditId = null;
          this.interp = 0;
          this._rebuildStepControls();
          this._syncEditBar();
          this.render();
          if (typeof this.onCustomReset === 'function') {
            this.onCustomReset();
          }
        });
      }
      if (this.$editStepAddBtn) {
        this.$editStepAddBtn.addEventListener('click', () => this._addStep());
      }
      if (this.$editStepDelBtn) {
        this.$editStepDelBtn.addEventListener('click', () => this._removeCurrentStep());
      }
      if (this.$editColorBtns) {
        this.$editColorBtns.forEach((btn) => {
          btn.addEventListener('click', () => {
            if (!this.selectedEditId || this.selectedEditId === BALL_EDIT_ID) return;
            const hex = btn.dataset.hex;
            this.customData.colors[this.selectedEditId] = hex;
            this._syncEditBar();
            this.render();
            if (typeof this.onCustomChange === 'function') {
              this.onCustomChange(serializeCustomData(this.customData));
            }
          });
        });
      }

      if (this.$fsBtn && this.onFullscreen) {
        this.$fsBtn.addEventListener('click', () => {
          this.onFullscreen(this);
        });
      }

      this.$speedBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
          this.setSpeed(Number(btn.dataset.speed));
        });
      });

      this.$range.addEventListener('input', () => {
        this.setStep(Number(this.$range.value), true);
      });

      // Dibujo libre
      this.$drawToggle.addEventListener('click', () => {
        const nextDraw = !this.drawMode;
        if (nextDraw && this.editMode) {
          this.setEditMode(false);
        }
        this.drawMode = nextDraw;
        this.$drawToggle.classList.toggle('is-active', this.drawMode);
        this.$drawToggle.setAttribute('aria-pressed', String(this.drawMode));
        this.$drawTools.hidden = !this.drawMode;
        this.$canvas.classList.toggle('is-drawing', this.drawMode);
      });

      this.$swatches.forEach((sw) => {
        sw.addEventListener('click', () => {
          this.drawColor = sw.dataset.color;
          this.$swatches.forEach((el) => el.classList.toggle('is-active', el === sw));
        });
      });

      this.$undoBtn.addEventListener('click', () => {
        if (this.strokes.length > 0) {
          this.strokes.pop();
          this.render();
        }
      });

      this.$clearBtn.addEventListener('click', () => {
        if (this.strokes.length > 0) {
          this.strokes.length = 0;
          this.render();
        }
      });

      // Pointer events compartidos: modo edición paso a paso (jugadores + balón) o dibujo libre
      this.$canvas.addEventListener('pointerdown', (e) => {
        if (this.editMode) {
          e.preventDefault();
          const hit = this._hitTestEditable(e.clientX, e.clientY);
          if (!hit) {
            this.selectedEditId = null;
            this.draggingEditId = null;
            this._syncEditBar();
            this.render();
            return;
          }
          this.selectedEditId = hit.id;
          this.draggingEditId = hit.id;
          this._dragMoved = false;
          this._dragOffset = [hit.px - hit.cx, hit.py - hit.cy];
          if (this.$canvas.setPointerCapture) {
            try { this.$canvas.setPointerCapture(e.pointerId); } catch {}
          }
          this._syncEditBar();
          this.render();
          return;
        }
        if (!this.drawMode) return;
        e.preventDefault();
        if (this.$canvas.setPointerCapture) {
          try { this.$canvas.setPointerCapture(e.pointerId); } catch {}
        }
        const pt = this._clientToNorm(e.clientX, e.clientY);
        this.activeStroke = { color: this.drawColor, points: [pt] };
        this.strokes.push(this.activeStroke);
        this.render();
      });

      this.$canvas.addEventListener('pointermove', (e) => {
        if (this.editMode && this.draggingEditId) {
          e.preventDefault();
          const rect = this.$canvas.getBoundingClientRect();
          const px = (e.clientX - rect.left) - this._dragOffset[0];
          const py = (e.clientY - rect.top) - this._dragOffset[1];
          const rawX = ((px - this.field.x) / this.field.w) * 100;
          const rawY = ((py - this.field.y) / this.field.h) * 100;
          const nx = Math.round(Math.max(2, Math.min(98, rawX)) * 10) / 10;
          const ny = Math.round(Math.max(3, Math.min(97, rawY)) * 10) / 10;
          this._ensureEditableSteps();
          const stepObj = this.customData.steps[this.stepIndex];
          if (stepObj) {
            if (this.draggingEditId === BALL_EDIT_ID) {
              stepObj.balon = { x: nx, y: ny };
            } else {
              if (!stepObj.posiciones) stepObj.posiciones = {};
              stepObj.posiciones[this.draggingEditId] = { x: nx, y: ny };
            }
          }
          this._dragMoved = true;
          this.render();
          return;
        }
        if (!this.drawMode || !this.activeStroke) return;
        e.preventDefault();
        const pt = this._clientToNorm(e.clientX, e.clientY);
        const last = this.activeStroke.points[this.activeStroke.points.length - 1];
        if (!last || Math.hypot(pt[0] - last[0], pt[1] - last[1]) > 0.6) {
          this.activeStroke.points.push(pt);
          this.render();
        }
      });

      const endPointer = (e) => {
        if (this.draggingEditId) {
          const moved = this._dragMoved;
          if (this.$canvas.releasePointerCapture && e && typeof e.pointerId === 'number') {
            try { this.$canvas.releasePointerCapture(e.pointerId); } catch {}
          }
          this.draggingEditId = null;
          this._dragMoved = false;
          this._syncEditBar();
          this.render();
          if (moved && typeof this.onCustomChange === 'function') {
            this.onCustomChange(serializeCustomData(this.customData));
          }
        }
        this.activeStroke = null;
      };
      this.$canvas.addEventListener('pointerup', endPointer);
      this.$canvas.addEventListener('pointercancel', endPointer);
    }

    _addStep() {
      this._ensureEditableSteps();
      const last = this.customData.steps[this.customData.steps.length - 1];
      const nextNum = this.customData.steps.length + 1;
      const newStep = cloneStep({
        titulo: `Paso ${nextNum}`,
        texto: `Movimiento personalizado en el paso ${nextNum}.`,
        duracionMs: (last && last.duracionMs) || 2200,
        posiciones: (last && last.posiciones) || {},
        balon: last && last.balon ? { x: last.balon.x, y: last.balon.y } : null,
        flechas: []
      });
      this.customData.steps.push(newStep);
      this.stepIndex = this.customData.steps.length - 1;
      this.interp = 0;
      this._rebuildStepControls();
      this._syncEditBar();
      this.render();
      if (typeof this.onCustomChange === 'function') {
        this.onCustomChange(serializeCustomData(this.customData));
      }
    }

    _removeCurrentStep() {
      if (this.pasos.length <= 2) return;
      this._ensureEditableSteps();
      this.customData.steps.splice(this.stepIndex, 1);
      if (this.stepIndex >= this.customData.steps.length) {
        this.stepIndex = this.customData.steps.length - 1;
      }
      this.interp = 0;
      this._rebuildStepControls();
      this._syncEditBar();
      this.render();
      if (typeof this.onCustomChange === 'function') {
        this.onCustomChange(serializeCustomData(this.customData));
      }
    }

    _mountEditUI(node) {
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-secondary btn-ctrl edit-toggle';
      editBtn.dataset.action = 'edit-toggle';
      editBtn.setAttribute('aria-pressed', 'false');
      editBtn.title = 'Editar pasos, balón, posiciones y colores en este bloque';
      editBtn.textContent = '✏️ Editar';
      if (this.$resetBtn && this.$resetBtn.parentElement) {
        this.$resetBtn.insertAdjacentElement('afterend', editBtn);
      }
      this.$editToggle = editBtn;

      const bar = document.createElement('div');
      bar.className = 'board-edit-bar';
      bar.hidden = true;

      // Fila 1: selector de pasos + botones + Paso / - Paso
      const stepsRow = document.createElement('div');
      stepsRow.className = 'board-edit-steps-row';

      const stepsList = document.createElement('div');
      stepsList.className = 'board-edit-steps';
      stepsList.setAttribute('role', 'group');
      stepsList.setAttribute('aria-label', 'Pasos de la animación');
      stepsRow.appendChild(stepsList);
      this.$editStepsList = stepsList;

      const stepOps = document.createElement('div');
      stepOps.className = 'board-edit-step-ops';

      const addStepBtn = document.createElement('button');
      addStepBtn.type = 'button';
      addStepBtn.className = 'btn btn-xs edit-step-add';
      addStepBtn.textContent = '+ Paso';
      addStepBtn.title = 'Añadir un nuevo paso copiando las posiciones del último';
      stepOps.appendChild(addStepBtn);
      this.$editStepAddBtn = addStepBtn;

      const delStepBtn = document.createElement('button');
      delStepBtn.type = 'button';
      delStepBtn.className = 'btn btn-xs edit-step-del';
      delStepBtn.textContent = '- Paso';
      delStepBtn.title = 'Eliminar el paso activo';
      stepOps.appendChild(delStepBtn);
      this.$editStepDelBtn = delStepBtn;

      stepsRow.appendChild(stepOps);
      bar.appendChild(stepsRow);

      // Fila 2: estado y acciones
      const head = document.createElement('div');
      head.className = 'board-edit-head';

      const status = document.createElement('span');
      status.className = 'board-edit-status';
      status.textContent = 'Toca o arrastra un jugador o el balón para editar este paso.';
      head.appendChild(status);
      this.$editStatus = status;

      const actions = document.createElement('div');
      actions.className = 'board-edit-actions';

      const resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'btn btn-secondary btn-xs';
      resetBtn.textContent = 'Restablecer pizarra';
      actions.appendChild(resetBtn);
      this.$editResetBtn = resetBtn;

      const doneBtn = document.createElement('button');
      doneBtn.type = 'button';
      doneBtn.className = 'btn btn-primary btn-xs';
      doneBtn.textContent = 'Listo';
      actions.appendChild(doneBtn);
      this.$editDoneBtn = doneBtn;

      head.appendChild(actions);
      bar.appendChild(head);

      // Fila 3: colores por ejercicio
      const colorsRow = document.createElement('div');
      colorsRow.className = 'board-edit-colors';
      this.$editColorBtns = EDIT_COLORS.map((c) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'edit-color-btn';
        b.dataset.hex = c.hex;
        b.innerHTML = `<i class="edit-color-dot" style="background:${c.hex}"></i><span>${c.label}</span>`;
        colorsRow.appendChild(b);
        return b;
      });
      bar.appendChild(colorsRow);

      const wrap = node.querySelector('.board-canvas-wrap');
      if (wrap) wrap.insertAdjacentElement('afterend', bar);
      this.$editBar = bar;
      this._syncEditBar();
    }

    _syncEditBar() {
      const hasCustom = this._hasCustomData();
      if (this.$editToggle) {
        this.$editToggle.classList.toggle('is-active', this.editMode);
        this.$editToggle.classList.toggle('has-custom', hasCustom && !this.editMode);
        this.$editToggle.setAttribute('aria-pressed', String(this.editMode));
      }
      if (this.$editBar) {
        this.$editBar.hidden = !this.editMode;
      }
      const wrap = this.$canvas?.parentElement;
      if (wrap) wrap.classList.toggle('is-editing', this.editMode);
      if (this.$canvas) this.$canvas.classList.toggle('is-editing', this.editMode);

      if (this.$editResetBtn) {
        this.$editResetBtn.disabled = !hasCustom;
      }
      if (this.$editStepDelBtn) {
        this.$editStepDelBtn.disabled = this.pasos.length <= 2;
      }
      if (this.$editStepBtns) {
        this.$editStepBtns.forEach((btn, idx) => {
          btn.classList.toggle('is-active', idx === this.stepIndex);
        });
      }

      const isBallSelected = this.selectedEditId === BALL_EDIT_ID;
      const selPlayer = !isBallSelected && this.selectedEditId
        ? this.jugadores.find((j) => j.id === this.selectedEditId && !j.oculto)
        : null;
      if (!isBallSelected && !selPlayer && this.selectedEditId) {
        this.selectedEditId = null;
      }

      const stepNum = this.stepIndex + 1;
      if (this.$editStatus) {
        if (isBallSelected) {
          this.$editStatus.textContent = `Editando: ⚽ Balón · Paso ${stepNum} · arrastra para mover`;
        } else if (selPlayer) {
          const who = selPlayer.nombre ? `${selPlayer.nombre} (${selPlayer.etiqueta || selPlayer.id})` : (selPlayer.etiqueta || selPlayer.id);
          this.$editStatus.textContent = `Editando: ${who} · Paso ${stepNum} · arrastra o cambia color`;
        } else {
          this.$editStatus.textContent = `Paso ${stepNum}: toca o arrastra un jugador o el balón para editar este paso.`;
        }
      }

      if (this.$editColorBtns) {
        const curColor = selPlayer
          ? (this.customData.colors[selPlayer.id] || this.colors[selPlayer.equipo] || '#2563EB')
          : '';
        this.$editColorBtns.forEach((b) => {
          b.disabled = !selPlayer;
          b.classList.toggle('is-active', Boolean(selPlayer && b.dataset.hex.toLowerCase() === String(curColor).toLowerCase()));
        });
      }
    }

    setEditMode(flag) {
      if (this.readOnly) return;
      const next = Boolean(flag);
      if (next === this.editMode) return;
      this.editMode = next;
      if (next) {
        if (this.drawMode) {
          this.drawMode = false;
          if (this.$drawToggle) {
            this.$drawToggle.classList.remove('is-active');
            this.$drawToggle.setAttribute('aria-pressed', 'false');
          }
          if (this.$drawTools) this.$drawTools.hidden = true;
          this.$canvas.classList.remove('is-drawing');
        }
        this.pause();
        this.interp = 0;
        this._syncUI();
      } else {
        this.selectedEditId = null;
        this.draggingEditId = null;
        this._dragMoved = false;
      }
      this._syncEditBar();
      this.render();
    }

    setCustomOverrides(newData) {
      this.customData = normalizeCustomData(newData, this.basePasos);
      this.pasos = this.customData.steps || this.basePasos;
      this._rebuildStepControls();
      this._syncEditBar();
      this.render();
    }

    _getEffectivePos(stepIdx, playerId) {
      const step = this.pasos[stepIdx];
      const pos = step && step.posiciones && step.posiciones[playerId];
      return readXY(pos);
    }

    _getEffectiveBall(stepIdx) {
      const step = this.pasos[stepIdx];
      return step ? readXY(step.balon) : null;
    }

    _hitTestEditable(clientX, clientY) {
      const rect = this.$canvas.getBoundingClientRect();
      const px = clientX - rect.left;
      const py = clientY - rect.top;

      // Evaluar primero el balón para poder seleccionarlo incluso pegado a un jugador
      const bPos = this._getEffectiveBall(this.stepIndex);
      if (bPos) {
        const ballR = Math.max(5.5, Math.min(9.5, this.width / 72));
        const ballHitRadius = Math.max(ballR + 10, 18);
        const bcx = this._nx(bPos.x);
        const bcy = this._ny(bPos.y);
        if (Math.hypot(px - bcx, py - bcy) <= ballHitRadius) {
          return { id: BALL_EDIT_ID, px, py, cx: bcx, cy: bcy };
        }
      }

      const r = Math.max(10.5, Math.min(18.5, this.width / 37));
      const hitRadius = Math.max(r + 8, 22);

      for (let i = this.jugadores.length - 1; i >= 0; i--) {
        const j = this.jugadores[i];
        if (j.oculto) continue;
        const pos = this._getEffectivePos(this.stepIndex, j.id);
        if (!pos) continue;
        const cx = this._nx(pos.x);
        const cy = this._ny(pos.y);
        if (Math.hypot(px - cx, py - cy) <= hitRadius) {
          return { id: j.id, player: j, px, py, cx, cy };
        }
      }
      return null;
    }

    _setupResize() {
      this.resize();
      if ('ResizeObserver' in window) {
        this.resizeObserver = new ResizeObserver(() => {
          if (this._resizeRaf) cancelAnimationFrame(this._resizeRaf);
          this._resizeRaf = requestAnimationFrame(() => {
            this._resizeRaf = null;
            this.resize();
          });
        });
        this.resizeObserver.observe(this.$canvas.parentElement);
      } else {
        this._onWindowResize = () => this.resize();
        window.addEventListener('resize', this._onWindowResize);
      }
    }

    resize() {
      const wrap = this.$canvas.parentElement;
      if (!wrap) return;
      const rect = wrap.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;

      this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      this.width = rect.width;
      this.height = rect.height;
      this.$canvas.width = Math.round(rect.width * this.dpr);
      this.$canvas.height = Math.round(rect.height * this.dpr);

      const padX = this.width * 0.055;
      const padY = this.height * 0.08;
      this.field = {
        x: padX,
        y: padY,
        w: this.width - padX * 2,
        h: this.height - padY * 2
      };

      this.render();
    }

    _nx(x) {
      return this.field.x + (x / 100) * this.field.w;
    }

    _ny(y) {
      return this.field.y + (y / 100) * this.field.h;
    }

    _clientToNorm(clientX, clientY) {
      const rect = this.$canvas.getBoundingClientRect();
      const px = clientX - rect.left;
      const py = clientY - rect.top;
      const nx = ((px - this.field.x) / this.field.w) * 100;
      const ny = ((py - this.field.y) / this.field.h) * 100;
      return [Math.max(-5, Math.min(105, nx)), Math.max(-6, Math.min(106, ny))];
    }

    play() {
      if (this.pasos.length <= 1) return;
      if (this.editMode) {
        this.setEditMode(false);
      }
      if (this.stepIndex >= this.pasos.length - 1) {
        this.stepIndex = 0;
        this.interp = 0;
      }
      this.isPlaying = true;
      this.lastFrameMs = null;
      this._syncUI();
      if (!this.rafId) {
        this.rafId = requestAnimationFrame((ts) => this._loop(ts));
      }
    }

    pause() {
      this.isPlaying = false;
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      this.lastFrameMs = null;
      this._syncUI();
    }

    reset() {
      this.pause();
      this.stepIndex = 0;
      this.interp = 0;
      this._syncUI();
      this.render();
    }

    setStep(index, pauseFirst) {
      if (pauseFirst) this.pause();
      this.stepIndex = Math.max(0, Math.min(this.pasos.length - 1, index));
      this.interp = 0;
      this._syncUI();
      if (this.editMode) this._syncEditBar();
      this.render();
    }

    setSpeed(mult) {
      this.speed = mult || 1;
      this.$speedBtns.forEach((btn) => {
        btn.classList.toggle('is-active', Number(btn.dataset.speed) === this.speed);
      });
    }

    setShowNames(flag) {
      this.showNames = Boolean(flag);
      if (this.$namesToggle) {
        this.$namesToggle.classList.toggle('is-active', this.showNames);
        this.$namesToggle.setAttribute('aria-pressed', String(this.showNames));
      }
      this.render();
    }

    setHighlightPlayer(name) {
      this.highlightPlayer = name ? normalizeName(name) : '';
      this.render();
    }

    setNotice(text) {
      this.notice = String(text || '');
      this.render();
    }

    updatePlayers(newJugadores) {
      this.jugadores = Array.isArray(newJugadores) ? newJugadores : [];
      this.hasPlayerNames = this.jugadores.some((j) => Boolean(j && j.nombre && !j.oculto));
      if (this.$namesToggle) {
        this.$namesToggle.hidden = !this.hasPlayerNames;
      }
      this.render();
    }

    getState() {
      return {
        stepIndex: this.stepIndex,
        isPlaying: this.isPlaying,
        speed: this.speed,
        showNames: this.showNames,
        highlightPlayer: this.highlightPlayer,
        notice: this.notice,
        customOverrides: serializeCustomData(this.customData),
        strokes: this.strokes
      };
    }

    syncFromState(state) {
      if (!state) return;
      if (typeof state.showNames === 'boolean') {
        this.showNames = state.showNames;
        if (this.$namesToggle) {
          this.$namesToggle.classList.toggle('is-active', this.showNames);
          this.$namesToggle.setAttribute('aria-pressed', String(this.showNames));
        }
      }
      if (typeof state.highlightPlayer === 'string') {
        this.highlightPlayer = state.highlightPlayer;
      }
      if (state.customOverrides && typeof state.customOverrides === 'object') {
        this.customData = normalizeCustomData(state.customOverrides, this.basePasos);
        this.pasos = this.customData.steps || this.basePasos;
        this._rebuildStepControls();
        this._syncEditBar();
      }
      this.setSpeed(state.speed || 1);
      this.setStep(state.stepIndex || 0, true);
      if (state.isPlaying) {
        this.play();
      } else {
        this.render();
      }
    }

    destroy() {
      this.pause();
      if (this._resizeRaf) {
        cancelAnimationFrame(this._resizeRaf);
        this._resizeRaf = null;
      }
      if (this.resizeObserver) {
        this.resizeObserver.disconnect();
        this.resizeObserver = null;
      }
      if (this._onWindowResize) {
        window.removeEventListener('resize', this._onWindowResize);
      }
    }

    _loop(ts) {
      if (!this.isPlaying) {
        this.rafId = null;
        return;
      }
      if (this.lastFrameMs === null) this.lastFrameMs = ts;
      const dt = Math.min(80, ts - this.lastFrameMs);
      this.lastFrameMs = ts;

      const currentStep = this.pasos[this.stepIndex];
      const dur = Math.max(700, Number(currentStep.duracionMs) || 2200);
      this.interp += (dt * this.speed) / dur;

      if (this.interp >= 1) {
        this.interp = 0;
        if (this.stepIndex < this.pasos.length - 2) {
          this.stepIndex += 1;
          this._syncUI();
        } else {
          // Llega al último paso y se detiene con limpieza
          this.stepIndex = this.pasos.length - 1;
          this.isPlaying = false;
          this._syncUI();
          this.render();
          this.rafId = null;
          return;
        }
      }

      this.render();
      this.rafId = requestAnimationFrame((nextTs) => this._loop(nextTs));
    }

    _syncUI() {
      const total = this.pasos.length;
      const p = this.pasos[this.stepIndex] || {};
      this.$stepPill.textContent = `Paso ${this.stepIndex + 1} / ${total}`;
      this.$stepTitle.textContent = p.titulo || `Paso ${this.stepIndex + 1}`;
      this.$stepText.textContent = p.texto || '';
      this.$range.value = String(this.stepIndex);
      this.$playBtn.textContent = this.isPlaying ? '⏸ Pausa' : '▶ Play';
      this.$prevBtn.disabled = this.stepIndex <= 0;
      this.$nextBtn.disabled = this.stepIndex >= total - 1;

      if (this.$dotBtns) {
        this.$dotBtns.forEach((btn, idx) => {
          btn.classList.toggle('is-active', idx === this.stepIndex);
        });
      }
    }

    // ------------------- Renderizado por capas -------------------

    render() {
      if (!this.ctx || this.width < 10) return;
      const ctx = this.ctx;
      ctx.save();
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

      this._drawPitchBase(ctx);
      this._drawPitchLines(ctx);
      this._drawZones(ctx);
      this._drawMaterial(ctx);
      this._drawArrows(ctx);
      if (this.editMode && this.stepIndex > 0) {
        this._drawOnionSkin(ctx);
      }
      this._drawPlayers(ctx);
      this._drawBall(ctx);
      this._drawStrokes(ctx);
      this._drawNotice(ctx);

      ctx.restore();
    }

    _drawPitchBase(ctx) {
      // Fondo exterior
      ctx.fillStyle = '#0f3f22';
      ctx.fillRect(0, 0, this.width, this.height);

      // Franjas alternas de césped dentro del campo
      const { x, y, w, h } = this.field;
      const stripes = 10;
      const sw = w / stripes;
      for (let i = 0; i < stripes; i++) {
        ctx.fillStyle = i % 2 === 0 ? '#166534' : '#19753d';
        ctx.fillRect(x + i * sw, y, sw + 0.6, h);
      }
    }

    _drawPitchLines(ctx) {
      const { x, y, w, h } = this.field;
      const lw = Math.max(1.4, Math.min(2.6, this.width / 260));
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.lineWidth = lw;

      // Borde principal
      ctx.strokeRect(x, y, w, h);

      if (this.terreno === 'campo_f7_transversal') {
        // Línea central del campo de F7
        ctx.beginPath();
        ctx.moveTo(this._nx(50), y);
        ctx.lineTo(this._nx(50), y + h);
        ctx.stroke();

        // Círculo central F7
        ctx.beginPath();
        ctx.arc(this._nx(50), this._ny(50), h * 0.13, 0, Math.PI * 2);
        ctx.stroke();

        // Áreas F7 izquierda y derecha
        const aw = w * 0.14;
        const ah = h * 0.48;
        ctx.strokeRect(x, this._ny(50) - ah / 2, aw, ah);
        ctx.strokeRect(x + w - aw, this._ny(50) - ah / 2, aw, ah);

        // Referencia sutil del área de F11 en la banda superior (portería fija F11 a x=50, y=0)
        ctx.save();
        ctx.setLineDash([5, 5]);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
        const f11w = w * 0.52;
        const f11h = h * 0.28;
        ctx.strokeRect(this._nx(50) - f11w / 2, y, f11w, f11h);
        ctx.restore();

        // Portería fija F11 en mitad de banda superior (x=50, y=0)
        this._drawGoalShape(ctx, this._nx(50), y, 0, Math.max(36, w * 0.12), Math.max(8, this.height * 0.042), 'F11 fija');
      } else if (this.terreno === 'medio_campo_f11') {
        // Área grande izquierda (portería fija F11)
        const aw = w * 0.28;
        const ah = h * 0.58;
        ctx.strokeRect(x, this._ny(50) - ah / 2, aw, ah);

        // Área pequeña izquierda
        const pw = w * 0.1;
        const ph = h * 0.26;
        ctx.strokeRect(x, this._ny(50) - ph / 2, pw, ph);

        // Punto penalti y arco
        const penX = x + w * 0.19;
        ctx.beginPath();
        ctx.arc(penX, this._ny(50), Math.max(2.2, lw * 1.1), 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(penX, this._ny(50), h * 0.14, -0.82, 0.82);
        ctx.stroke();

        // Semicírculo central en x=100
        ctx.beginPath();
        ctx.arc(x + w, this._ny(50), h * 0.16, Math.PI * 0.5, Math.PI * 1.5);
        ctx.stroke();

        // Portería fija F11 en fondo izquierdo
        this._drawGoalShape(ctx, x, this._ny(50), -90, Math.max(36, h * 0.18), Math.max(8, this.width * 0.025), '');
      } else if (this.terreno === 'campo_completo') {
        // Línea media y círculo central
        ctx.beginPath();
        ctx.moveTo(this._nx(50), y);
        ctx.lineTo(this._nx(50), y + h);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(this._nx(50), this._ny(50), h * 0.14, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(this._nx(50), this._ny(50), Math.max(2, lw), 0, Math.PI * 2);
        ctx.fill();

        // Áreas grandes y pequeñas
        const aw = w * 0.165;
        const ah = h * 0.56;
        const pw = w * 0.058;
        const ph = h * 0.27;
        ctx.strokeRect(x, this._ny(50) - ah / 2, aw, ah);
        ctx.strokeRect(x + w - aw, this._ny(50) - ah / 2, aw, ah);
        ctx.strokeRect(x, this._ny(50) - ph / 2, pw, ph);
        ctx.strokeRect(x + w - pw, this._ny(50) - ph / 2, pw, ph);

        // Porterías
        this._drawGoalShape(ctx, x, this._ny(50), -90, Math.max(28, h * 0.15), Math.max(7, this.width * 0.02), '');
        this._drawGoalShape(ctx, x + w, this._ny(50), 90, Math.max(28, h * 0.15), Math.max(7, this.width * 0.02), '');
      } else if (this.terreno === 'area') {
        // Área grande ampliada
        const aw = w * 0.58;
        const ah = h * 0.78;
        ctx.strokeRect(x, this._ny(50) - ah / 2, aw, ah);
        const pw = w * 0.2;
        const ph = h * 0.36;
        ctx.strokeRect(x, this._ny(50) - ph / 2, pw, ph);
        const penX = x + w * 0.38;
        ctx.beginPath();
        ctx.arc(penX, this._ny(50), Math.max(2.5, lw * 1.2), 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(penX, this._ny(50), h * 0.19, -0.78, 0.78);
        ctx.stroke();
        this._drawGoalShape(ctx, x, this._ny(50), -90, Math.max(44, h * 0.22), Math.max(10, this.width * 0.028), '');
      } else {
        // "rectangulo": borde discontinuo suave en mitad para referencia
        ctx.save();
        ctx.setLineDash([6, 6]);
        ctx.strokeStyle = 'rgba(255,255,255,0.35)';
        ctx.beginPath();
        ctx.moveTo(this._nx(50), y);
        ctx.lineTo(this._nx(50), y + h);
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();
    }

    _drawGoalShape(ctx, cx, cy, deg, length, depth, label) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((deg * Math.PI) / 180);

      // La boca queda sobre y=0 y la red se extiende hacia y = -depth
      ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = Math.max(1.8, this.width / 290);
      ctx.fillRect(-length / 2, -depth, length, depth);
      ctx.strokeRect(-length / 2, -depth, length, depth);

      // Retícula de red
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.lineWidth = 0.8;
      const cols = 6;
      for (let i = 1; i < cols; i++) {
        const gx = -length / 2 + (length / cols) * i;
        ctx.beginPath();
        ctx.moveTo(gx, -depth);
        ctx.lineTo(gx, 0);
        ctx.stroke();
      }

      if (label) {
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `800 ${Math.max(8, this.width * 0.017)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(label, 0, -depth - 2);
      }

      ctx.restore();
    }

    _drawZones(ctx) {
      for (const z of this.zonas) {
        const zx = this._nx(z.x || 0);
        const zy = this._ny(z.y || 0);
        const zw = ((z.w || 0) / 100) * this.field.w;
        const zh = ((z.h || 0) / 100) * this.field.h;

        ctx.save();
        if (z.color) {
          ctx.fillStyle = z.color;
          ctx.fillRect(zx, zy, zw, zh);
        }
        if (z.borde) {
          ctx.strokeStyle = z.borde;
          ctx.lineWidth = Math.max(1.3, this.width / 380);
          if (z.discontinua) ctx.setLineDash([6, 5]);
          ctx.strokeRect(zx, zy, zw, zh);
        }
        if (z.etiqueta) {
          ctx.setLineDash([]);
          ctx.fillStyle = 'rgba(255,255,255,0.92)';
          ctx.font = `800 ${Math.max(9, this.width * 0.019)}px system-ui, sans-serif`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.shadowColor = 'rgba(0,0,0,0.75)';
          ctx.shadowBlur = 3;
          ctx.fillText(z.etiqueta, zx + 5, zy + 4);
        }
        ctx.restore();
      }
    }

    _drawMaterial(ctx) {
      const unit = Math.max(6, this.width / 55);
      for (const m of this.material) {
        const mx = this._nx(m.x || 0);
        const my = this._ny(m.y || 0);
        ctx.save();
        if (m.tipo === 'cono') {
          ctx.translate(mx, my);
          ctx.beginPath();
          ctx.moveTo(0, -unit * 0.72);
          ctx.lineTo(unit * 0.6, unit * 0.52);
          ctx.lineTo(-unit * 0.6, unit * 0.52);
          ctx.closePath();
          ctx.fillStyle = m.color || '#F97316';
          ctx.fill();
          ctx.lineWidth = 1.4;
          ctx.strokeStyle = '#FFFFFF';
          ctx.stroke();
        } else if (m.tipo === 'pica') {
          ctx.beginPath();
          ctx.arc(mx, my, unit * 0.36, 0, Math.PI * 2);
          ctx.fillStyle = m.color || '#FACC15';
          ctx.fill();
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = '#0F172A';
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(mx, my);
          ctx.lineTo(mx, my - unit * 1.1);
          ctx.lineWidth = 2.4;
          ctx.strokeStyle = m.color || '#FACC15';
          ctx.stroke();
        } else if (m.tipo === 'porteria') {
          const rot = Number(m.rotacion) || 0;
          const lbl = m.etiqueta || (m.supletoria ? 'Supl. F11' : '');
          this._drawGoalShape(ctx, mx, my, rot, Math.max(36, this.field.h * 0.18), Math.max(8, this.width * 0.025), lbl);
        } else if (m.tipo === 'mini_porteria') {
          const rot = Number(m.rotacion) || 0;
          this._drawGoalShape(ctx, mx, my, rot, Math.max(20, this.field.h * 0.11), Math.max(6, this.width * 0.017), m.etiqueta || '');
        }
        ctx.restore();
      }
    }

    _drawArrows(ctx) {
      const step = this.pasos[this.stepIndex];
      if (!step || !Array.isArray(step.flechas)) return;

      for (const f of step.flechas) {
        const desde = readXY(f && f.desde);
        const hasta = readXY(f && f.hasta);
        if (!desde || !hasta) continue;
        const x1 = this._nx(desde.x);
        const y1 = this._ny(desde.y);
        const x2 = this._nx(hasta.x);
        const y2 = this._ny(hasta.y);
        const dx = x2 - x1;
        const dy = y2 - y1;
        const len = Math.hypot(dx, dy);
        if (len < 6) continue;

        const angle = Math.atan2(dy, dx);
        const head = Math.max(7, Math.min(12, this.width / 55));

        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const isPass = f.tipo === 'pase';
        const isDribble = f.tipo === 'conduccion';
        ctx.strokeStyle = f.color || (isPass ? '#FDE047' : isDribble ? '#38BDF8' : '#FFFFFF');
        ctx.fillStyle = ctx.strokeStyle;
        ctx.lineWidth = Math.max(2, Math.min(3.2, this.width / 210));
        ctx.shadowColor = 'rgba(0,0,0,0.6)';
        ctx.shadowBlur = 3;

        if (isPass) {
          ctx.setLineDash([7, 6]);
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2 - Math.cos(angle) * head * 0.7, y2 - Math.sin(angle) * head * 0.7);
          ctx.stroke();
        } else if (isDribble) {
          const waves = Math.max(3, Math.floor(len / 14));
          const amp = Math.max(3, this.width / 165);
          const nx = -Math.sin(angle);
          const ny = Math.cos(angle);
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          const steps = waves * 6;
          const endLen = len - head * 0.7;
          for (let i = 1; i <= steps; i++) {
            const frac = i / steps;
            const d = frac * endLen;
            const off = Math.sin(frac * waves * Math.PI * 2) * amp;
            ctx.lineTo(x1 + Math.cos(angle) * d + nx * off, y1 + Math.sin(angle) * d + ny * off);
          }
          ctx.stroke();
        } else {
          // Carrera continua
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2 - Math.cos(angle) * head * 0.7, y2 - Math.sin(angle) * head * 0.7);
          ctx.stroke();
        }

        // Punta de flecha
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 6), y2 - head * Math.sin(angle - Math.PI / 6));
        ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 6), y2 - head * Math.sin(angle + Math.PI / 6));
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    _drawOnionSkin(ctx) {
      const prevIdx = this.stepIndex - 1;
      const curIdx = this.stepIndex;
      if (prevIdx < 0) return;

      const r = Math.max(10.5, Math.min(18.5, this.width / 37));
      const ballR = Math.max(5.5, Math.min(9.5, this.width / 72));

      // Rastros de movimiento de jugadores visibles
      for (const j of this.jugadores) {
        if (j.oculto) continue;
        const prev = this._getEffectivePos(prevIdx, j.id);
        const cur = this._getEffectivePos(curIdx, j.id);
        if (!prev || !cur) continue;
        if (Math.hypot(cur.x - prev.x, cur.y - prev.y) < 0.6) continue;

        const x1 = this._nx(prev.x);
        const y1 = this._ny(prev.y);
        const x2 = this._nx(cur.x);
        const y2 = this._ny(cur.y);
        const angle = Math.atan2(y2 - y1, x2 - x1);
        const bg = (this.customData.colors && this.customData.colors[j.id]) || this.colors[j.equipo] || '#2563EB';

        ctx.save();
        // Línea discontinua tenue desde el paso anterior
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.58)';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        // Pequeña punta de flecha indicando dirección
        const head = 7;
        const ax = x2 - Math.cos(angle) * (r + 3);
        const ay = y2 - Math.sin(angle) * (r + 3);
        if (Math.hypot(x2 - x1, y2 - y1) > r + 8) {
          ctx.setLineDash([]);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.68)';
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(ax - head * Math.cos(angle - Math.PI / 6), ay - head * Math.sin(angle - Math.PI / 6));
          ctx.lineTo(ax - head * Math.cos(angle + Math.PI / 6), ay - head * Math.sin(angle + Math.PI / 6));
          ctx.closePath();
          ctx.fill();
        }

        // Ficha fantasma en la posición anterior
        ctx.globalAlpha = 0.28;
        ctx.beginPath();
        ctx.arc(x1, y1, r * 0.72, 0, Math.PI * 2);
        ctx.fillStyle = bg;
        ctx.fill();
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#FFFFFF';
        ctx.stroke();
        ctx.restore();
      }

      // Rastro del balón desde el paso anterior
      const prevB = this._getEffectiveBall(prevIdx);
      const curB = this._getEffectiveBall(curIdx);
      if (prevB && curB && Math.hypot(curB.x - prevB.x, curB.y - prevB.y) >= 0.6) {
        const bx1 = this._nx(prevB.x);
        const by1 = this._ny(prevB.y);
        const bx2 = this._nx(curB.x);
        const by2 = this._ny(curB.y);

        ctx.save();
        ctx.strokeStyle = 'rgba(253, 224, 71, 0.82)';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(bx1, by1);
        ctx.lineTo(bx2, by2);
        ctx.stroke();

        ctx.globalAlpha = 0.34;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(bx1, by1, ballR * 0.9, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = '#090D16';
        ctx.stroke();
        ctx.restore();
      }
    }

    _drawPlayers(ctx) {
      const nextIdx = this.isPlaying && this.stepIndex < this.pasos.length - 1
        ? this.stepIndex + 1
        : this.stepIndex;
      const t = this.isPlaying ? easeInOutCubic(clamp01(this.interp)) : 0;
      const r = Math.max(10.5, Math.min(18.5, this.width / 37));

      for (const j of this.jugadores) {
        if (j.oculto) continue;
        const pA = this._getEffectivePos(this.stepIndex, j.id);
        const pB = this._getEffectivePos(nextIdx, j.id);
        const posA = pA || pB;
        if (!posA) continue;
        const posB = pB || posA;

        const x = this._nx(lerp(posA.x, posB.x, t));
        const y = this._ny(lerp(posA.y, posB.y, t));
        const customColor = this.customData.colors && this.customData.colors[j.id];
        const bg = customColor || this.colors[j.equipo] || '#2563EB';
        const fg = isLightHex(bg) ? '#090D16' : '#FFFFFF';
        const isHighlighted = Boolean(
          this.highlightPlayer && j.nombre && normalizeName(j.nombre) === this.highlightPlayer
        );
        const isEditSelected = Boolean(this.editMode && this.selectedEditId === j.id);

        ctx.save();
        if (isEditSelected) {
          ctx.beginPath();
          ctx.arc(x, y, r + 6.5, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
          ctx.fill();
          ctx.beginPath();
          ctx.arc(x, y, r + 3.5, 0, Math.PI * 2);
          ctx.lineWidth = Math.max(2.4, r * 0.2);
          ctx.strokeStyle = '#38BDF8';
          ctx.stroke();
        } else if (isHighlighted) {
          // Halo doble de alto contraste para destacar la ficha del jugador elegido
          ctx.beginPath();
          ctx.arc(x, y, r + 9, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(250, 204, 21, 0.36)';
          ctx.fill();

          ctx.beginPath();
          ctx.arc(x, y, r + 4, 0, Math.PI * 2);
          ctx.lineWidth = Math.max(2.6, r * 0.24);
          ctx.strokeStyle = '#FDE047';
          ctx.stroke();
        }

        // Sombra suave
        ctx.beginPath();
        ctx.arc(x, y + 2, r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.fill();

        // Ficha
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = bg;
        ctx.fill();
        ctx.lineWidth = Math.max(1.8, r * 0.16);
        ctx.strokeStyle = isHighlighted ? '#090D16' : '#FFFFFF';
        ctx.stroke();

        // Posición / iniciales dentro del círculo
        const txt = String(j.etiqueta ?? j.id);
        const fontPx = Math.max(7.2, Math.min(r * 0.9, txt.length >= 3 ? r * 0.62 : r * 0.88));
        ctx.fillStyle = fg;
        ctx.font = `900 ${fontPx}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(txt, x, y + 0.5);

        // Nombre corto debajo de la ficha (toggle visible u obligatorio si está resaltado)
        if (j.nombre && (this.showNames || isHighlighted)) {
          const nameTxt = String(j.nombre);
          const nFontPx = Math.max(8, Math.min(11.5, this.width / 66));
          ctx.font = `800 ${nFontPx}px system-ui, sans-serif`;
          const tw = ctx.measureText(nameTxt).width;
          const padX = 4.5;
          const boxW = tw + padX * 2;
          const boxH = nFontPx + 4.5;
          const by = y + r + (isHighlighted ? 5.5 : 2.5);
          const bx = x - boxW / 2;

          ctx.fillStyle = isHighlighted ? '#FACC15' : 'rgba(9, 14, 26, 0.84)';
          ctx.beginPath();
          if (ctx.roundRect) {
            ctx.roundRect(bx, by, boxW, boxH, 4);
          } else {
            ctx.rect(bx, by, boxW, boxH);
          }
          ctx.fill();
          if (isHighlighted) {
            ctx.lineWidth = 1.2;
            ctx.strokeStyle = '#090D16';
            ctx.stroke();
          }

          ctx.fillStyle = isHighlighted ? '#090D16' : '#FFFFFF';
          ctx.textBaseline = 'middle';
          ctx.fillText(nameTxt, x, by + boxH / 2 + 0.4);
        }

        ctx.restore();
      }
    }

    _drawBall(ctx) {
      const nextIdx = this.isPlaying && this.stepIndex < this.pasos.length - 1
        ? this.stepIndex + 1
        : this.stepIndex;
      const bA = this._getEffectiveBall(this.stepIndex);
      const bB = this._getEffectiveBall(nextIdx) || bA;
      if (!bA) return;

      // Balón un poco más rápido que los jugadores durante los pases
      const t = this.isPlaying ? easeInOutCubic(clamp01(this.interp * 1.15)) : 0;
      const x = this._nx(lerp(bA.x, bB.x, t));
      const y = this._ny(lerp(bA.y, bB.y, t));
      const r = Math.max(5.5, Math.min(9.5, this.width / 72));
      const isSelected = Boolean(this.editMode && this.selectedEditId === BALL_EDIT_ID);

      ctx.save();
      if (isSelected) {
        ctx.beginPath();
        ctx.arc(x, y, r + 7, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x, y, r + 4, 0, Math.PI * 2);
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = '#38BDF8';
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(x, y + 1.5, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = '#090D16';
      ctx.stroke();

      // Pentágono central
      ctx.beginPath();
      ctx.arc(x, y, r * 0.42, 0, Math.PI * 2);
      ctx.fillStyle = '#090D16';
      ctx.fill();
      ctx.restore();
    }

    _drawStrokes(ctx) {
      if (this.strokes.length === 0) return;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(2.6, this.width / 190);

      for (const stroke of this.strokes) {
        if (!stroke.points || stroke.points.length < 1) continue;
        ctx.strokeStyle = stroke.color || '#FFFFFF';
        ctx.beginPath();
        const [x0, y0] = stroke.points[0];
        ctx.moveTo(this._nx(x0), this._ny(y0));
        if (stroke.points.length === 1) {
          ctx.lineTo(this._nx(x0) + 0.5, this._ny(y0) + 0.5);
        } else {
          for (let i = 1; i < stroke.points.length; i++) {
            const [xi, yi] = stroke.points[i];
            ctx.lineTo(this._nx(xi), this._ny(yi));
          }
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawNotice(ctx) {
      if (!this.notice) return;
      const text = `⚠ ${this.notice}`;
      const maxW = Math.max(120, this.width - 118);
      const fontPx = Math.max(9.5, Math.min(12, this.width / 52));

      ctx.save();
      ctx.font = `800 ${fontPx}px system-ui, sans-serif`;
      let shown = text;
      if (ctx.measureText(shown).width > maxW - 18) {
        while (shown.length > 6 && ctx.measureText(`${shown}…`).width > maxW - 18) {
          shown = shown.slice(0, -1);
        }
        shown = `${shown}…`;
      }
      const tw = ctx.measureText(shown).width;
      const padX = 9;
      const boxW = tw + padX * 2;
      const boxH = fontPx + 10;
      const bx = 10;
      const by = 10;
      const rad = 7;

      ctx.beginPath();
      ctx.moveTo(bx + rad, by);
      ctx.lineTo(bx + boxW - rad, by);
      ctx.quadraticCurveTo(bx + boxW, by, bx + boxW, by + rad);
      ctx.lineTo(bx + boxW, by + boxH - rad);
      ctx.quadraticCurveTo(bx + boxW, by + boxH, bx + boxW - rad, by + boxH);
      ctx.lineTo(bx + rad, by + boxH);
      ctx.quadraticCurveTo(bx, by + boxH, bx, by + boxH - rad);
      ctx.lineTo(bx, by + rad);
      ctx.quadraticCurveTo(bx, by, bx + rad, by);
      ctx.closePath();

      ctx.fillStyle = 'rgba(15, 23, 42, 0.90)';
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#F59E0B';
      ctx.stroke();

      ctx.fillStyle = '#FDE68A';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(shown, bx + padX, by + boxH / 2 + 0.5);
      ctx.restore();
    }
  }

  window.TacticalBoard = TacticalBoard;
})();
