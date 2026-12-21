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
        <details class="patient-trends clinical-summary" hidden><summary>Исходная клиническая карта</summary><div data-clinical="card"></div></details>
        <section class="capno-panel" aria-label="Учебная капнография">
          <div class="capno-head"><strong>Капнограмма</strong><small>CO₂ · мм рт. ст. · 20 с</small></div>
          <div class="capno-screen"><canvas data-chart="capno" height="96" aria-label="Учебная кривая CO₂ дыхательного цикла"></canvas><div class="capno-empty" data-v="capno-empty">Нет данных</div></div>
          <div class="capno-footer"><span>−20 с</span><span>сейчас</span></div>
        </section>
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
            <div><small>Анатомич. / альвеолярн., мл</small><strong data-v="vdParts">—</strong></div>
            <div><small>PAO₂ (альвеол.), мм рт. ст.</small><strong data-v="paO2">—</strong></div>
            <div><small>Показатель PaO₂/FiO₂, мм рт. ст.</small><strong data-v="pf">—</strong></div>
            <div><small>Модельный шунт, %</small><strong data-v="shunt">—</strong></div>
            <div><small>Запас O₂: условн. ФОЕ, л</small><strong data-v="frc">—</strong></div>
            <div><small>Hb, г/дл</small><strong data-v="hb">—</strong></div>
            <div><small>Сердечный выброс (задан), л/мин</small><strong data-v="q">—</strong></div>
            <div><small>CaO₂, мл/дл</small><strong data-v="cao2">—</strong></div>
            <div><small>SvO₂ (расчёт), %</small><strong data-v="svo2">—</strong></div>
            <div><small>DO₂, мл/мин</small><strong data-v="do2">—</strong></div>
            <div><small>VO₂, мл/мин</small><strong data-v="vo2">—</strong></div>
            <div><small>Продукция / выведение CO₂, мл/мин</small><strong data-v="co2balance">—</strong></div>
            <div><small>R вдоха / выдоха, смH₂O·с/л</small><strong data-v="resistance">—</strong></div>
            <div><small>τ вдоха / выдоха, с</small><strong data-v="tau">—</strong></div>
            <div><small>ΔP после паузы на вдохе, смH₂O</small><strong data-v="dp">—</strong></div>
            <div><small>PEEPi после паузы на выдохе, смH₂O</small><strong data-v="peepi">—</strong></div>
          </div><p class="patient-disclaimer">Расчётные внутренние переменные модели, не лабораторный анализ. Шунт, объём газового запаса и перфузия условные.</p>
        </details>
        <details class="patient-trends patient-abg"><summary>Газы крови · учебный анализ</summary>
          <button type="button" class="btn-s abg-button" data-abg="sample">Получить анализ газов крови (модель)</button>
          <div class="abg-results" data-abg="results" role="status">Начните вентиляцию, затем получите учебный результат.</div>
          <p class="patient-disclaimer">Снимок состояния в момент взятия. HCO₃⁻ задан профилем; pH расчётный. Без метаболической и почечной компенсации.</p>
        </details>
        <p class="patient-disclaimer">Показатели и реакции демонстрационные. Состав измерений и точность датчиков требуют проверки. Не использовать для принятия клинических решений.</p>`;
      this.clinicalSummary=root.querySelector(".clinical-summary");
      this.clinicalCard=root.querySelector("[data-clinical]");this.caseId=undefined;
      this.nodes = {};
      root.querySelectorAll('[data-v]').forEach(el => { this.nodes[el.dataset.v] = el; });
      this.torso = root.querySelector('#patient-torso');
      this.trends = root.querySelector('.patient-trends');
      this.abgButton=root.querySelector('[data-abg="sample"]');
      this.abgResults=root.querySelector('[data-abg="results"]');this.lastABG=undefined;this.lastActive=null;
      this.abgButton.addEventListener('click',()=>{this.engine.sampleBloodGas();this.render();});
      this.charts = Object.fromEntries([...root.querySelectorAll('[data-chart]')].map(el=>[el.dataset.chart,el]));
      this.trends.addEventListener('toggle',()=>this.render());
      this.render();
    }
    render() {
      const p = this.engine.snapshot();
      for (const key of ['spo2','hr','etco2','rr','state','profile','pao2','paco2','va','mv','vd','shunt','dp','peepi','paO2','pf','frc','hb','q','cao2','svo2','do2','vo2']) this.nodes[key].textContent = p[key] ?? '—';
      this.nodes['co2-signal'].textContent = p.etco2 === null ? 'Нет сигнала' : 'Выдох зарегистрирован';
      this.nodes.vdParts.textContent=p.vdAnatomic+' / '+p.vdAlveolar;
      this.nodes.co2balance.textContent=p.vco2+' / '+p.co2Elim;
      this.nodes.resistance.textContent = p.rinsp + ' / ' + p.rexp;
      this.nodes.tau.textContent = p.tauIn + ' / ' + p.tauEx;
      this.nodes.bp.textContent = p.sbp + '/' + p.dbp;
      this.root.classList.toggle('patient-warning', p.spo2 < 92);
      const d = this.engine.device;
      if(this.caseId!==p.caseId){
        this.caseId=p.caseId;const c=d.clinicalCase;
        this.clinicalSummary.hidden=!c;this.clinicalSummary.open=false;
        if(c&&CV1.ClinicalHTML){
          const h=CV1.ClinicalHTML;
          this.clinicalCard.innerHTML='<p class="clinical-demographic">'+h.demographic(c)+'</p>'+h.initialHTML(c)+h.details(c);
          const story=document.createElement('p');story.textContent=c.history;this.clinicalCard.prepend(story);
        }else this.clinicalCard.replaceChildren();
      }
      this.nodes['patient-type'].textContent = (d.patient.ptype === 'adult' ? 'Взрослый' : d.patient.ptype === 'pediatric' ? 'Ребёнок' : 'Младенец') + ' · IBW ' + d.patient.ibw + ' кг';
      this.nodes.power.textContent = d.ac ? 'Питание: сеть' : 'Питание: батарея';
      this.nodes.circuit.textContent = d.faults.disc ? 'Контур: разъединён' : d.faults.kink ? 'Контур: окклюзия' : d.lung.leak>0 ? 'Контур: утечка' : 'Контур: соединён';
      this.nodes.oxygen.textContent = d.faults.o2Lost ? 'O₂: подача нарушена' : 'O₂: подача доступна';
      this.nodes.reserve.textContent = d.bvm ? 'Мешок Амбу: резерв готов' : 'Мешок Амбу: не подготовлен';
      this.torso.style.animationPlayState = p.rr > 0 ? 'running' : 'paused';
      const rate = Math.max(5, Math.min(35, p.rr));
      this.torso.style.animationDuration = (60 / rate).toFixed(2) + 's';
      this.drawCapno();
      this.renderABG(p);
      if(this.trends.open) {
        this.draw('spo2', '#55dfb2');
        this.draw('etco2', '#8ed5ff');
        this.draw('paco2', '#f7ce70');
      }
    }
    renderABG(p){
      const samples=this.engine.samples,latest=samples.at(-1),previous=samples.at(-2);
      this.abgButton.disabled=!p.active;
      if(latest===this.lastABG&&p.active===this.lastActive)return;
      this.lastABG=latest;this.lastActive=p.active;
      this.abgResults.replaceChildren();
      if(!latest){this.abgResults.textContent=p.active?'Результатов пока нет.':'Начните вентиляцию, затем получите учебный результат.';return;}
      const stamp=t=>Math.floor(t/60)+':'+String(t%60).padStart(2,'0');
      const info=document.createElement('p');info.className='abg-info';info.textContent=latest.profile+' · '+latest.mode;this.abgResults.append(info);
      const table=document.createElement('table');table.className='abg-table';
      const head=document.createElement('thead');const hdr=document.createElement('tr');
      for(const x of ['Показатель',previous?'Пред. '+stamp(previous.time):'Пред.',stamp(latest.time)]){const th=document.createElement('th');th.textContent=x;hdr.append(th);}head.append(hdr);table.append(head);
      const body=document.createElement('tbody');
      for(const [key,label,digits] of [['ph','pH',2],['paco2','PaCO₂, мм рт. ст.',0],['pao2','PaO₂, мм рт. ст.',0],['hco3','HCO₃⁻, ммоль/л',1],['sao2','SaO₂, %',1],['fio2','FiO₂, %',1],['pf','PaO₂/FiO₂',0],['hb','Hb, г/дл',1],['cao2','CaO₂, мл/дл',1]]){
        const tr=document.createElement('tr'),th=document.createElement('th');th.scope='row';th.textContent=label;tr.append(th);
        for(const a of [previous,latest]){const td=document.createElement('td');td.textContent=Number.isFinite(a?.[key])?a[key].toFixed(digits):'—';tr.append(td);}
        body.append(tr);
      }
      table.append(body);this.abgResults.append(table);
    }
    drawCapno(){
      const canvas=this.charts.capno,w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;
      const ratio=Math.min(window.devicePixelRatio||1,2);
      if(canvas.width!==Math.round(w*ratio)||canvas.height!==Math.round(h*ratio)){canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);}
      const ctx=canvas.getContext('2d');if(!ctx)return;
      ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,w,h);
      const data=this.engine.capnogram,values=data.map(a=>a.co2).filter(Number.isFinite),limit=Math.max(60,Math.ceil(Math.max(0,...values)/20)*20);
      const left=23,right=w-5,top=10,bottom=h-8;
      const y=v=>bottom-(bottom-top)*Math.min(1,v/limit);
      ctx.strokeStyle='#344e60';ctx.fillStyle='#92adbe';ctx.font='10px sans-serif';ctx.lineWidth=1;
      for(const v of [0,limit/2,limit]){ctx.beginPath();ctx.moveTo(left,y(v));ctx.lineTo(right,y(v));ctx.stroke();ctx.fillText(String(v),2,y(v)+3);}
      const last=data.at(-1)?.t??0,x=t=>left+(right-left)*Math.max(0,1-(last-t)/20);
      ctx.beginPath();ctx.strokeStyle='#8ed5ff';ctx.lineWidth=1.8;
      let drawing=false;
      for(const a of data){if(!Number.isFinite(a.co2)){drawing=false;continue;}if(!drawing){ctx.moveTo(x(a.t),y(a.co2));drawing=true;}else ctx.lineTo(x(a.t),y(a.co2));}
      ctx.stroke();
      this.nodes['capno-empty'].textContent=this.engine.waveValue===null?'Нет актуального сигнала':'';
      this.nodes['capno-empty'].hidden=this.engine.waveValue!==null;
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

