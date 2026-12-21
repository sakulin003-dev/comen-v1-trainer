/* =========================================================================
   audio.js — звуковая сигнализация (Web Audio API)
   Высокий приоритет: «пи-пи-пи — пи-пи» (5 сигналов), средний: три сигнала,
   низкий: один сигнал. Громкость берётся из настройки тревоги (1–10).
   ========================================================================= */
(function (G) {
  'use strict';
  const CV1 = (G.CV1 = G.CV1 || {});

  const PATTERNS = {
    H: { offs: [0, 0.16, 0.32, 0.75, 0.91], period: 3.6, freq: 988 },
    M: { offs: [0, 0.22, 0.44],             period: 6.0, freq: 784 },
    L: { offs: [0],                          period: 12.0, freq: 659 },
  };

  class AlarmAudio {
    constructor() { this.ctx = null; this.enabled = true; this.nextT = 0; this.lastPri = null; }

    unlock() {
      if (!this.ctx) {
        const AC = G.AudioContext || G.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
    }

    beep(freq, when, dur, vol) {
      if (!this.ctx) return;
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'square'; o.frequency.value = freq;
      g.gain.setValueAtTime(0, when);
      g.gain.linearRampToValueAtTime(vol, when + 0.01);
      g.gain.setValueAtTime(vol, when + dur - 0.02);
      g.gain.linearRampToValueAtTime(0, when + dur);
      o.connect(g); g.connect(this.ctx.destination);
      o.start(when); o.stop(when + dur + 0.02);
    }

    /** Разовый сигнал (самопроверка, подтверждение) */
    chirp(freq) { if (this.ctx && this.enabled) this.beep(freq || 880, this.ctx.currentTime, 0.18, 0.06); }

    /** Вызывается каждый кадр. pri — 'H'|'M'|'L'|null, paused — звук приостановлен */
    tick(pri, paused, volume) {
      if (!this.ctx || !this.enabled) return;
      if (!pri || paused) { this.lastPri = null; return; }
      const now = this.ctx.currentTime;
      if (pri !== this.lastPri) { this.lastPri = pri; this.nextT = now; }
      if (now >= this.nextT - 0.05) {
        const p = PATTERNS[pri];
        const vol = 0.02 + (volume / 10) * 0.10;
        p.offs.forEach(o => this.beep(p.freq, Math.max(now, this.nextT) + o, 0.1, vol));
        this.nextT = Math.max(now, this.nextT) + p.period;
      }
    }
  }

  CV1.AlarmAudio = AlarmAudio;
})(typeof window !== 'undefined' ? window : globalThis);

