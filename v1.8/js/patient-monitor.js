/* Read-only patient monitor; no controls that change the patient directly. */
(function (G) {
  'use strict';
  const CV1 = G.CV1 = G.CV1 || {};
  class PatientMonitor {
    constructor(engine, root) {
      this.engine = engine; this.root = root;
      root.innerHTML = `<div class="patient-head"><strong>Виртуальный пациент</strong><span class="patient-pill">Учебная модель</span></div>
        <div class="patient-visual" aria-hidden="true"><div class="patient-avatar"><div class="patient-face"></div><div class="patient-torso" id="patient-torso"></div></div><div class="patient-visual-label"><span data-v="profile">—</span><br><span data-v="patient-type">—</span></div></div>
        <div class="patient-vitals" aria-live="off">
          <div class="patient-vital oxygen"><small>SpO₂ · %</small><strong data-v="spo2">—</strong></div>
          <div class="patient-vital pulse"><small>ЧСС · /мин</small><strong data-v="hr">—</strong></div>
          <div class="patient-vital co2"><small>EtCO₂ · мм рт. ст.</small><strong data-v="etco2">—</strong><small data-v="co2-signal"></small></div>
          <div class="patient-vital"><small>АД · мм рт. ст.</small><strong data-v="bp">—</strong></div>
          <div class="patient-vital"><small>ЧДД · /мин</small><strong data-v="rr">—</strong></div>
        </div><div class="patient-state" data-v="state"></div>
        <div class="patient-context" aria-live="off"><span data-v="power"></span><span data-v="circuit"></span><span data-v="oxygen"></span><span data-v="reserve"></span></div>
        <details class="patient-trends"><summary>Динамика показателей · 120 с модели</summary>
          <div class="patient-trend"><div class="patient-trend-label"><span>SpO₂, %</span><span data-v="spo2-range">—</span></div><canvas data-chart="spo2" height="58" aria-label="График SpO₂ за последние 120 секунд модели"></canvas></div>
          <div class="patient-trend"><div class="patient-trend-label"><span>EtCO₂, мм рт. ст.</span><span data-v="etco2-range">—</span></div><canvas data-chart="etco2" height="58" aria-label="График EtCO₂ за последние 120 секунд модели"></canvas></div>
          <div class="patient-trend"><div class="patient-trend-label"><span>PaCO₂ (модель), мм рт. ст.</span><span data-v="paco2-range">—</span></div><canvas data-chart="paco2" height="58" aria-label="График расчётного PaCO₂ за последние 120 секунд модели"></canvas></div>
        </details>
        <details class="patient-trends patient-phys"><summary>Физиология модели (не измерения аппарата)</summary>
          <div class="phys-grid">
            <div><small>PaO₂, мм рт. ст.</small><strong data-v="pao2">—</strong></div>
            <div><small>PaCO₂, мм рт. ст.</small><strong data-v="paco2">—</strong></div>
            <div><small>Альвеолярная вентиляция, л/мин</small><strong data-v="va">—</strong></div>
            <div><small>Минутная вентиляция, л/мин</small><strong data-v="mv">—</strong></div>
            <div><small>Мёртвое пространство, мл</small><strong data-v="vd">—</strong></div>
            <div><small>Модельный шунт, %</small><strong data-v="shunt">—</strong></div>
            <div><small>R вдоха / выдоха, смH₂O·с/л</small><strong data-v="resistance">—</strong></div>
            <div><small>τ вдоха / выдоха, с</small><strong data-v="tau">—</strong></div>
            <div><small>ΔP после паузы на вдохе, смH₂O</small><strong data-v="dp">—</strong></div>
            <div><small>PEEPi после паузы на выдохе, смH₂O</small><strong data-v="peepi">—</strong></div>
          </div><p class="patient-disclaimer">Расчётные внутренние переменные модели, не лабораторный анализ. Шунт и динамические коэффициенты условные.</p>
        </details>
        <p class="patient-disclaimer">Показатели и реакции демонстрационные. Состав измерений и точность датчиков требуют проверки. Не использовать для принятия клинических решений.</p>`;
      this.nodes = {};
      root.querySelectorAll('[data-v]').forEach(el => { this.nodes[el.dataset.v] = el; });
      this.torso = root.querySelector('#patient-torso');
      this.trends = root.querySelector('.patient-trends');
      this.charts = Object.fromEntries([...root.querySelectorAll('[data-chart]')].map(el=>[el.dataset.chart,el]));
      this.trends.addEventListener('toggle',()=>this.render());
      this.render();
    }
    render() {
      const p = this.engine.snapshot();
      for (const key of ['spo2','hr','etco2','rr','state','profile','pao2','paco2','va','mv','vd','shunt','dp','peepi']) this.nodes[key].textContent = p[key] ?? '—';
      this.nodes['co2-signal'].textContent = p.etco2 === null ? 'Нет сигнала' : 'Выдох зарегистрирован';
      this.nodes.resistance.textContent = p.rinsp + ' / ' + p.rexp;
      this.nodes.tau.textContent = p.tauIn + ' / ' + p.tauEx;
      this.nodes.bp.textContent = p.sbp + '/' + p.dbp;
      this.root.classList.toggle('patient-warning', p.spo2 < 92);
      const d = this.engine.device;
      this.nodes['patient-type'].textContent = (d.patient.ptype === 'adult' ? 'Взрослый' : d.patient.ptype === 'pediatric' ? 'Ребёнок' : 'Младенец') + ' · IBW ' + d.patient.ibw + ' кг';
      this.nodes.power.textContent = d.ac ? 'Питание: сеть' : 'Питание: батарея';
      this.nodes.circuit.textContent = d.faults.disc ? 'Контур: разъединён' : d.faults.kink ? 'Контур: окклюзия' : d.lung.leak>0 ? 'Контур: утечка' : 'Контур: соединён';
      this.nodes.oxygen.textContent = d.faults.o2Lost ? 'O₂: подача нарушена' : 'O₂: подача доступна';
      this.nodes.reserve.textContent = d.bvm ? 'Мешок Амбу: резерв готов' : 'Мешок Амбу: не подготовлен';
      this.torso.style.animationPlayState = p.rr > 0 ? 'running' : 'paused';
      const rate = Math.max(5, Math.min(35, p.rr));
      this.torso.style.animationDuration = (60 / rate).toFixed(2) + 's';
      if(this.trends.open) {
        this.draw('spo2', '#55dfb2');
        this.draw('etco2', '#8ed5ff');
        this.draw('paco2', '#f7ce70');
      }
    }
    draw(key,color) {
      const canvas=this.charts[key],w=canvas.clientWidth,h=canvas.clientHeight;
      if(!w||!h)return;
      const ratio=Math.min(window.devicePixelRatio||1,2);
      if(canvas.width!==Math.round(w*ratio)||canvas.height!==Math.round(h*ratio)){
        canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
      }
      const ctx=canvas.getContext('2d');if(!ctx)return;
      ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,w,h);
      const data=this.engine.history, values=data.map(x=>x[key]).filter(Number.isFinite);
      if(!values.length){this.nodes[key+'-range'].textContent='Ожидание данных';return;}
      const min=Math.floor(Math.min(...values)),max=Math.ceil(Math.max(...values)),span=Math.max(2,max-min);
      this.nodes[key+'-range'].textContent=min+'–'+max+' · автошкала';
      const last=data.at(-1).t,x=t=>4+(w-8)*Math.max(0,1-(last-t)/120),y=v=>h-5-(h-10)*(v-min)/span;
      ctx.strokeStyle='rgba(153,177,192,0.24)';ctx.lineWidth=1;ctx.beginPath();
      for(const row of [5,h/2,h-5]){ctx.moveTo(4,row);ctx.lineTo(w-4,row);}ctx.stroke();
      ctx.strokeStyle=color;ctx.fillStyle=color;ctx.lineWidth=2;ctx.beginPath();
      let drawing=false;
      data.forEach(v=>{if(!Number.isFinite(v[key])){drawing=false;return;}if(!drawing){ctx.moveTo(x(v.t),y(v[key]));drawing=true;}else ctx.lineTo(x(v.t),y(v[key]));});ctx.stroke();
      const p=data.at(-1);if(Number.isFinite(p[key])){ctx.beginPath();ctx.arc(x(p.t),y(p[key]),2.5,0,Math.PI*2);ctx.fill();}
    }
  }
  CV1.PatientMonitor = PatientMonitor;
})(typeof window !== 'undefined' ? window : globalThis);

