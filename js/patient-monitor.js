/* Read-only patient monitor; no controls that change the patient directly. */
(function (G) {
  'use strict';
  const CV1 = G.CV1 = G.CV1 || {};
  class PatientMonitor {
    constructor(engine, root) {
      this.engine = engine; this.root = root;
      root.innerHTML = `<div class="patient-head"><strong>Виртуальный пациент</strong><span class="patient-pill">Учебная модель</span></div>
        <div class="patient-visual" aria-hidden="true"><div class="patient-avatar"><div class="patient-face"></div><div class="patient-torso" id="patient-torso"></div></div><div class="patient-visual-label">Взрослый пациент · инвазивная ИВЛ (демо)</div></div>
        <div class="patient-vitals" aria-live="off">
          <div class="patient-vital oxygen"><small>SpO₂ · %</small><strong data-v="spo2">—</strong></div>
          <div class="patient-vital pulse"><small>ЧСС · /мин</small><strong data-v="hr">—</strong></div>
          <div class="patient-vital co2"><small>EtCO₂ · мм рт. ст.</small><strong data-v="etco2">—</strong></div>
          <div class="patient-vital"><small>АД · мм рт. ст.</small><strong data-v="bp">—</strong></div>
          <div class="patient-vital"><small>ЧДД · /мин</small><strong data-v="rr">—</strong></div>
        </div><div class="patient-state" data-v="state"></div>
        <p class="patient-disclaimer">Показатели и реакции демонстрационные. Состав измерений и точность датчиков требуют проверки. Не использовать для принятия клинических решений.</p>`;
      this.nodes = {};
      root.querySelectorAll('[data-v]').forEach(el => { this.nodes[el.dataset.v] = el; });
      this.torso = root.querySelector('#patient-torso');
      this.render();
    }
    render() {
      const p = this.engine.snapshot();
      for (const key of ['spo2','hr','etco2','rr','state']) this.nodes[key].textContent = p[key];
      this.nodes.bp.textContent = p.sbp + '/' + p.dbp;
      this.root.classList.toggle('patient-warning', p.spo2 < 92);
      const d = this.engine.device;
      this.torso.style.animationPlayState = d.power === 'vent' && !d.faults.disc ? 'running' : 'paused';
      const rate = Math.max(5, Math.min(35, p.rr));
      this.torso.style.animationDuration = (60 / rate).toFixed(2) + 's';
    }
  }
  CV1.PatientMonitor = PatientMonitor;
})(typeof window !== 'undefined' ? window : globalThis);
