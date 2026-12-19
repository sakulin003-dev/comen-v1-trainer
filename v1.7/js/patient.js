/* Patient Engine 0.3 — deterministic, deliberately simplified EDUCATIONAL model.
   Not a clinical prediction engine; values must be validated by an expert. */
(function (G) {
  'use strict';
  const CV1 = G.CV1 = G.CV1 || {};
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const approach = (v, target, dt, tau) => v + (target - v) * (1 - Math.exp(-dt / tau));
  class PatientEngine {
    constructor(device) {
      this.device = device;
      this.reset();
      device.on('reset', () => this.reset());
    }
    reset() {
      this.elapsed = 0;
      this.vitals = { spo2: 97, hr: 82, sbp: 122, dbp: 76, etco2: 38, rr: 14 };
      this.state = 'Ожидание вентиляции';
      this.history = [];
      this.historyClock = 0;
    }
    step(dt) {
      if (!(dt > 0) || !Number.isFinite(dt)) return;
      dt = Math.min(dt, 0.25);
      const d = this.device, v = this.vitals;
      const ventilating = d.power === 'vent';
      const disconnected = !!d.faults.disc;
      const obstructed = !!d.faults.kink;
      const oxygenLost = !!d.faults.o2Lost;
      const vt = Math.max(0, d.mon.tve == null ? 0 : d.mon.tve);
      const rr = Math.max(0, d.mon.ftotal == null ? 0 : d.mon.ftotal);
      const effective = ventilating && !disconnected && !obstructed && vt >= 150 && rr >= 4;
      // Educational targets chosen to make trends visible; not physiological equations.
      const targetSpo2 = !ventilating ? 95 : disconnected ? 82 : oxygenLost ? 87 : obstructed ? 89 : effective ? clamp(92 + (d.fio2 - 21) * 0.12, 92, 99) : 91;
      const targetEtco2 = !ventilating ? 43 : disconnected ? 58 : obstructed ? 54 : effective ? clamp(44 - ((vt * rr / 1000) - 6) * 1.5, 28, 52) : 51;
      const targetHr = targetSpo2 < 90 ? 112 : targetSpo2 < 94 ? 96 : 82;
      const targetRr = ventilating ? (rr || (disconnected ? 0 : 12)) : 14;
      v.spo2 = approach(v.spo2, targetSpo2, dt, 12);
      v.etco2 = approach(v.etco2, targetEtco2, dt, 18);
      v.hr = approach(v.hr, targetHr, dt, 16);
      v.rr = approach(v.rr, targetRr, dt, 5);
      v.sbp = approach(v.sbp, v.spo2 < 88 ? 106 : 122, dt, 25);
      v.dbp = approach(v.dbp, v.spo2 < 88 ? 67 : 76, dt, 25);
      this.state = !ventilating ? 'Аппарат не в режиме вентиляции' : disconnected ? 'Разъединение контура' : obstructed ? 'Повышенное сопротивление' : oxygenLost ? 'Проблема подачи кислорода' : 'Вентиляция выполняется';
      this.elapsed += dt;
      this.historyClock += dt;
      if (this.historyClock >= 1) {
        this.historyClock %= 1;
        this.history.push({ t: this.elapsed, spo2: v.spo2, etco2: v.etco2 });
        if (this.history.length > 120) this.history.shift();
      }
    }
    snapshot() {
      const v = this.vitals;
      return { spo2: Math.round(v.spo2), hr: Math.round(v.hr), sbp: Math.round(v.sbp), dbp: Math.round(v.dbp), etco2: Math.round(v.etco2), rr: Math.round(v.rr), state: this.state };
    }
  }
  CV1.PatientEngine = PatientEngine;
})(typeof window !== 'undefined' ? window : globalThis);

