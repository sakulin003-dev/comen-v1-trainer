/* =========================================================================
   screen.js — экран и органы управления аппарата COMEN V1
   Экран рисуется в фиксированных координатах 880×600 и масштабируется
   стилями (см. app.js → fitDevice).
   ========================================================================= */
(function (G) {
  'use strict';
  const CV1 = (G.CV1 = G.CV1 || {});
  const D = CV1.DATA, E = CV1.ENGINE;
  const { PARAMS, MODES, ALARMS, PRI } = D;
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  const MON_CELLS = [
    ['ppeak', 'Ppeak', 'смH₂O'], ['pmean', 'Pmean', 'смH₂O'],
    ['peep', 'PEEP', 'смH₂O'],   ['fio2', 'FiO₂', '%'],
    ['tve', 'TVe', 'мл'],        ['tvi', 'TVi', 'мл'],
    ['mve', 'MVe', 'л/мин'],     ['ftotal', 'ftotal', '/мин'],
    ['cdyn', 'Cdyn', 'мл/смH₂O'], ['tite', 'Ti : Te', 'с'],
    ['cstat', 'Cstat', 'мл/смH₂O'], ['peepi', 'PEEPi', 'смH₂O'],
  ];
  // какие тревоги подсвечивают соответствующий показатель
  const MON_ALARMS = {
    ppeak: ['PAW_HIGH', 'PAW_LOW'], peep: ['PEEP_HIGH', 'PEEP_LOW'], fio2: ['FIO2_HIGH', 'FIO2_LOW', 'O2_SUPPLY'],
    tve: ['TVE_HIGH', 'TVE_LOW', 'TV_NOT_REACHED'], mve: ['MV_HIGH', 'MV_LOW'], ftotal: ['FTOT_HIGH', 'FTOT_LOW', 'APNEA'],
  };

  const LIMIT_DEFS = [
    { key: 'pawHigh', label: 'Paw ↑', ru: 'Давление, верхний предел', unit: 'смH₂O', min: 5, max: 80, step: 1 },
    { key: 'pawLow',  label: 'Paw ↓', ru: 'Давление, нижний предел',  unit: 'смH₂O', min: 0, max: 60, step: 1, off: true },
    { key: 'tveHigh', label: 'TVe ↑', ru: 'Выдыхаемый ДО, верхний',   unit: 'мл', min: 20, max: 4400, stepFn: v => (v < 100 ? 5 : v < 1000 ? 10 : 50), off: true },
    { key: 'tveLow',  label: 'TVe ↓', ru: 'Выдыхаемый ДО, нижний',    unit: 'мл', min: 20, max: 2200, stepFn: v => (v < 100 ? 5 : v < 1000 ? 10 : 50), off: true },
    { key: 'mvHigh',  label: 'MV ↑',  ru: 'Минутная вентиляция, верхний', unit: 'л/мин', min: 0.1, max: 60, step: 0.1, dec: 1 },
    { key: 'mvLow',   label: 'MV ↓',  ru: 'Минутная вентиляция, нижний',  unit: 'л/мин', min: 0.1, max: 60, step: 0.1, dec: 1 },
    { key: 'ftotHigh', label: 'ftotal ↑', ru: 'Общая частота, верхний', unit: '/мин', min: 1, max: 160, step: 1 },
    { key: 'ftotLow', label: 'ftotal ↓', ru: 'Общая частота, нижний',   unit: '/мин', min: 1, max: 160, step: 1, off: true },
    { key: 'tapnea',  label: 'Tapnea', ru: 'Время апноэ',              unit: 'с', min: 5, max: 60, step: 1 },
  ];

  /* Обновление HTML без пересоздания узлов, если изменились только числа внутри <span class="cd">.
     Это нужно, чтобы кнопки не заменялись между нажатием и отпусканием мыши. */
  function putLive(el, html) {
    if (!el) return;
    const re = /(<span class="cd">)([^<]*)(<\/span>)/g;
    const sig = html.replace(re, '$1$3');
    if (el._sig === sig) {
      const vals = []; html.replace(re, (m, a, v) => { vals.push(v); return m; });
      const spans = el.querySelectorAll('.cd');
      vals.forEach((v, k) => { if (spans[k] && spans[k].textContent !== v) spans[k].textContent = v; });
    } else { el.innerHTML = html; el._sig = sig; }
  }
  const cd = v => '<span class="cd">' + v + '</span>';

  class Screen {
    constructor(dev, audio) {
      this.dev = dev; this.audio = audio;
      this.main = $('#scr-main'); this.dlgLayer = $('#scr-dialog'); this.toastEl = $('#scr-toast');
      this.screenEl = $('#screen'); this.lamp = $('#lamp'); this.lockLed = $('#lock-led'); this.knobMark = $('#knob-mark');
      this.view = null; this.dlg = null; this.focus = 0; this.holding = null; this.frozen = null;
      this.knobAngle = 0; this.monT = 0; this.lastRenderT = 0; this.scales = { paw: 30, flow: 60, vol: 500 };
      this.limitMem = {};
      this.bind();
      dev.on('change', () => this.onChange());
      dev.on('startvent', () => { this.closeDialog(); this.frozen = null; });
      dev.on('reset', () => { this.closeDialog(); this.frozen = null; this.view = null; this.focus = 0; });
      dev.on('forceoff', () => { this.closeDialog(); });
      this.onChange();
    }

    /* ---------- события ---------- */
    bind() {
      const root = $('#device');
      root.addEventListener('click', e => {
        const t = e.target.closest('[data-act]');
        if (t && !t.disabled) { this.audio.unlock(); this.act(t.dataset.act, t); }
        const k = e.target.closest('[data-knob]');
        if (k) { this.audio.unlock(); this.knob(parseInt(k.dataset.knob, 10)); }
        const hk = e.target.closest('[data-hard]');
        if (hk && e.detail === 0) { this.audio.unlock(); this.hardDown(hk.dataset.hard); this.hardUp(hk.dataset.hard); }
      });
      root.addEventListener('pointerdown', e => {
        const h = e.target.closest('[data-hold]');
        if (h && !h.disabled) { this.audio.unlock(); this.holdStart(h.dataset.hold); return; }
        const hk = e.target.closest('[data-hard]');
        if (hk) { this.audio.unlock(); this.hardDown(hk.dataset.hard); }
      });
      const up = e => {
        if (this.holding) this.holdEnd();
        const hk = e.target.closest ? e.target.closest('[data-hard]') : null;
        if (this.hardActive) this.hardUp(this.hardActive);
      };
      root.addEventListener('pointerup', up);
      root.addEventListener('pointercancel', up);
      G.addEventListener('pointerup', () => { if (this.holding) this.holdEnd(); if (this.hardActive) this.hardUp(this.hardActive); });
      const knob = $('#knob');
      knob.addEventListener('wheel', e => { e.preventDefault(); this.knob(e.deltaY > 0 ? 1 : -1); }, { passive: false });
      knob.addEventListener('click', () => { this.audio.unlock(); this.knob(0); });
      knob.addEventListener('keydown', e => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') this.knob(-1);
        else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') this.knob(1);
        else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.knob(0); }
      });
    }

    toast(text, ms) {
      this.toastEl.textContent = text; this.toastEl.hidden = false;
      clearTimeout(this._tt);
      this._tt = setTimeout(() => { this.toastEl.hidden = true; }, ms || 2600);
    }

    /* ---------- аппаратные кнопки ---------- */
    hardDown(k) {
      const d = this.dev;
      this.hardActive = k; this.hardT0 = performance.now();
      if (k === 'manual') {
        if (d.power !== 'vent') { this.toast('Ручной вдох недоступен: аппарат не вентилирует'); return; }
        const r = d.inspHoldDown(); if (!r.ok) this.toast(r.msg);
      }
    }
    hardUp(k) {
      const d = this.dev, held = performance.now() - this.hardT0;
      this.hardActive = null;
      if (k === 'manual') { if (d.power === 'vent') d.inspHoldUp(); return; }
      if (k === 'power') {
        if (d.power === 'off') {
          if (d.powerPress()) { this.audio.chirp(880); } else this.toast('Нет питания: подключите сеть AC или установите батарею');
        } else if (d.power === 'booting') { /* игнорируем */ }
        else if (d.power === 'vent') {
          this.confirm('Режим ожидания', 'Вентиляция будет остановлена. Убедитесь, что пациенту обеспечена альтернативная вентиляция (мешок Амбу). Перейти в Standby?', () => d.enterStandby(), 'Перейти в Standby');
        } else if (d.power === 'standby') {
          if (held >= 1200) this.confirm('Power Off?', 'Выключить аппарат?', () => d.powerOff(), 'Выключить');
          else this.toast('Для выключения нажмите и удерживайте кнопку Power/Standby');
        }
        return;
      }
      if (k === 'lock') { d.toggleLock(); return; }
      if (k === 'mute') { if (!d.toggleAudioPause()) this.toast('Аппарат выключен'); return; }
      if (k === 'o2') {
        if (d.power !== 'vent') { this.toast('Обогащение O₂ недоступно в режиме ожидания'); return; }
        if (d.suction && d.suction.stage === 'pre') { d.suctionDisconnect(); return; }
        if (d.suction && d.suction.stage === 'disc') { d.suctionReconnect(); return; }
        const r = d.o2Enrich(this.o2Dur || 120); if (r.msg) this.toast(r.msg);
      }
    }

    /* ---------- ручка ---------- */
    knob(dir) {
      this.knobAngle += dir * 24; this.knobMark.style.transform = 'rotate(' + this.knobAngle + 'deg)';
      const d = this.dev;
      if (d.power === 'off' || d.power === 'booting') return;
      if (d.lock) { this.toast('Экран заблокирован: ручка не работает'); return; }
      const dlg = this.dlg;
      if (dlg) {
        if (dlg.key === 'param') { if (dir) this.paramStep(dir); else this.act('param-ok'); return; }
        if (dlg.key === 'confirm') { if (!dir) this.act('confirm-yes'); return; }
        if (dlg.key === 'mode') {
          const keys = Object.keys(MODES);
          if (dir) { const i = keys.indexOf(dlg.state.sel); dlg.state.sel = keys[clamp(i + dir, 0, keys.length - 1)]; this.renderDialog(); }
          else this.act('mode-ok');
          return;
        }
        return;
      }
      if (d.power === 'vent') {
        const keys = this.paramKeys();
        if (dir) { this.focus = clamp(this.focus + dir, 0, keys.length - 1); this.renderParams(); }
        else this.act('param:' + keys[this.focus]);
      }
    }
    paramKeys() { return MODES[this.dev.mode].params; }

    /* ---------- действия экрана ---------- */
    act(a, el) {
      const d = this.dev;
      const hard = ['close'];
      if (d.lock && !hard.includes(a)) { this.toast('Экран заблокирован. Нажмите Screen Lock'); return; }
      const [name, ...rest] = a.split(':');
      switch (name) {
        case 'close': this.closeDialog(); break;
        case 'quick': this.openDialog('quick', {}); break;
        case 'quickgo': this.closeDialog(); d.startQuick(rest[0]); break;
        case 'newpatient': this.openDialog('newpatient', { sex: 'm', height: 175, ibw: E.ibwFor('m', 175), ptype: null, mode: 'P-A/C', ibwManual: false }); break;
        case 'np': this.npAct(rest); break;
        case 'lastpatient': if (!d.last) this.toast('Нет данных предыдущего пациента'); else d.startLast(); break;
        case 'syscheck': d.startCheck('sys'); break;
        case 'circuit': d.startCheck('circuit'); break;
        case 'chk-continue': d.checkContinue(); break;
        case 'chk-skip': d.checkSkip(); break;
        case 'chk-stop': d.checkStop(); break;
        case 'chk-close': d.checkClose(); break;
        case 'cal-o2': d.startCal('o2'); break;
        case 'cal-flow': d.startCal('flow'); break;
        case 'cal-next': d.calAdvance(); break;
        case 'cal-close': d.calClose(); break;
        case 'mode': this.openDialog('mode', { sel: d.mode }); break;
        case 'mode-pick': this.dlg.state.sel = rest[0]; this.renderDialog(); break;
        case 'mode-ok': { const m = this.dlg.state.sel; this.closeDialog(); if (m !== d.mode) d.setMode(m); break; }
        case 'param': {
          const key = rest[0]; const i = this.paramKeys().indexOf(key); if (i >= 0) this.focus = i;
          this.openDialog('param', { key, val: d.set[key] }); this.renderParams(); break;
        }
        case 'param-step': this.paramStep(parseInt(rest[0], 10)); break;
        case 'param-toggle': this.dlg.state.val = !this.dlg.state.val; this.renderDialog(); break;
        case 'param-ok': this.paramOk(); break;
        case 'limits': d.addLog('ui', 'Открыто окно пределов тревог'); this.openDialog('limits', {}); break;
        case 'limit': this.limitAct(rest); break;
        case 'vol': d.alarmVol = clamp(d.alarmVol + parseInt(rest[0], 10), 1, 10); this.renderDialog(); break;
        case 'alarmlist': d.addLog('ui', 'Открыт список тревог'); this.openDialog('alarmlist', {}); break;
        case 'alarm-reset': d.resetInactive(); break;
        case 'tools': this.openDialog('tools', { tab: 'basic' }); break;
        case 'tooltab': this.dlg.state.tab = rest[0]; this.renderDialog(); break;
        case 'manual': { const r = d.manualBreath(); if (!r.ok) this.toast(r.msg); break; }
        case 'o2dur': this.o2Dur = parseInt(rest[0], 10); this.renderDialog(); break;
        case 'o2up': { const r = d.o2Enrich(this.o2Dur || 120); if (r.msg) this.toast(r.msg); break; }
        case 'freeze': this.toggleFreeze(); break;
        case 'neb-step': this.nebMin = clamp((this.nebMin || 10) + parseInt(rest[0], 10), 1, 60); this.renderDialog(); break;
        case 'neb-go': { if (d.neb) d.nebStop(); else { const r = d.nebStart(this.nebMin || 10); if (!r.ok) this.toast(r.msg); } break; }
        case 'suction': { const r = d.suctionStart(this.o2Dur || 120); if (!r.ok) this.toast(r.msg); else this.closeDialog(); break; }
        case 'suc-disc': d.suctionDisconnect(); break;
        case 'suc-conn': d.suctionReconnect(); break;
        case 'suc-cancel': d.suctionCancel(); break;
        case 'menu': this.openDialog('menu', {}); break;
        case 'log': this.openDialog('log', {}); break;
        case 'patient': this.openDialog('patient', { sex: d.patient.sex, height: d.patient.height || 100, ibw: d.patient.ibw }); break;
        case 'pt': this.ptAct(rest); break;
        case 'standby': this.confirm('Режим ожидания', 'Вентиляция будет остановлена. Убедитесь, что пациенту обеспечена альтернативная вентиляция (мешок Амбу). Перейти в Standby?', () => d.enterStandby(), 'Перейти в Standby'); break;
        case 'confirm-yes': { const fn = this.dlg && this.dlg.state.yes; this.closeDialog(); if (fn) fn(); break; }
        case 'confirm-no': { const fn = this.dlg && this.dlg.state.no; this.closeDialog(); if (fn) fn(); break; }
        case 'autolim': if (!d.autoLimits()) this.toast('Авто: требуется режим вентиляции и измеренные значения'); else this.renderDialog(); break;
        case 'deflim': d.lim = d.defaultLimits(); d.addLog('action', 'Пределы тревог сброшены по умолчанию'); this.renderDialog(); break;
      }
    }

    /* ---------- диалоги ---------- */
    openDialog(key, state) { this.dlg = { key, state: state || {} }; this.renderDialog(); }
    closeDialog() { this.dlg = null; this.dlgLayer.hidden = true; this.dlgLayer.innerHTML = ''; this._dlgHtml = null; }
    confirm(title, text, yes, yesLabel, no) { this.openDialog('confirm', { title, text, yes, no, yesLabel: yesLabel || 'Подтвердить' }); }

    paramStep(dir) {
      const st = this.dlg.state, d = this.dev;
      st.val = d.stepParam(st.key, st.val, dir);
      this.renderDialog();
    }
    paramOk() {
      const st = this.dlg.state, d = this.dev, p = PARAMS[st.key];
      const apply = () => { d.setParam(st.key, st.val); };
      if (st.key === 'plow' && st.val >= d.set.phigh) { this.toast('Plow должно быть меньше Phigh'); return; }
      if (st.key === 'phigh' && st.val <= d.set.plow) { this.toast('Phigh должно быть больше Plow'); return; }
      if (st.key === 'dpinsp' && st.val > 60) {
        const v = st.val; this.confirm('ΔPinsp выше 60 смH₂O', 'Установлено ΔPinsp = ' + v + ' смH₂O. Подтвердите нажатием ручки. Максимально допустимое ограничение давления — 80 смH₂O.', () => d.setParam('dpinsp', v), 'Подтвердить (ручка)');
        return;
      }
      this.closeDialog(); apply();
    }
    limitAct([key, op]) {
      const d = this.dev, def = LIMIT_DEFS.find(x => x.key === key); if (!def) return;
      let v = d.lim[key];
      if (op === 'off') {
        if (v == null) d.lim[key] = this.limitMem[key] != null ? this.limitMem[key] : def.min;
        else { this.limitMem[key] = v; d.lim[key] = null; }
        d.addLog('action', 'Предел ' + def.label + (d.lim[key] == null ? ': OFF' : ': ' + d.lim[key]));
      } else {
        const dir = parseInt(op, 10);
        if (v == null) v = this.limitMem[key] != null ? this.limitMem[key] : def.min;
        const st = def.stepFn ? def.stepFn(dir > 0 ? v : v - 1e-6) : def.step;
        let n = v + dir * st; const dec = def.dec || 0;
        n = clamp(Math.round(n * Math.pow(10, dec)) / Math.pow(10, dec), def.min, def.max);
        if (key === 'pawHigh' && n > 60 && v <= 60) {
          this.confirm('Paw ↑ выше 60 смH₂O', 'Рекомендуется устанавливать верхний предел давления не выше 60 смH₂O. Подтвердить значение ' + n + '?', () => { d.lim.pawHigh = n; d.addLog('action', 'Предел Paw ↑ = ' + n); this.openDialog('limits', {}); }, 'Подтвердить (ручка)', () => this.openDialog('limits', {}));
          return;
        }
        d.lim[key] = n; d.addLog('action', 'Предел ' + def.label + ' = ' + n);
      }
      this.renderDialog();
    }
    npAct(rest) {
      const st = this.dlg.state, d = this.dev, op = rest[0], v = rest[1];
      const recalc = () => { if (!st.ibwManual) st.ibw = E.ibwFor(st.sex, st.height); };
      if (op === 'sex') { st.sex = v; recalc(); }
      else if (op === 'h') { st.height = clamp(st.height + parseInt(v, 10), 30, 250); recalc(); }
      else if (op === 'ibw') { st.ibw = clamp(Math.round((st.ibw + parseFloat(v)) * 10) / 10, 3, 139); st.ibwManual = true; }
      else if (op === 'mode') st.mode = v;
      else if (op === 'ptype') st.ptype = v;
      else if (op === 'go') {
        const pt = st.ptype || E.ptypeFor(st.ibw);
        const ok = pt === 'adult' ? st.ibw >= 10 : pt === 'pediatric' ? st.ibw <= 35 : st.ibw <= 15;
        if (!ok) { this.toast('Выбранный тип пациента не подходит по массе (адулт 10–139 кг, дети 3–35 кг, младенцы 3–15 кг)'); return; }
        this.closeDialog();
        d.startNew({ sex: st.sex, height: st.height, ibw: st.ibw, ptype: pt, mode: st.mode });
        return;
      }
      this.renderDialog();
    }
    ptAct(rest) {
      const st = this.dlg.state, d = this.dev, op = rest[0], v = rest[1];
      if (op === 'sex') { st.sex = v; st.ibw = E.ibwFor(st.sex, st.height); }
      else if (op === 'h') { st.height = clamp(st.height + parseInt(v, 10), 30, 250); st.ibw = E.ibwFor(st.sex, st.height); }
      else if (op === 'ok') { this.closeDialog(); d.setPatient(st.sex, st.height, st.ibw); return; }
      this.renderDialog();
    }

    holdStart(kind) {
      const d = this.dev;
      if (d.lock) { this.toast('Экран заблокирован'); return; }
      const r = kind === 'insp' ? d.inspHoldDown() : d.expHoldDown();
      if (!r.ok) { this.toast(r.msg); return; }
      this.holding = kind;
    }
    holdEnd() {
      const d = this.dev, k = this.holding; this.holding = null;
      if (k === 'insp') d.inspHoldUp(); else if (k === 'exp') d.expHoldUp();
    }
    toggleFreeze() {
      const w = this.dev.wave;
      if (this.frozen) { this.frozen = null; this.dev.addLog('action', 'Кривые разморожены'); }
      else { this.frozen = { paw: w.paw.slice(), flow: w.flow.slice(), vol: w.vol.slice(), idx: w.idx, n: w.n }; this.dev.addLog('action', 'Кривые заморожены'); }
      this.onChange();
    }

    /* ---------- рендер ---------- */
    onChange() {
      const now = performance.now();
      if (now - this.lastRenderT < 60 && this.view === this.currentViewKey()) { this._pending = true; return; }
      this.lastRenderT = now; this._pending = false;
      this.render();
    }
    currentViewKey() { return this.dev.power; }

    render() {
      const d = this.dev;
      if (this.view !== d.power) { this.view = d.power; this.buildView(); }
      if (d.power === 'vent') { this.renderTop(); this.renderParams(); this.renderFunc(); }
      if (d.power === 'standby') this.renderStandby();
      if (this.dlg) this.renderDialog();
      else if (d.chk) { this.dlg = { key: 'check', state: {} }; this.renderDialog(); }
      else if (d.cal) { this.dlg = { key: 'cal', state: {} }; this.renderDialog(); }
      // автозакрытие live-диалогов
      if (this.dlg && this.dlg.key === 'check' && !d.chk) this.closeDialog();
      if (this.dlg && this.dlg.key === 'cal' && !d.cal) this.closeDialog();
      this.lockLed.classList.toggle('on', d.lock);
      this.screenEl.classList.toggle('is-locked', d.lock);
    }

    buildView() {
      const d = this.dev;
      if (d.power === 'off') {
        this.main.innerHTML = '<div class="scr-off"></div>';
      } else if (d.power === 'booting') {
        this.main.innerHTML = '<div class="scr-boot"><div class="boot-logo">COMEN <b>V1</b></div><div class="boot-sub">Самопроверка системы</div><div class="boot-bar"><i id="boot-fill"></i></div><div class="boot-note">Проверьте: красный и жёлтый индикаторы мигнули поочерёдно, прозвучал зуммер.</div></div>';
      } else if (d.power === 'standby') {
        this.main.innerHTML = '<div class="standby"><div id="sb-top" class="sb-top"></div><div class="sb-body" id="sb-body"></div></div>';
        this.renderStandby();
      } else if (d.power === 'vent') {
        let mons = '';
        MON_CELLS.forEach(c => { mons += '<div class="mon" data-mon="' + c[0] + '"><span class="mon-l">' + c[1] + '</span><span class="mon-v" id="mv-' + c[0] + '">—</span><span class="mon-u">' + c[2] + '</span></div>'; });
        this.main.innerHTML =
          '<div class="vent">' +
          '<div class="v-top"><div class="chip" id="v-ptype"></div><div class="chip" id="v-inv">INV</div><button class="alarm-bar" data-act="alarmlist" id="v-alarm"></button><div class="v-icons" id="v-icons"></div></div>' +
          '<div class="v-mid"><div class="waves">' +
          '<div class="wv"><canvas id="cv-paw" width="1240" height="250"></canvas><span class="wv-l" style="color:#ffd23f">Paw <small>смH₂O</small></span><span class="wv-s" id="sc-paw"></span></div>' +
          '<div class="wv"><canvas id="cv-flow" width="1240" height="250"></canvas><span class="wv-l" style="color:#5ee27b">Flow <small>л/мин</small></span><span class="wv-s" id="sc-flow"></span></div>' +
          '<div class="wv"><canvas id="cv-vol" width="1240" height="250"></canvas><span class="wv-l" style="color:#4cc9f0">Volume <small>мл</small></span><span class="wv-s" id="sc-vol"></span></div>' +
          '</div><div class="mons">' + mons + '</div></div>' +
          '<div class="v-params" id="v-params"></div><div class="v-func" id="v-func"></div></div>';
        this.cv = { paw: $('#cv-paw').getContext('2d'), flow: $('#cv-flow').getContext('2d'), vol: $('#cv-vol').getContext('2d') };
        this.renderTop(); this.renderParams(); this.renderFunc();
      }
    }

    renderStandby() {
      const d = this.dev, top = $('#sb-top'), body = $('#sb-body'); if (!top || !body) return;
      const pw = d.ac ? '<span class="ic ic-ac">AC</span>' : '<span class="ic ic-bat' + (d.batt < 20 ? ' low' : '') + '">' + cd(Math.round(d.batt)) + '%</span>';
      const al = d.activeList.length ? '<button class="alarm-bar pri-' + d.activeList[0].pri + '" data-act="alarmlist">' + PRI[d.activeList[0].pri].prefix + ' ' + esc(d.activeList[0].name) + '</button>' : '<span class="sb-ready">Standby — режим ожидания</span>';
      putLive(top, al + '<div class="v-icons">' + pw + '</div>');
      const sc = d.lastSysCheck;
      putLive(body,
        '<div class="sb-group"><div class="sb-h">Старт вентиляции</div><div class="sb-row">' +
        '<button class="sb-btn big" data-act="quick"><b>Quick Vent</b><small>Экстренный запуск, PRVC</small></button>' +
        '<button class="sb-btn big" data-act="newpatient"><b>New Patient</b><small>Режим, пол, рост / IBW</small></button>' +
        '<button class="sb-btn big" data-act="lastpatient"' + (d.last ? '' : ' disabled') + '><b>Last Patient</b><small>Прошлые настройки и пределы</small></button></div></div>' +
        '<div class="sb-group"><div class="sb-h">Проверки и калибровка</div><div class="sb-row">' +
        '<button class="sb-btn" data-act="syscheck"><b>System Check</b><small>' + (sc ? 'Последний: ' + esc(sc.overall) : 'Не выполнялся') + '</small></button>' +
        '<button class="sb-btn" data-act="circuit"><b>Circuit Test</b><small>Утечка, растяжимость, сопротивление</small></button>' +
        '<button class="sb-btn" data-act="cal-o2"><b>O₂% Calibration</b><small>Нужен O₂ высокого давления</small></button>' +
        '<button class="sb-btn" data-act="cal-flow"><b>Flow Calibration</b><small>Датчик потока</small></button></div></div>' +
        '<div class="sb-foot"><button class="sb-link" data-act="log">Журнал событий</button><span>Отсоедините пациента и подготовьте мешок Амбу перед тестами</span></div>');
    }

    renderTop() {
      const d = this.dev; if (d.power !== 'vent') return;
      const pt = { adult: 'Adult', pediatric: 'Pediatric', infant: 'Infant' }[d.patient.ptype];
      const e1 = $('#v-ptype'); if (e1) e1.textContent = pt;
      const al = d.activeList, bar = $('#v-alarm'); if (!bar) return;
      if (al.length) {
        const a = al[0];
        bar.className = 'alarm-bar pri-' + a.pri;
        putLive(bar, '<span class="al-t">' + PRI[a.pri].prefix + ' ' + esc(a.name) + '</span><span class="al-ru">' + esc(ALARMS[a.id].ru) + '</span>' + (al.length > 1 ? '<span class="al-n">' + al.length + '</span>' : ''));
      } else { bar.className = 'alarm-bar'; putLive(bar, '<span class="al-ok">Нет активных тревог</span>'); }
      const ic = [];
      if (d.lock) ic.push('<span class="ic ic-lock">LOCK</span>');
      if (this.frozen) ic.push('<span class="ic ic-frz">FREEZE</span>');
      if (d.audioPause > 0) ic.push('<span class="ic ic-mute">' + cd(Math.ceil(d.audioPause)) + ' с</span>');
      ic.push('<span class="ic ic-trig" id="ic-trig"></span>');
      ic.push(d.ac ? '<span class="ic ic-ac">AC</span>' : '<span class="ic ic-bat' + (d.batt < 20 ? ' low' : '') + '">' + cd(Math.round(d.batt)) + '%</span>');
      putLive($('#v-icons'), ic.join(''));
      this.audioPauseShown = Math.ceil(d.audioPause);
    }

    renderParams() {
      const d = this.dev, box = $('#v-params'); if (!box) return;
      const keys = this.paramKeys();
      let extra = '';
      if (d.mode === 'PRVC' || d.mode === 'PRVC-SIMV') extra = '<small>ΔP ≈ ' + d.prvc.dp.toFixed(1) + '</small>';
      let h = '<button class="mode-key" data-act="mode"><span class="mk-l">Режим</span><b>' + d.mode + '</b>' + extra + '</button><div class="pkeys">';
      keys.forEach((k, i) => {
        const p = PARAMS[k];
        h += '<button class="pkey' + (i === this.focus ? ' is-focus' : '') + '" data-act="param:' + k + '"><span class="pk-l">' + p.label + '</span><span class="pk-v">' + esc(d.fmtParam(k, d.set[k])) + '</span><span class="pk-u">' + esc(p.bool ? '' : p.unit) + '</span></button>';
      });
      putLive(box, h + '</div>');
    }

    renderFunc() {
      const d = this.dev, box = $('#v-func'); if (!box) return;
      let prompt = '';
      if (d.suction) {
        const s = d.suction;
        if (s.stage === 'pre') prompt = '<span class="pr-t">Санация: пред-обогащение O₂ ' + cd(Math.ceil(d.o2up ? d.o2up.t : 0)) + ' с</span><button class="fbtn warn" data-act="suc-disc">Отсоединить пациента</button>';
        else if (s.stage === 'disc') prompt = '<span class="pr-t">Вентиляция остановлена. Выполните санацию</span><button class="fbtn ok" data-act="suc-conn">Присоединить контур</button>';
        else prompt = '<span class="pr-t">Пост-обогащение O₂ ' + cd(Math.ceil(d.o2up ? d.o2up.t : 0)) + ' с</span>';
      } else if (d.o2up) prompt = '<span class="pr-t">O₂↑ ' + cd(Math.ceil(d.o2up.t)) + ' с — показано 100 %</span>';
      else if (d.apnea.on) prompt = '<span class="pr-t warn">Апноэ-вентиляция</span>';
      else if (d.neb) prompt = '<span class="pr-t">Небулайзер: ' + cd(Math.ceil(d.neb.t / 60)) + ' мин</span>';
      else if (d.bvm) prompt = '<span class="pr-t warn">Пациент на мешке Амбу</span>';
      putLive(box,
        '<button class="fbtn" data-act="limits">Пределы тревог</button><button class="fbtn" data-act="tools">Инструменты</button>' +
        '<button class="fbtn" data-act="log">Журнал</button><button class="fbtn" data-act="menu">Меню</button>' +
        '<div class="prompt">' + prompt + '</div><button class="fbtn standby" data-act="standby">Standby</button>');
    }

    /* ---------- диалоги: HTML ---------- */
    renderDialog() {
      const dlg = this.dlg, d = this.dev; if (!dlg) return;
      const box = this.dlgLayer; let html = '';
      const head = (t, close) => '<div class="dl-h"><span>' + t + '</span>' + (close === false ? '' : '<button class="dl-x" data-act="close" aria-label="Закрыть">×</button>') + '</div>';
      const st = dlg.state;
      switch (dlg.key) {
        case 'confirm':
          html = '<div class="dl dl-sm">' + head(esc(st.title), false) + '<div class="dl-b"><p>' + esc(st.text) + '</p></div><div class="dl-f"><button class="btn" data-act="confirm-no">Отмена</button><button class="btn primary" data-act="confirm-yes">' + esc(st.yesLabel) + '</button></div></div>';
          break;
        case 'param': {
          const p = PARAMS[st.key]; const range = p.list ? '1:10 … 4:1' : p.bool ? '' : (p.min + ' … ' + p.max + (p.special ? ' (' + p.special.label + ')' : ''));
          html = '<div class="dl dl-sm">' + head(p.label + ' — ' + esc(p.ru)) + '<div class="dl-b center">' +
            (p.bool ? '<button class="toggle ' + (st.val ? 'on' : '') + '" data-act="param-toggle">' + (st.val ? 'Вкл' : 'Выкл') + '</button>'
              : '<div class="stepper"><button class="step" data-act="param-step:-1" aria-label="Меньше">−</button><div class="step-v"><b>' + esc(d.fmtParam(st.key, st.val)) + '</b><small>' + esc(p.unit) + '</small></div><button class="step" data-act="param-step:1" aria-label="Больше">+</button></div>') +
            '<div class="dl-note">' + (range ? 'Диапазон: ' + esc(range) : '') + '</div></div><div class="dl-f"><button class="btn" data-act="close">Отмена</button><button class="btn primary" data-act="param-ok">Подтвердить (ручка)</button></div></div>';
          break;
        }
        case 'mode': {
          let g = '';
          Object.keys(MODES).forEach(m => { g += '<button class="mbtn' + (st.sel === m ? ' sel' : '') + (d.mode === m ? ' cur' : '') + '" data-act="mode-pick:' + m + '"><b>' + m + '</b></button>'; });
          html = '<div class="dl">' + head('Режим вентиляции') + '<div class="dl-b"><div class="mgrid">' + g + '</div><div class="mdesc"><b>' + st.sel + '</b> — ' + esc(MODES[st.sel].ru) + '<p>' + esc(MODES[st.sel].desc) + '</p></div></div><div class="dl-f"><button class="btn" data-act="close">Отмена</button><button class="btn primary" data-act="mode-ok">Применить режим</button></div></div>';
          break;
        }
        case 'quick': {
          const q = E.QUICK;
          html = '<div class="dl">' + head('Quick Vent — экстренный запуск') + '<div class="dl-b"><p class="dl-note">Режим PRVC, мужской пол, O₂ 50 %, PEEP 3 смH₂O, I:E 1:2, TVe/IBW 7 мл/кг. Выберите ближайшую массу тела (IBW).</p><div class="qgrid">' +
            [70, 25, 10].map(k => '<button class="qbtn" data-act="quickgo:' + k + '"><b>IBW ' + k + ' кг</b><span>TV ' + q[k].tv + ' мл</span><span>f ' + q[k].f + '/мин</span><small>' + { adult: 'Взрослый', pediatric: 'Ребёнок', infant: 'Младенец' }[q[k].ptype] + '</small></button>').join('') +
            '</div><p class="dl-note">Другие режимы доступны только через New Patient.</p></div><div class="dl-f"><button class="btn" data-act="close">Отмена</button></div></div>';
          break;
        }
        case 'newpatient': {
          const pt = st.ptype || E.ptypeFor(st.ibw);
          const ok = { adult: st.ibw >= 10, pediatric: st.ibw <= 35, infant: st.ibw <= 15 };
          let mg = ''; Object.keys(MODES).forEach(m => { mg += '<button class="mbtn sm' + (st.mode === m ? ' sel' : '') + '" data-act="np:mode:' + m + '">' + m + '</button>'; });
          html = '<div class="dl">' + head('New Patient') + '<div class="dl-b">' +
            '<div class="frow"><label>Режим</label><div class="mgrid sm">' + mg + '</div></div>' +
            '<div class="frow"><label>Пол</label><div class="seg"><button class="' + (st.sex === 'm' ? 'sel' : '') + '" data-act="np:sex:m">Мужской</button><button class="' + (st.sex === 'f' ? 'sel' : '') + '" data-act="np:sex:f">Женский</button></div></div>' +
            '<div class="frow"><label>Рост, см</label><div class="mini-step"><button data-act="np:h:-10">−10</button><button data-act="np:h:-1">−</button><b>' + st.height + '</b><button data-act="np:h:1">+</button><button data-act="np:h:10">+10</button></div></div>' +
            '<div class="frow"><label>IBW, кг</label><div class="mini-step"><button data-act="np:ibw:-1">−</button><b>' + st.ibw.toFixed(1) + '</b><button data-act="np:ibw:1">+</button></div><small class="dl-note">Рост 30–250 см, IBW 3–139 кг</small></div>' +
            '<div class="frow"><label>Тип пациента</label><div class="seg">' +
            ['adult', 'pediatric', 'infant'].map(t => '<button class="' + (pt === t ? 'sel' : '') + (ok[t] ? '' : ' dis') + '" data-act="np:ptype:' + t + '">' + { adult: 'Adult', pediatric: 'Pediatric', infant: 'Infant' }[t] + '</button>').join('') + '</div></div>' +
            '<p class="dl-note">Расчётные стартовые значения: TV ' + E.tvFor(st.ibw) + ' мл (7 мл/кг), f ' + E.fFor(st.ibw) + '/мин. Проверьте рост и IBW: неверное значение даёт неверные TV и f.</p></div>' +
            '<div class="dl-f"><button class="btn" data-act="close">Отмена</button><button class="btn primary" data-act="np:go">Start Ventilation</button></div></div>';
          break;
        }
        case 'patient': {
          html = '<div class="dl dl-sm">' + head('Same Patient — данные пациента') + '<div class="dl-b">' +
            '<div class="frow"><label>Пол</label><div class="seg"><button class="' + (st.sex === 'm' ? 'sel' : '') + '" data-act="pt:sex:m">Мужской</button><button class="' + (st.sex === 'f' ? 'sel' : '') + '" data-act="pt:sex:f">Женский</button></div></div>' +
            '<div class="frow"><label>Рост, см</label><div class="mini-step"><button data-act="pt:h:-10">−10</button><button data-act="pt:h:-1">−</button><b>' + st.height + '</b><button data-act="pt:h:1">+</button><button data-act="pt:h:10">+10</button></div></div>' +
            '<div class="frow"><label>IBW</label><b>' + st.ibw.toFixed(1) + ' кг</b></div>' +
            '<p class="dl-note">При вентиляции TV, TVapnea, f, fapnea и пределы по TV и MV от изменения роста не меняются.</p></div>' +
            '<div class="dl-f"><button class="btn" data-act="close">Отмена</button><button class="btn primary" data-act="pt:ok">Применить</button></div></div>';
          break;
        }
        case 'limits': {
          let rows = '';
          LIMIT_DEFS.forEach(def => {
            const v = d.lim[def.key];
            const val = v == null ? 'OFF' : (def.dec ? Number(v).toFixed(def.dec) : v);
            rows += '<div class="lrow"><div class="l-n"><b>' + def.label + '</b><small>' + def.ru + '</small></div><div class="mini-step"><button data-act="limit:' + def.key + ':-1">−</button><b class="' + (v == null ? 'off' : '') + '">' + val + '</b><button data-act="limit:' + def.key + ':1">+</button></div><span class="l-u">' + def.unit + '</span>' +
              (def.off ? '<button class="chipbtn ' + (v == null ? 'on' : '') + '" data-act="limit:' + def.key + ':off">OFF</button>' : '<span></span>') + '</div>';
          });
          html = '<div class="dl dl-wide">' + head('Пределы тревог') + '<div class="dl-b">' + rows +
            '<div class="lrow"><div class="l-n"><b>Громкость</b><small>Тревоги, 1–10 (по умолч. 6)</small></div><div class="mini-step"><button data-act="vol:-1">−</button><b>' + d.alarmVol + '</b><button data-act="vol:1">+</button></div><span class="l-u"></span><span></span></div>' +
            '<p class="dl-note">Если нижний предел или TV-пределы установлены в OFF, соответствующая физиологическая тревога подаваться не будет.</p></div>' +
            '<div class="dl-f"><button class="btn" data-act="deflim">По умолчанию</button><button class="btn" data-act="autolim">Авто</button><button class="btn primary" data-act="close">Готово</button></div></div>';
          break;
        }
        case 'alarmlist': {
          const act = d.activeList, ina = d.inactive;
          let a = act.length ? '' : '<p class="dl-note">Активных тревог нет.</p>';
          act.forEach(x => {
            const def = ALARMS[x.id];
            a += '<div class="al-item pri-' + x.pri + '"><div class="al-h"><b>' + PRI[x.pri].prefix + ' ' + esc(def.name) + '</b><span>' + PRI[x.pri].label + ' · ' + Math.round(d.clock - x.t0) + ' с</span></div><div class="al-ru2">' + esc(def.ru) + '</div><div class="al-c"><u>Причина:</u> ' + esc(def.cause) + '</div><div class="al-c"><u>Действия:</u> ' + esc(def.action) + '</div></div>';
          });
          let b = ina.length ? '' : '<p class="dl-note">Неактивных тревог нет.</p>';
          ina.forEach(x => { b += '<div class="al-in"><span class="dot pri-' + x.pri + '"></span><b>' + esc(x.name) + '</b><small>' + Math.round(x.t1 - x.t0) + ' с, сброшено в ' + this.dev.stamp.call({ clock: x.t1 }) + '</small></div>'; });
          html = '<div class="dl dl-wide">' + head('Список тревог') + '<div class="dl-b"><h4>Активные</h4>' + a + '<h4>Неактивные (последние 10)</h4>' + b + '</div><div class="dl-f"><button class="btn" data-act="alarm-reset">Reset</button><button class="btn primary" data-act="close">Закрыть</button></div></div>';
          break;
        }
        case 'tools': {
          const tab = st.tab, mon = d.mon;
          const tabs = ['basic:Basic', 'neb:Небулайзер', 'suc:Санация'].map(t => { const [k, l] = t.split(':'); return '<button class="' + (tab === k ? 'sel' : '') + '" data-act="tooltab:' + k + '">' + l + '</button>'; }).join('');
          let body = '';
          if (tab === 'basic') {
            const durs = [30, 60, 90, 120].map(x => '<button class="' + ((this.o2Dur || 120) === x ? 'sel' : '') + '" data-act="o2dur:' + x + '">' + x + ' с</button>').join('');
            body = '<div class="tgrid">' +
              '<button class="tbtn" data-hold="insp"><b>Insp Hold</b><small>Удерживайте (до 15 с)</small></button>' +
              '<button class="tbtn" data-hold="exp"><b>Exp Hold</b><small>Удерживайте (до 30 с)</small></button>' +
              '<button class="tbtn" data-act="manual"><b>Ручной вдох</b><small>Только на выдохе</small></button>' +
              '<button class="tbtn ' + (d.o2up ? 'on' : '') + '" data-act="o2up"><b>O₂↑ ' + (d.o2up ? 'остановить' : 'запустить') + '</b><small>' + (d.o2up ? Math.ceil(d.o2up.t) + ' с' : '+60 % (младенцы +40 %)') + '</small></button>' +
              '<button class="tbtn ' + (this.frozen ? 'on' : '') + '" data-act="freeze"><b>Freeze</b><small>Заморозить кривые</small></button></div>' +
              '<div class="frow"><label>Длительность O₂↑</label><div class="seg">' + durs + '</div></div>' +
              '<div class="rbox"><div><small>Pplat</small><b data-rb="pplat">' + (mon.pplat != null ? mon.pplat.toFixed(0) : '—') + '</b> смH₂O</div><div><small>Cstat</small><b data-rb="cstat">' + (mon.cstat != null ? mon.cstat.toFixed(0) : '—') + '</b> мл/смH₂O</div><div><small>PEEPi</small><b data-rb="peepi">' + (mon.peepi != null ? mon.peepi.toFixed(1) : '—') + '</b> смH₂O</div></div>';
          } else if (tab === 'neb') {
            body = '<div class="stepper"><button class="step" data-act="neb-step:-1">−</button><div class="step-v"><b>' + (d.neb ? Math.ceil(d.neb.t / 60) : (this.nebMin || 10)) + '</b><small>мин</small></div><button class="step" data-act="neb-step:1">+</button></div><div class="dl-note center">Neb Time 1–60 мин. Не используйте фильтр на выдохе и HME во время небулайзерной терапии.</div><div class="center"><button class="btn primary" data-act="neb-go">' + (d.neb ? 'Остановить' : 'Start') + '</button></div>';
          } else {
            body = '<p class="dl-note">Аппарат не создаёт разрежение: подготовьте отдельный отсос. Последовательность: пред-обогащение O₂ → отсоединить контур → санация → присоединить контур → пост-обогащение O₂. Связанные тревоги на время санации блокируются.</p><div class="center"><button class="btn primary" data-act="suction"' + (d.suction ? ' disabled' : '') + '>Начать санацию</button></div>';
          }
          html = '<div class="dl dl-wide">' + head('Tools') + '<div class="dl-tabs seg">' + tabs + '</div><div class="dl-b">' + body + '</div><div class="dl-f"><button class="btn primary" data-act="close">Закрыть</button></div></div>';
          break;
        }
        case 'menu':
          html = '<div class="dl dl-sm">' + head('Меню') + '<div class="dl-b menu-list"><button data-act="patient">Данные пациента (Same Patient)</button><button data-act="limits">Пределы тревог</button><button data-act="log">Журнал событий</button><button data-act="alarmlist">Список тревог</button></div><div class="dl-f"><button class="btn primary" data-act="close">Закрыть</button></div></div>';
          break;
        case 'log': {
          let r = ''; d.logs.slice(0, 60).forEach(e => { r += '<div class="lg lg-' + e.type + '"><time>' + e.ts + '</time><span>' + esc(e.text) + '</span></div>'; });
          html = '<div class="dl dl-wide">' + head('Журнал событий') + '<div class="dl-b log-list">' + (r || '<p class="dl-note">Событий пока нет.</p>') + '</div><div class="dl-f"><button class="btn primary" data-act="close">Закрыть</button></div></div>';
          break;
        }
        case 'check': {
          const c = d.chk; if (!c) { this.closeDialog(); return; }
          let body = '';
          if (c.stage === 'prompt') body = '<p>Подключите подачу газа и <b>закройте Y-образную тройник контура</b> (заглушка), затем нажмите «Continue». Пациент должен быть отсоединён, альтернативная вентиляция — наготове.</p>';
          else {
            body = '<table class="tbl">';
            c.items.forEach((it, i) => {
              const res = it.result, running = c.stage === 'running' && i === c.idx;
              body += '<tr><td>' + it.label + '</td><td class="num">' + (it.value ? esc(it.value) + ' <small>' + (it.unit || '') + '</small>' : '') + '</td><td class="res ' + (res === 'Passed' ? 'pass' : res ? 'fail' : '') + '">' + (res ? esc(res) : running ? 'тестируется…' : '—') + '</td></tr>';
            });
            body += '</table>';
            if (c.stage === 'done') body += '<div class="overall ' + (c.overall === 'Passed' ? 'pass' : 'fail') + '">Итог: ' + esc(c.overall) + '</div>' + (c.overall !== 'Passed' ? '<p class="dl-note">Аппарат нельзя применять клинически, пока не устранена причина и не пройдены все тесты. Проверьте контур, подачу O₂, датчики и повторите (Retry).</p>' : '');
          }
          const foot = c.stage === 'prompt' ? '<button class="btn" data-act="chk-close">Отмена</button><button class="btn primary" data-act="chk-continue">Continue</button>'
            : c.stage === 'running' ? '<button class="btn" data-act="chk-skip">Skip</button><button class="btn" data-act="chk-stop">Stop</button>'
            : '<button class="btn" data-act="' + (c.kind === 'circuit' ? 'circuit' : 'syscheck') + '">Retry</button><button class="btn primary" data-act="chk-close">Standby</button>';
          html = '<div class="dl dl-wide">' + head(c.kind === 'circuit' ? 'Circuit Test' : 'System Check', false) + '<div class="dl-b">' + body + '</div><div class="dl-f">' + foot + '</div></div>';
          break;
        }
        case 'cal': {
          const k = d.cal; if (!k) { this.closeDialog(); return; }
          let body = '', foot = '';
          if (k.kind === 'o2') {
            body = k.stage === 'done' ? '<div class="overall ' + (k.result === 'Passed' ? 'pass' : 'fail') + '">' + k.result + '</div>' + (k.result === 'Passed' ? '' : '<p class="dl-note">Проверьте подключение O₂ высокого давления и датчик O₂ (при необходимости замените) и повторите.</p>') : '<p>Идёт калибровка O₂%… Контур отсоединён, подан O₂ высокого давления.</p><div class="boot-bar"><i style="width:' + Math.min(100, k.t / 6 * 100) + '%"></i></div>';
          } else if (k.stage === 'reverse') body = '<p>Контур закрыт заглушкой. Подключите датчик потока в <b>обратном</b> направлении, затем нажмите «Далее».</p>';
          else if (k.stage === 'forward') body = '<p>Подключите датчик потока в <b>прямом</b> направлении (в течение 15 с)…</p><div class="boot-bar"><i style="width:' + Math.min(100, k.t / 3 * 100) + '%"></i></div>';
          else body = '<div class="overall pass">Passed</div>';
          foot = k.stage === 'reverse' ? '<button class="btn" data-act="cal-close">Stop</button><button class="btn primary" data-act="cal-next">Далее</button>' : k.stage === 'done' ? '<button class="btn primary" data-act="cal-close">Готово</button>' : '<button class="btn" data-act="cal-close">Stop</button>';
          html = '<div class="dl dl-sm">' + head(k.kind === 'o2' ? 'O₂% Calibration' : 'Flow Calibration', false) + '<div class="dl-b">' + body + '</div><div class="dl-f">' + foot + '</div></div>';
          break;
        }
      }
      if (this._dlgHtml !== html || box.hidden) { box.innerHTML = html; this._dlgHtml = html; }
      box.hidden = false;
    }

    /* ---------- покадровая отрисовка ---------- */
    frame(dt) {
      const d = this.dev;
      if (this._pending) this.onChange();
      // лампа
      let cls = 'lamp';
      if (d.power === 'booting') { cls += d.bootT < 1.2 ? ' red' : d.bootT < 2.4 ? ' yellow' : ''; }
      else { const p = d.topPri; if (p === 'H') cls += ' red fast'; else if (p === 'M') cls += ' yellow slow'; else if (p === 'L') cls += ' yellow'; }
      if (this.lamp.className !== cls) this.lamp.className = cls;
      // звук
      this.audio.tick(d.power === 'off' || d.power === 'booting' ? null : d.topPri, d.audioPause > 0, d.alarmVol);
      if (d.power === 'booting') { const f = $('#boot-fill'); if (f) f.style.width = Math.min(100, d.bootT / 3.5 * 100) + '%'; }
      if (d.power === 'standby') {
        this.sbT = (this.sbT || 0) + dt;
        if (this.sbT > 0.5) { this.sbT = 0; this.renderStandby(); }
      }
      if (d.power !== 'vent') return;
      this.drawWaves();
      this.monT += dt;
      if (this.monT > 0.12) {
        this.monT = 0; this.updateMons();
        if (Math.ceil(d.audioPause) !== this.audioPauseShown) this.renderTop();
        if (d.suction || d.o2up || d.neb) this.renderFunc();
        if (this.dlg && this.dlg.key === 'tools' && !this.holding && (d.o2up || d.neb)) this.renderDialog();
        if (this.dlg && this.dlg.key === 'tools') {
          const m = d.mon, set = (k, v) => { const e = this.dlgLayer.querySelector('[data-rb=' + k + ']'); if (e) e.textContent = v != null ? v.toFixed(k === 'peepi' ? 1 : 0) : '—'; };
          set('pplat', m.pplat); set('cstat', m.cstat); set('peepi', m.peepi);
        }
      }
      const tr = $('#ic-trig'); if (tr) tr.textContent = d.trigFlash > 0 ? '◀ TRIG' : '';
    }

    updateMons() {
      const d = this.dev, m = d.mon;
      const f = (v, n) => (v == null || !isFinite(v) ? '—' : Number(v).toFixed(n));
      const val = {
        ppeak: f(m.ppeak, 0), pmean: f(m.pmean, 0), peep: f(m.peep, 0), fio2: f(d.o2up && !d.faults.o2Lost ? 100 : d.fio2, 0),
        tve: f(m.tve, 0), tvi: f(m.tvi, 0), mve: f(m.mve, 1), ftotal: m.ftotal == null ? '—' : m.ftotal, cdyn: f(m.cdyn, 0),
        tite: m.ti != null && m.te != null ? m.ti.toFixed(1) + ':' + m.te.toFixed(1) : '—',
        cstat: f(m.cstat, 0), peepi: f(m.peepi, 1),
      };
      MON_CELLS.forEach(c => {
        const el = document.getElementById('mv-' + c[0]); if (el && el.textContent !== String(val[c[0]])) el.textContent = val[c[0]];
        const cell = el && el.parentNode; if (cell) {
          const ids = MON_ALARMS[c[0]]; const on = ids && ids.some(id => d.alarms[id]);
          cell.classList.toggle('alert', !!on);
        }
      });
      const inv = $('#v-inv'); if (inv) inv.textContent = 'INV';
      const hasStat = m.pplat != null; const cs = document.querySelector('[data-mon="cstat"] .mon-l'); if (cs) cs.textContent = hasStat ? 'Cstat · Pplat ' + m.pplat.toFixed(0) : 'Cstat';
    }

    drawWaves() {
      const d = this.dev; const w = this.frozen || d.wave; const N = E.WAVE_N;
      const defs = [
        ['paw', w.paw, '#ffd23f', 0], ['flow', w.flow, '#5ee27b', 1], ['vol', w.vol, '#4cc9f0', 2],
      ];
      defs.forEach(([key, buf, color, row]) => {
        const ctx = this.cv[key]; if (!ctx) return;
        const W = ctx.canvas.width, H = ctx.canvas.height;
        let mx = 0, mn = 0;
        for (let i = 0; i < N; i++) { const v = buf[i]; if (v > mx) mx = v; if (v < mn) mn = v; }
        let lo, hi;
        if (key === 'paw') { hi = Math.max(30, Math.ceil(mx * 1.15 / 10) * 10); lo = -5; }
        else if (key === 'flow') { const r = Math.max(30, Math.ceil(Math.max(mx, -mn) * 1.2 / 10) * 10); hi = r; lo = -r; }
        else { hi = Math.max(200, Math.ceil(mx * 1.25 / 100) * 100); lo = 0; }
        const el = document.getElementById('sc-' + key); const txt = hi + ' / ' + lo; if (el && el.textContent !== txt) el.textContent = txt;
        ctx.clearRect(0, 0, W, H);
        // сетка
        ctx.strokeStyle = 'rgba(255,255,255,.07)'; ctx.lineWidth = 1; ctx.beginPath();
        for (let i = 1; i < 6; i++) { const x = (i / 6) * W; ctx.moveTo(x, 0); ctx.lineTo(x, H); }
        for (let i = 1; i < 4; i++) { const y = (i / 4) * H; ctx.moveTo(0, y); ctx.lineTo(W, y); }
        ctx.stroke();
        const Y = v => H - 8 - ((v - lo) / (hi - lo)) * (H - 16);
        // нулевая линия
        ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.setLineDash([6, 6]); ctx.beginPath(); ctx.moveTo(0, Y(0)); ctx.lineTo(W, Y(0)); ctx.stroke(); ctx.setLineDash([]);
        // кривая
        ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.beginPath();
        const gap = 22; let pen = false;
        for (let k = 0; k < N; k++) {
          const rel = (k - w.idx + N) % N;                 // 0 = самый старый
          if (rel < gap) { pen = false; continue; }
          if (w.n < N && k >= w.idx) { pen = false; continue; }
          const x = (k / (N - 1)) * W, y = Y(buf[k]);
          if (!pen) { ctx.moveTo(x, y); pen = true; } else ctx.lineTo(x, y);
        }
        ctx.stroke();
        if (key === 'paw') {
          const lim = d.lim.pawHigh; if (lim <= hi) { ctx.strokeStyle = 'rgba(255,69,58,.55)'; ctx.setLineDash([4, 6]); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(0, Y(lim)); ctx.lineTo(W, Y(lim)); ctx.stroke(); ctx.setLineDash([]); }
        }
      });
    }
  }

  CV1.Screen = Screen;
})(typeof window !== 'undefined' ? window : globalThis);
