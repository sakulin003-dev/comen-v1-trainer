/* Боковые панели симулятора: модель пациента, неисправности, действия у кровати, журнал событий. */
(function (G) {
  'use strict';
  const CV1 = G.CV1;
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const TYPE_LABEL = { action: 'действие', alarm: 'тревога', sim: 'модель', bedside: 'у кровати', ui: 'экран', sys: 'система', power: 'питание' };

  class Panels {
    constructor(dev, patient) {
      this.dev = dev; this.patient = patient;
      this.cLung = $('#card-lung');
      this.cFaults = $('#card-faults');
      this.cBed = $('#card-bedside');
      this.cLog = $('#card-log');
      this.logDirty = true;
      this.build();
      dev.on('change', () => { this.sync(); });
      dev.on('log', () => { this.logDirty = true; });
      dev.on('reset', () => { this.logDirty = true; this.sync(); });
      this.sync();
      this.renderLog();
    }

    slider(id, label, min, max, step, unit) {
      return '<label class="srow" for="' + id + '"><span class="srow-l">' + label + '</span>' +
        '<input type="range" id="' + id + '" min="' + min + '" max="' + max + '" step="' + step + '">' +
        '<output id="' + id + '-o" data-unit="' + (unit || '') + '"></output></label>';
    }

    build() {
      const L = CV1.ENGINE.LUNGS;
      this.cLung.innerHTML =
        '<h3 class="card-h">Модель пациента</h3>' +
        '<label class="fld"><span>Профиль</span><select id="lung-preset">' +
        '<option value="clinical" disabled hidden>Клинический пациент</option>' + Object.keys(L).map(k => '<option value="' + k + '">' + esc(L[k].ru) + '</option>').join('') + '</select></label>' +
        this.slider('lung-C', 'Растяжимость C', 5, 120, 1, 'мл/смH₂O') +
        this.slider('lung-R', 'Сопротивление вдоха R', 2, 60, 1, 'смH₂O·с/л') +
        this.slider('lung-rate', 'Частота усилий', 0, 40, 1, '/мин') +
        this.slider('lung-drive', 'Сила усилий', 0, 15, 1, 'смH₂O') +
        this.slider('lung-leak', 'Утечка', 0, 10, 1, '') +
        '<div class="btn-row"><button class="btn-s" id="btn-cough" type="button">Кашель пациента</button></div>' +
        (this.patient ? '<details class="patient-trends gas-controls"><summary>Параметры газообмена (учебные)</summary>' +
          this.slider('gas-hb','Гемоглобин',6,18,.1,'г/дл') +
          this.slider('gas-shunt','Исходный шунт',2,60,1,'%') +
          this.slider('gas-perfusion','Перфузия ×',.5,1.5,.1,'') +
          this.slider('gas-metabolism','Метаболизм ×',.6,1.6,.1,'') +
          '<button class="btn-s" id="gas-reset" type="button">Вернуть параметры профиля</button></details>' : '');

      this.cFaults.innerHTML =
        '<h3 class="card-h">Неисправности и питание</h3>' +
        '<div class="toggles">' +
        this.toggle('f-disc', 'Разъединение контура') +
        this.toggle('f-kink', 'Перегиб / окклюзия трубки') +
        this.toggle('f-o2', 'Потеря подачи O₂') +
        this.toggle('f-ac', 'Внешнее питание (AC)') +
        '</div>' +
        this.slider('batt', 'Заряд батареи', 0, 100, 1, '%') +
        '<label class="fld"><span>Скорость разряда</span><select id="batt-accel">' +
        '<option value="1">Реальная (×1)</option><option value="30">Ускорено ×30</option><option value="150">Ускорено ×150</option><option value="600">Ускорено ×600</option></select></label>';

      this.cBed.innerHTML =
        '<h3 class="card-h">Действия у кровати</h3>' +
        '<p class="card-p">Учебные действия с виртуальным оборудованием. При отсутствии неисправности появится сообщение.</p>' +
        '<div class="bed-grid">' +
        '<button class="btn-s" data-bed="reconnect" type="button">Подсоединить контур</button>' +
        '<button class="btn-s" data-bed="unkink" type="button">Расправить трубку</button>' +
        '<button class="btn-s" data-bed="o2" type="button">Восстановить подачу O₂</button>' +
        '<button class="btn-s" data-bed="ac" type="button">Подключить сеть</button>' +
        '<button class="btn-s btn-wide" id="bed-bvm" data-bed="bvm" type="button" aria-pressed="false">Подготовить мешок Амбу</button>' +
        '</div><p id="bed-feedback" class="bed-feedback" role="status" aria-live="polite">Действий пока нет.</p>';

      this.cLog.innerHTML =
        '<div class="card-hrow"><h3 class="card-h">Журнал событий</h3><button class="btn-link" id="log-clear" type="button">Очистить</button></div>' +
        '<ol class="log" id="log-list" aria-live="off"></ol>';

      const d = this.dev;
      $('#lung-preset').addEventListener('change', e => d.setLungPreset(e.target.value));
      const bind = (id, fn) => {
        const el = $('#' + id);
        el.addEventListener('input', () => { fn(parseFloat(el.value)); this.out(id); });
      };
      bind('lung-C', v => { d.lung.C = v; });
      bind('lung-R', v => { d.lung.R = v; });
      bind('lung-rate', v => { d.lung.effortRate = v; });
      bind('lung-drive', v => { d.lung.drive = v; });
      bind('lung-leak', v => { d.lung.leak = v * 0.1; });
      bind('batt', v => { d.batt = v; });
      if(this.patient){
        for(const key of ['hb','shunt','perfusion','metabolism']){
          bind('gas-'+key,v=>{if(!document.body.classList.contains('guided-scenario'))this.patient.setGasParameter(key,v);});
        }
        $('#gas-reset').addEventListener('click',()=>{if(!document.body.classList.contains('guided-scenario'))this.patient.resetGasParameters();});
      }
      $('#lung-leak').addEventListener('change', e => d.addLog('sim', 'Утечка в контуре: ' + e.target.value + ' из 10'));
      $('#batt-accel').addEventListener('change', e => { d.battAccel = parseFloat(e.target.value); d.addLog('sim', 'Скорость разряда батареи ×' + e.target.value); });
      $('#btn-cough').addEventListener('click', () => d.startCough());

      const tog = (id, fn) => $('#' + id).addEventListener('click', () => fn());
      tog('f-disc', () => d.setFault('disc', !d.faults.disc));
      tog('f-kink', () => d.setFault('kink', !d.faults.kink));
      tog('f-o2', () => d.setFault('o2Lost', !d.faults.o2Lost));
      tog('f-ac', () => d.setAC(!d.ac));
      this.cBed.addEventListener('click', e => {
        const b = e.target.closest('[data-bed]');
        if (b) d.bedside(b.dataset.bed);
      });
      $('#log-clear').addEventListener('click', () => { if(document.body.classList.contains('guided-scenario'))return; d.logs.length = 0; this.logDirty = true; this.renderLog(); });
    }

    toggle(id, label) {
      return '<button class="tg" id="' + id + '" type="button" role="switch" aria-checked="false"><span class="tg-sw"></span><span class="tg-l">' + label + '</span></button>';
    }

    out(id) {
      const el = $('#' + id), o = $('#' + id + '-o'); if (!el || !o) return;
      const u = o.dataset.unit;
      o.textContent = el.value + (u ? ' ' + u : '');
    }

    setSlider(id, v) {
      const el = $('#' + id);
      if (document.activeElement !== el) el.value = v;
      this.out(id);
    }

    sync() {
      const d = this.dev;
      const sel = $('#lung-preset'); if (document.activeElement !== sel) sel.value = d.clinicalCase ? 'clinical' : d.lungPreset;
      this.setSlider('lung-C', d.lung.C);
      this.setSlider('lung-R', d.lung.R);
      this.setSlider('lung-rate', d.lung.effortRate);
      this.setSlider('lung-drive', d.lung.drive);
      this.setSlider('lung-leak', Math.round(d.lung.leak * 10));
      this.setSlider('batt', Math.round(d.batt));
      if(this.patient){const g=this.patient.gasSettings();for(const key of Object.keys(g))this.setSlider('gas-'+key,g[key]);}
      const ba = $('#batt-accel'); if (document.activeElement !== ba) ba.value = String(d.battAccel);
      const set = (id, on) => { const el = $('#' + id); el.setAttribute('aria-checked', on ? 'true' : 'false'); el.classList.toggle('is-on', !!on); };
      set('f-disc', d.faults.disc); set('f-kink', d.faults.kink); set('f-o2', d.faults.o2Lost);
      set('f-ac', d.ac);
      const bv = $('#bed-bvm'); bv.setAttribute('aria-pressed', d.bvm ? 'true' : 'false'); bv.classList.toggle('is-on', !!d.bvm);
      bv.textContent = d.bvm ? 'Мешок Амбу: готов (убрать)' : 'Подготовить мешок Амбу';
      const status = $('#bed-feedback'), last = d.lastBedside;
      const message = last ? last.msg : 'Действий пока нет.';
      if (status.textContent !== message) status.textContent = message;
      status.dataset.kind = last ? (last.changed ? 'changed' : 'unchanged') : '';
    }

    renderLog() {
      const list = $('#log-list');
      const items = this.dev.logs.slice(0, 40);
      if (!items.length) { list.innerHTML = '<li class="log-empty">Событий пока нет</li>'; return; }
      list.innerHTML = items.map(e =>
        '<li class="lg-' + esc(e.type) + '"><span class="lg-t">' + esc(e.ts) + '</span><span class="lg-k">' + esc(TYPE_LABEL[e.type] || e.type) + '</span><span class="lg-x">' + esc(e.text) + '</span></li>'
      ).join('');
    }

    /* вызывается из основного цикла */
    frame() {
      if (this.logDirty) { this.logDirty = false; this.renderLog(); }
      // батарея меняется непрерывно: обновляем ползунок без полной перерисовки
      const d = this.dev;
      const b = $('#batt'); if (b && document.activeElement !== b) { b.value = Math.round(d.batt); this.out('batt'); }
    }
  }

  CV1.Panels = Panels;
})(window);

