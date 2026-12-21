/* ==========================================================================
   BlockTimer · Cronómetro de series y descansos con sonido, vibración y WakeLock
   ========================================================================== */

(function () {
  'use strict';

  const activeTimers = new Set();
  let wakeLockSentinel = null;
  let audioCtx = null;

  function ensureAudio() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      return audioCtx;
    } catch {
      return null;
    }
  }

  function beep(pattern) {
    const ctx = ensureAudio();
    if (!ctx) return;
    let offset = ctx.currentTime + 0.02;
    for (const [freq, dur, gap] of pattern) {
      try {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, offset);
        gain.gain.setValueAtTime(0.001, offset);
        gain.gain.exponentialRampToValueAtTime(0.28, offset + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, offset + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(offset);
        osc.stop(offset + dur + 0.02);
      } catch {
        // Silencioso si el navegador bloquea el audio
      }
      offset += dur + (gap || 0.08);
    }
  }

  function notifyPhaseChange() {
    beep([
      [880, 0.16, 0.08],
      [1100, 0.2, 0]
    ]);
    if (navigator.vibrate) {
      try { navigator.vibrate([200, 100, 200]); } catch {}
    }
  }

  function notifyFinished() {
    beep([
      [988, 0.22, 0.1],
      [988, 0.22, 0.1],
      [1318, 0.45, 0]
    ]);
    if (navigator.vibrate) {
      try { navigator.vibrate([400, 150, 400]); } catch {}
    }
  }

  async function acquireWakeLock() {
    if (!('wakeLock' in navigator) || wakeLockSentinel || activeTimers.size === 0) return;
    try {
      wakeLockSentinel = await navigator.wakeLock.request('screen');
      wakeLockSentinel.addEventListener('release', () => {
        wakeLockSentinel = null;
      });
    } catch {
      wakeLockSentinel = null;
    }
  }

  function releaseWakeLockIfIdle() {
    if (activeTimers.size > 0 || !wakeLockSentinel) return;
    try {
      wakeLockSentinel.release().catch(() => {});
    } catch {}
    wakeLockSentinel = null;
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && activeTimers.size > 0) {
      acquireWakeLock();
    }
  });

  function formatTime(totalSeconds) {
    const clamped = Math.max(0, Math.ceil(totalSeconds));
    const min = Math.floor(clamped / 60);
    const sec = clamped % 60;
    return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }

  class BlockTimer {
    constructor(config, fallbackMinutes, container) {
      const cfg = config || {};
      this.seriesTotal = Math.max(1, Number(cfg.series) || 1);
      this.workSec = Math.max(1, Number(cfg.trabajoSeg) || Math.round((Number(fallbackMinutes) || 10) * 60));
      this.restSec = Math.max(0, Number(cfg.descansoSeg) || 0);
      this.container = container;

      this.status = 'idle'; // idle | running | paused | finished
      this.phase = 'work';  // work | rest
      this.currentSeries = 1;
      this.remainingMs = this.workSec * 1000;
      this.endAtMs = null;
      this.intervalId = null;

      this._buildUI();
      this._render();
    }

    _phaseDurationMs() {
      return (this.phase === 'work' ? this.workSec : this.restSec) * 1000;
    }

    _buildUI() {
      const hasMulti = this.seriesTotal > 1 || this.restSec > 0;
      this.container.className = 'timer-box';
      this.container.innerHTML = `
        <div class="timer-top">
          <div>
            <div class="timer-phase" data-role="phase">Trabajo</div>
            <div class="timer-display" data-role="display">${formatTime(this.workSec)}</div>
          </div>
          <div class="timer-series" data-role="series"></div>
        </div>
        <div class="timer-progress-track">
          <div class="timer-progress-fill" data-role="progress"></div>
        </div>
        <div class="timer-actions">
          <button type="button" class="btn btn-primary btn-sm" data-action="toggle">▶ Iniciar</button>
          <button type="button" class="btn btn-secondary btn-sm" data-action="reset">↺ Reiniciar</button>
          ${hasMulti ? '<button type="button" class="btn btn-secondary btn-sm" data-action="skip">⏭ Siguiente fase</button>' : ''}
        </div>
      `;

      this.$phase = this.container.querySelector('[data-role="phase"]');
      this.$display = this.container.querySelector('[data-role="display"]');
      this.$series = this.container.querySelector('[data-role="series"]');
      this.$progress = this.container.querySelector('[data-role="progress"]');
      this.$toggle = this.container.querySelector('[data-action="toggle"]');
      this.$reset = this.container.querySelector('[data-action="reset"]');
      this.$skip = this.container.querySelector('[data-action="skip"]');

      this.$toggle.addEventListener('click', () => {
        ensureAudio();
        if (this.status === 'running') {
          this.pause();
        } else {
          this.start();
        }
      });

      this.$reset.addEventListener('click', () => this.reset());
      if (this.$skip) {
        this.$skip.addEventListener('click', () => {
          ensureAudio();
          this._advancePhase(false);
        });
      }
    }

    start() {
      if (this.status === 'finished') {
        this.reset();
      }
      if (this.status === 'running') return;
      this.status = 'running';
      this.endAtMs = Date.now() + this.remainingMs;
      activeTimers.add(this);
      acquireWakeLock();

      if (this.intervalId) clearInterval(this.intervalId);
      this.intervalId = setInterval(() => this._tick(), 150);
      this._render();
    }

    pause() {
      if (this.status !== 'running') return;
      this.remainingMs = Math.max(0, this.endAtMs - Date.now());
      this.status = 'paused';
      this.endAtMs = null;
      if (this.intervalId) {
        clearInterval(this.intervalId);
        this.intervalId = null;
      }
      activeTimers.delete(this);
      releaseWakeLockIfIdle();
      this._render();
    }

    reset() {
      if (this.intervalId) {
        clearInterval(this.intervalId);
        this.intervalId = null;
      }
      activeTimers.delete(this);
      releaseWakeLockIfIdle();

      this.status = 'idle';
      this.phase = 'work';
      this.currentSeries = 1;
      this.remainingMs = this.workSec * 1000;
      this.endAtMs = null;
      this._render();
    }

    destroy() {
      if (this.intervalId) {
        clearInterval(this.intervalId);
        this.intervalId = null;
      }
      activeTimers.delete(this);
      releaseWakeLockIfIdle();
    }

    _tick() {
      if (this.status !== 'running') return;
      const left = this.endAtMs - Date.now();
      if (left <= 0) {
        this._advancePhase(true);
      } else {
        this.remainingMs = left;
        this._render();
      }
    }

    _advancePhase(withSound) {
      if (this.phase === 'work') {
        if (this.currentSeries < this.seriesTotal) {
          if (this.restSec > 0) {
            this.phase = 'rest';
            this.remainingMs = this.restSec * 1000;
          } else {
            this.currentSeries += 1;
            this.phase = 'work';
            this.remainingMs = this.workSec * 1000;
          }
          if (this.status === 'running') {
            this.endAtMs = Date.now() + this.remainingMs;
          }
          if (withSound) notifyPhaseChange();
          this._render();
          return;
        }
        // Final de la última serie
        this._finish(withSound);
        return;
      }

      // Fin de descanso -> siguiente serie de trabajo
      this.currentSeries += 1;
      this.phase = 'work';
      this.remainingMs = this.workSec * 1000;
      if (this.status === 'running') {
        this.endAtMs = Date.now() + this.remainingMs;
      }
      if (withSound) notifyPhaseChange();
      this._render();
    }

    _finish(withSound) {
      if (this.intervalId) {
        clearInterval(this.intervalId);
        this.intervalId = null;
      }
      activeTimers.delete(this);
      releaseWakeLockIfIdle();
      this.status = 'finished';
      this.remainingMs = 0;
      this.endAtMs = null;
      if (withSound) notifyFinished();
      this._render();
    }

    _render() {
      this.container.classList.remove('is-work', 'is-rest', 'is-finished');
      if (this.status === 'finished') {
        this.container.classList.add('is-finished');
        this.$phase.textContent = '¡Bloque completado!';
      } else if (this.phase === 'rest') {
        this.container.classList.add('is-rest');
        this.$phase.textContent = 'Descanso activo';
      } else {
        this.container.classList.add('is-work');
        this.$phase.textContent = this.status === 'running' ? 'En curso · Trabajo' : 'Trabajo';
      }

      this.$display.textContent = formatTime(this.remainingMs / 1000);
      const restTxt = this.restSec > 0 ? ` · Pausa ${formatTime(this.restSec)}` : '';
      this.$series.textContent = `Serie ${this.currentSeries} / ${this.seriesTotal}${restTxt}`;

      const total = this._phaseDurationMs() || 1;
      const pct = this.status === 'finished' ? 100 : Math.max(0, Math.min(100, ((total - this.remainingMs) / total) * 100));
      this.$progress.style.width = `${pct}%`;

      if (this.status === 'running') {
        this.$toggle.textContent = '⏸ Pausar';
      } else if (this.status === 'paused') {
        this.$toggle.textContent = '▶ Reanudar';
      } else if (this.status === 'finished') {
        this.$toggle.textContent = '↺ Repetir';
      } else {
        this.$toggle.textContent = '▶ Iniciar';
      }
    }
  }

  window.BlockTimer = BlockTimer;
})();
