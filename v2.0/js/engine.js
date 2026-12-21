/* =========================================================================
   engine.js — модель аппарата ИВЛ COMEN V1 и одноцелевой модели лёгких
   Не зависит от DOM: можно запускать в Node.js для проверок.

   Физика: однокамерная модель лёгких (RC):  Paw + Pmus = V/C + R·F
     C — растяжимость (мл/смH₂O), R — сопротивление (смH₂O/(л/с)),
     Pmus — усилие дыхательных мышц пациента (смH₂O).
   Интегрирование аналитическое (устойчиво при малых постоянных времени).

   Аппарат — упрощённая модель: режимы, триггеры, PRVC-адаптация,
   тревоги, питание, самотесты, респираторные инструменты.
   ========================================================================= */
(function (G) {
  'use strict';
  const CV1 = (G.CV1 = G.CV1 || {});
  const D = CV1.DATA;
  const { PARAMS, MODES, ALARMS, LIMITS, PARAM_VALUES, LIMIT_VALUES, QUICK, nextValue, formatParam, newPatientTiming } = D;

  const DT = 0.02;                 // шаг модели, с
  const WAVE_N = 750;              // 15 с при 50 Гц
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r1 = x => Math.round(x * 10) / 10;

  /* ---------- Антропометрия и стартовые значения ---------- */
  // Идеальная масса тела. Для роста ≥130 см — формула ARDSNet; ниже — приближение по ИМТ 15,5 (учебное допущение).
  function ibwFor(sex, h) {
    let v = h < 130 ? 15.5 * Math.pow(h / 100, 2) : (sex === 'm' ? 50 : 45.5) + 0.91 * (h - 152.4);
    return clamp(r1(v), 3, 139);
  }
  function ptypeFor(ibw) { return ibw > 35 ? 'adult' : ibw > 15 ? 'pediatric' : 'infant'; }
  function tvFor(ibw) {
    const v = 7 * ibw;
    const p = PARAMS.tv;
    const q = p.stepFn(v);
    return clamp(Math.round(v / q) * q, p.min, p.max);
  }
  function fFor(ibw) { return newPatientTiming(ibw).f; }
  /* ---------- Типовые модели пациента (учебные значения) ---------- */
  const LUNGS = {
    normal: { ru: 'Норма (седатирован)',      C: 45, R: 10, effortRate: 0,  drive: 6 },
    awake:  { ru: 'Норма (дышит сам)',        C: 45, R: 10, effortRate: 14, drive: 7 },
    ards:   { ru: 'ОРДС (жёсткие лёгкие)',    C: 25, R: 8,  effortRate: 0,  drive: 6 },
    copd:   { ru: 'ХОБЛ (обструкция)',        C: 70, R: 25, RexpFactor: 1.35, effortRate: 0,  drive: 6 },
    asthma: { ru: 'Бронхоспазм',              C: 45, R: 35, RexpFactor: 1.40, effortRate: 0,  drive: 6 },
    child:  { ru: 'Ребёнок ~25 кг',           C: 22, R: 18, effortRate: 0,  drive: 6 },
    infant: { ru: 'Младенец ~10 кг',          C: 8,  R: 45, effortRate: 0,  drive: 5 },
  };

  /* ---------- Самотест ---------- */
  const SYS_ITEMS = [
    { key: 'blower',  label: 'Blower test' },
    { key: 'o2flow',  label: 'O₂ flow sensor' },
    { key: 'insflow', label: 'Inspiratory flow sensor' },
    { key: 'press',   label: 'Pressure sensors' },
    { key: 'expvalve', label: 'Expiratory valve' },
    { key: 'safety',  label: 'Safety valve' },
    { key: 'leak',    label: 'Leakage', unit: 'мл/мин' },
    { key: 'compl',   label: 'Compliance', unit: 'мл/смH₂O' },
    { key: 'resist',  label: 'Tube resistance', unit: 'смH₂O/(л/с)' },
    { key: 'o2sens',  label: 'O₂ sensor' },
  ];
  const CIRCUIT_ITEMS = SYS_ITEMS.filter(i => ['leak', 'compl', 'resist'].includes(i.key));

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ======================================================================
     Device
     ====================================================================== */
  class Device {
    constructor(seed) {
      this.h = {};
      this.seed = seed || 1234;
      this.hardReset();
    }

    on(ev, fn) { (this.h[ev] = this.h[ev] || []).push(fn); return this; }
    emit(ev, d) { (this.h[ev] || []).forEach(f => f(d)); }

    hardReset() {
      this.rand = mulberry32(this.seed);
      this.clock = 0; this.acc = 0;
      this.power = 'off'; this.bootT = 0;
      this.ac = true; this.batt = 100; this.battAccel = 1; this.runOutT = null; this.battPresent = true;
      this.lock = false;
      this.audioPause = 0;
      this.patient = { sex: 'm', height: 175, ibw: ibwFor('m', 175), ptype: 'adult' };
      this.clinicalCase = null;
      this.lungPreset = 'normal';
      this.lung = Object.assign({ leak: 0, effortTi: 0.9, RexpFactor: 1 }, LUNGS.normal);
      this.faults = { disc: false, kink: false, o2Lost: false };
      this.bvm = false;                         // только готовность резервного мешка
      this.lastBedside = null;
      this.mode = 'P-A/C';
      this.set = this.defaultSet(this.patient.ibw);
      this.lim = this.defaultLimits();
      this.alarmVol = 6;
      this.alarms = {}; this.inactive = [];
      this.logs = [];
      this.last = null;                         // «Last Patient»
      this.chk = null; this.cal = null;
      this.lastSysCheck = null; this.lastCircuitTest = null; this.lastCal = {};
      this.o2up = null; this.neb = null; this.suction = null;
      this.pending = null;
      this.resetVent();
      this.resetMon();
      this.resetWave();
      this.sampleT = 0;
      this.emit('reset');
    }

    resetVent() {
      this.ph = 'exp'; this.phT = 0; this.cycT = 0; this.noBreathT = 0; this.spontGap = 0;
      this.V = 0; this.flow = 0; this.paw = 0; this.pawMeas = 0; this.flowMeas = 0; this.volWave = 0;
      this.drive = 0; this.eff = { active: false, t: 0, wait: 2, counted: false };
      this.cough = 0; this.cur = null; this.breaths = []; this.breathTimes = [];
      this.prvc = { dp: 5, n: 0 }; this.prvcA = { dp: 5, n: 0 };
      this.apnea = { on: false, spont: 0 };
      this.holdReq = false; this.holdT = 0; this.ehReq = false; this.ehT = 0;
      this.peakFlow = 0; this.cnt = {}; this.discT = 0; this.kinkBreaths = 0;
      this.fio2 = 21; this.fio2LowT = 0; this.fio2HighT = 0; this.pawHighT = 99;
      this.alarmTimer = 0; this.apneaEndT = 0;
      this.lowPawN = 0; this.tvNotReachedN = 0;
      this.breathCount = 0; this.trigFlash = 0;
    }
    resetMon() {
      this.autoHistory = [];
      this.mon = { ppeak: null, pmean: null, peep: null, tvi: null, tve: null, mve: null, ftotal: null,
                   cdyn: null, pplat: null, cstat: null, driving: null, peepi: null, ti: null, te: null };
    }
    resetWave() {
      this.wave = { paw: new Float32Array(WAVE_N), flow: new Float32Array(WAVE_N), vol: new Float32Array(WAVE_N), idx: 0, n: 0 };
    }

    /* ---------- Журнал ---------- */
    stamp() {
      const s = Math.floor(this.clock), m = Math.floor(s / 60);
      return String(m).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
    }
    addLog(type, text) {
      const e = { t: this.clock, ts: this.stamp(), type, text };
      this.logs.unshift(e);
      if (this.logs.length > 300) this.logs.pop();
      this.emit('log', e);
      return e;
    }

    /* ---------- Значения по умолчанию ---------- */
    defaultSet(ibw) {
      const s = {};
      Object.keys(PARAMS).forEach(k => { s[k] = PARAMS[k].def; });
      Object.assign(s, newPatientTiming(ibw));
      s.tv = s.tvapnea = tvFor(ibw);
      return s;
    }
    boundLimit(key, value) {
      const { min, max } = LIMITS[key];
      return clamp(value, min, max);
    }
    defaultLimits() {
      const s = this.set, pt = this.patient.ptype;
      const mv = x => Math.ceil(x * 10) / 10;
      return {
        pawHigh: LIMITS.pawHigh.def, pawLow: LIMITS.pawLow.def,
        tveHigh: this.boundLimit('tveHigh', s.tv * 2), tveLow: this.boundLimit('tveLow', Math.round(s.tv / 2)),
        mvHigh: this.boundLimit('mvHigh', mv(s.tv * s.f * 1.5 / 1000)),
        mvLow: this.boundLimit('mvLow', mv(s.tv * s.f * 0.5 / 1000)),
        ftotHigh: pt === 'infant' ? 70 : 40, ftotLow: null,
        tapnea: LIMITS.tapnea.def,
      };
    }
    autoLimits() {
      const m = this.mon;
      if (this.power !== 'vent' || !['tve','mve','ppeak','peep','ftotal'].every(k => Number.isFinite(m[k]))) return false;
      const history = this.autoHistory.filter(x => this.clock - x.t <= 60).slice(-8);
      const avg = k => history.length ? history.reduce((a,x)=>a+x[k],0)/history.length : m[k];
      const l = this.lim;
      l.tveHigh = this.boundLimit('tveHigh', Math.round(1.5 * avg('tve')));
      l.tveLow = this.boundLimit('tveLow', Math.round(0.5 * avg('tve')));
      l.mvHigh = this.boundLimit('mvHigh', r1(1.5 * avg('mve')));
      l.mvLow = this.boundLimit('mvLow', r1(0.6 * avg('mve')));
      l.pawHigh = this.boundLimit('pawHigh', Math.round(Math.max(avg('ppeak') + 10,35)));
      l.pawLow = avg('peep') < LIMITS.pawLow.min ? null : this.boundLimit('pawLow', Math.round(avg('peep')));
      l.ftotHigh = this.boundLimit('ftotHigh', Math.round(1.4 * avg('ftotal')));
      l.ftotLow = this.boundLimit('ftotLow', Math.round(0.6 * avg('ftotal')));
      if (l.tveHigh <= l.tveLow) l.tveLow = null;
      if (l.ftotHigh <= l.ftotLow) l.ftotLow = null;
      if (l.mvHigh <= l.mvLow) l.mvLow = r1(l.mvHigh - LIMITS.mvLow.min);
      l.tapnea = LIMITS.tapnea.def;
      this.addLog('action', 'Автоматическая установка пределов тревог');
      this.emit('change'); return true;
    }
    setLimit(key, val) {
      const def = LIMITS[key];
      if (!def || (val === null ? !def.off : !LIMIT_VALUES[key].includes(val))) return false;
      const pair = this.lim[def.pair];
      if (val != null && pair != null && (def.high ? val <= pair : val >= pair)) return false;
      if (key === 'pawHigh' && this.paramKeys().includes('dpinsp') && val < this.set.dpinsp + 5) return false;
      this.lim[key] = val;
      this.addLog('action', 'Предел ' + key + ' = ' + (val == null ? 'OFF' : val));
      this.emit('change'); return true;
    }

    /* ---------- Питание ---------- */
    get onBattery() { return !this.ac; }
    powerPress() {
      if (this.power === 'off') {
        if (!this.ac && !this.battPresent) return false;
        this.power = 'booting'; this.bootT = 0;
        this.addLog('sys', 'Включение аппарата');
        this.emit('change'); return true;
      }
      return false;
    }
    enterStandby() {
      if (this.power !== 'vent') return false;
      this.power = 'standby';
      this.snapshotLast();
      this.ph = 'exp'; this.paw = 0; this.flow = 0; this.V = 0;
      this.suction = null; this.o2up = null; this.neb = null;
      this.holdReq = false; this.ehReq = false;
      this.alarms = {}; this.inactive = [];
      this.addLog('action', 'Переход в режим ожидания (Standby)');
      this.emit('change'); return true;
    }
    powerOff() {
      if (this.power !== 'standby') return false;
      this.power = 'off'; this.chk = null; this.cal = null; this.alarms = {};
      this.addLog('sys', 'Аппарат выключен');
      this.emit('change'); return true;
    }
    setAC(v) {
      this.ac = v;
      this.addLog('sys', v ? 'Внешнее питание подключено' : 'Внешнее питание отключено');
      if (!v && this.power !== 'off' && !this.battPresent) this.forceOff('Power Failure');
      this.emit('change');
    }
    forceOff(why) {
      this.power = 'off'; this.alarms = {}; this.chk = null; this.cal = null;
      this.addLog('alarm', 'Аппарат отключился: ' + why);
      this.emit('forceoff', why); this.emit('change');
    }

    /* ---------- Пациент и запуск вентиляции ---------- */
    snapshotLast() {
      this.last = JSON.parse(JSON.stringify({ mode: this.mode, set: this.set, lim: this.lim, patient: this.patient }));
    }
    startQuick(ibwKey) {
      if (this.power !== 'standby') return false;
      const q = QUICK[ibwKey]; if (!q) return false;
      this.clearClinicalCase();
      this.patient = { sex: 'm', height: null, ibw: q.ibw, ptype: q.ptype };
      this.set = this.defaultSet(q.ibw);
      Object.assign(this.set, { tv: q.tv, f: q.f, tvapnea: q.tv, fapnea: q.f });
      this.mode = 'PRVC';
      this.lim = this.defaultLimits();
      this.emit('newpatient');
      this.beginVent('Quick Vent, IBW ' + q.ibw + ' кг: PRVC, TV ' + q.tv + ' мл, f ' + q.f);
      return true;
    }
    startNew(cfg) {
      const c = cfg.caseId ? CV1.CLINICAL?.get(cfg.caseId) : null;
      if (cfg.caseId && !c) return false;
      if (c) cfg = {sex:c.sex,height:c.height,mode:c.vent.mode};
      const mode = cfg.mode || 'P-A/C';
      if (this.power !== 'standby' || !Object.hasOwn(MODES, mode)) return false;
      const ibw = clamp(cfg.ibw != null ? cfg.ibw : ibwFor(cfg.sex, cfg.height), 3, 139);
      const set = this.defaultSet(ibw);
      if (mode === 'DuoVent') set.thigh = set.tinsp;
      if (c) {
        for (const [key,value] of Object.entries(c.vent.settings)) {
          if (!MODES[mode].params.includes(key) || !PARAM_VALUES[key].includes(value)) return false;
          set[key]=value;
        }
      }
      if (this.settingsError(mode, set)) return false;
      this.clearClinicalCase();
      if(c){
        this.setLungPreset(c.base);this.clinicalCase=c;
        Object.assign(this.lung,c.lung,{ru:c.title,leak:0});
        Object.assign(this.faults,c.faults);
      }
      this.patient = { sex: cfg.sex, height: cfg.height || null, ibw, ptype: cfg.ptype || ptypeFor(ibw) };
      this.set = set;
      this.mode = mode;
      this.lim = this.defaultLimits();
      this.emit('newpatient');
      this.beginVent((c?'Клинический пациент: '+c.title+' · ':'New Patient: ') + this.mode + ', IBW ' + ibw.toFixed(1) + ' кг, тип ' + this.patient.ptype);
      return true;
    }
    startLast() {
      if (this.power !== 'standby' || !this.last) return false;
      const l = JSON.parse(JSON.stringify(this.last));
      this.patient = l.patient; this.set = l.set; this.mode = l.mode; this.lim = l.lim;
      this.beginVent('Last Patient: ' + this.mode);
      return true;
    }
    beginVent(text) {
      this.power = 'vent'; this.chk = null; this.cal = null;
      this.resetVent(); this.resetMon(); this.resetWave();
      this.fio2 = this.faults.o2Lost ? 21 : this.set.o2;
      this.V = this.basePressure * this.lung.C;         // равновесие при PEEP
      this.paw = this.basePressure;
      this.alarms = {}; this.inactive = [];
      this.addLog('action', 'Запуск вентиляции — ' + text);
      this.emit('startvent'); this.emit('change');
    }
    setPatient(sex, height, ibw) {   // «Same Patient»: не меняет TV, f и пределы
      this.patient.sex = sex; this.patient.height = height;
      this.patient.ibw = ibw != null ? ibw : ibwFor(sex, height);
      this.addLog('action', 'Same Patient: IBW ' + this.patient.ibw + ' кг');
      this.emit('change');
    }

    /* ---------- Параметры вентиляции ---------- */
    paramKeys() {
      return MODES[this.mode].params.filter(key => this.set.apneaVent || !['tvapnea', 'fapnea', 'apneaTinsp'].includes(key));
    }
    stepParam(key, value, direction) { return nextValue(key, value, direction); }
    settingsError(mode, set) {
      const kind = MODES[mode].kind;
      if (kind === 'aprv' && set.phigh <= set.plow) return 'Plow должно быть меньше Phigh';
      if (kind === 'duo' && set.phigh <= set.peep) return 'PEEP должно быть меньше Phigh';
      if ((kind === 'simv' || kind === 'psvst') && set.tinsp >= 60 / set.f) return 'Tinsp должно быть меньше длительности цикла 60 / f';
      if (kind === 'duo' && set.thigh > 60 / set.f - .2) return 'Thigh должно оставлять не менее 0,20 с для фазы низкого давления в учебной модели';
      if (kind === 'cpap' && set.apneaVent && set.apneaTinsp >= 60 / set.fapnea) return 'Apnea Tinsp должно быть меньше длительности цикла 60 / fapnea';
      return '';
    }
    paramError(key, value) {
      if (!this.paramKeys().includes(key)) return 'Параметр недоступен в текущем режиме';
      if (!PARAM_VALUES[key].includes(value)) return 'Значение вне допустимого диапазона или шага';
      return this.settingsError(this.mode, { ...this.set, [key]: value });
    }
    setParam(key, val) {
      if (this.paramError(key, val)) return false;
      this.set[key] = val;
      if (key === 'tv' && MODES[this.mode].mand === 'prvc') this.prvc.n = Math.min(this.prvc.n, 3);
      if (key === 'apneaVent' && !val) this.apnea = { on: false, spont: 0 };
      this.addLog('action', 'Параметр ' + PARAMS[key].label + ' = ' + this.fmtParam(key, val));
      this.emit('change');
      return true;
    }
    fmtParam(key, v) { return formatParam(PARAMS[key], v); }
    setMode(m) {
      if (!Object.hasOwn(MODES, m) || this.power !== 'vent' || this.settingsError(m, this.set)) return false;
      this.mode = m;
      this.prvc = { dp: 5, n: 0 }; this.apnea = { on: false, spont: 0 };
      this.ph = 'exp'; this.phT = 0; this.cycT = 0; this.spontGap = 0; this.noBreathT = 0; this.cur = null;
      this.holdReq = false; this.ehReq = false;
      this.breaths = []; this.breathTimes = []; this.cnt = {}; this.apneaEndT = 0;
      this.resetMon();
      this.addLog('action', 'Режим вентиляции: ' + m);
      this.emit('change'); return true;
    }

    /* ---------- Тревоги ---------- */
    isTech(id) { const c = ALARMS[id].cat; return c === 'power'; }
    raise(id) {
      if (this.alarms[id]) return;
      if (this.suction && this.suction.stage === 'disc' && !this.isTech(id)) return;
      const def = ALARMS[id];
      this.alarms[id] = { id, name: def.name, pri: def.pri, t0: this.clock };
      this.addLog('alarm', def.pri === 'H' ? '!!! ' + def.name : def.pri === 'M' ? '!! ' + def.name : '! ' + def.name);
      this.emit('alarm', { id, on: true }); this.emit('change');
    }
    clearAlarm(id) {
      const a = this.alarms[id]; if (!a) return;
      delete this.alarms[id];
      this.inactive.unshift({ id, name: a.name, pri: a.pri, t0: a.t0, t1: this.clock });
      if (this.inactive.length > 10) this.inactive.pop();
      this.emit('alarm', { id, on: false }); this.emit('change');
    }
    setAlarm(id, on) { on ? this.raise(id) : this.clearAlarm(id); }
    get activeList() {
      const o = { H: 0, M: 1, L: 2 };
      return Object.values(this.alarms).sort((a, b) => o[a.pri] - o[b.pri] || a.t0 - b.t0);
    }
    get topPri() { const l = this.activeList; return l.length ? l[0].pri : null; }
    resetInactive() { this.inactive = []; this.emit('change'); }
    toggleAudioPause() {
      if (this.power === 'off' || this.power === 'booting') return false;
      this.audioPause = this.audioPause > 0 ? 0 : 120;
      this.addLog('action', this.audioPause > 0 ? 'Звук тревоги приостановлен на 120 с' : 'Пауза звука тревоги отменена');
      this.emit('change'); return true;
    }
    toggleLock() {
      if (this.power === 'off') return false;
      this.lock = !this.lock; this.addLog('action', this.lock ? 'Экран заблокирован' : 'Экран разблокирован');
      this.emit('change'); return true;
    }

    /* ---------- Респираторные инструменты ---------- */
    get kind() { return MODES[this.mode].kind; }
    get basePressure() { return this.kind === 'aprv' ? this.set.plow : this.set.peep; }
    get isCpapNoApnea() { return this.kind === 'cpap' && !this.apnea.on; }
    manualBreath() {
      if (this.power !== 'vent') return { ok: false, msg: 'Недоступно в режиме ожидания' };
      if (this.suction && this.suction.stage === 'disc') return { ok: false, msg: 'Идёт санация' };
      if (this.isCpapNoApnea) return { ok: false, msg: 'Ручной вдох недоступен в CPAP' };
      if (this.kind === 'duo' || this.kind === 'aprv') return { ok: false, msg: 'Не поддерживается в учебной модели этого режима' };
      if (this.ph !== 'exp') return { ok: false, msg: 'Ручной вдох возможен только на выдохе' };
      this.startInsp('manual');
      this.addLog('action', 'Ручной вдох');
      return { ok: true };
    }
    inspHoldDown() {
      if (this.power !== 'vent') return { ok: false, msg: 'Недоступно в режиме ожидания' };
      if (this.isCpapNoApnea) return { ok: false, msg: 'Пауза на вдохе недоступна в CPAP' };
      if (this.kind === 'duo' || this.kind === 'aprv') return { ok: false, msg: 'Не поддерживается в этом режиме' };
      if (this.holdLockBreath === this.breathCount) return { ok: false, msg: 'Между паузами должен быть выдох' };
      if (this.ph === 'exp') { const r = this.manualBreath(); if (!r.ok) return r; }
      this.mon.pplat = this.mon.cstat = this.mon.driving = null;
      this.holdReq = true; return { ok: true };
    }
    inspHoldUp() {
      this.holdReq = false;
      if (this.ph === 'hold') this.endHold();
    }
    endHold() {
      this.holdLockBreath = this.breathCount;
      this.addLog('action', 'Пауза на вдохе: Pplat ' + (this.mon.pplat != null ? this.mon.pplat.toFixed(0) : '—') + ', Cstat ' + (this.mon.cstat != null ? this.mon.cstat.toFixed(0) : '—'));
      this.endInsp(true);
    }
    expHoldDown() {
      this.mon.peepi = null;
      if (this.power !== 'vent') return { ok: false, msg: 'Недоступно в режиме ожидания' };
      if (this.isCpapNoApnea) return { ok: false, msg: 'Пауза на выдохе недоступна в CPAP' };
      if (this.kind === 'duo' || this.kind === 'aprv') return { ok: false, msg: 'Не поддерживается в этом режиме' };
      this.ehReq = true; return { ok: true };
    }
    expHoldUp() { this.ehReq = false; if (this.ph === 'ehold') { this.addLog('action', 'Пауза на выдохе: PEEPi ' + (this.mon.peepi != null ? this.mon.peepi.toFixed(1) : '—')); this.ph = 'exp'; this.phT = 99; } }

    o2Enrich(dur) {
      if (this.power !== 'vent') return { ok: false, msg: 'Недоступно в режиме ожидания' };
      if (this.faults.o2Lost) return { ok: false, msg: 'Подача O₂ отсутствует' };
      if (this.o2up) { this.o2up = null; this.addLog('action', 'Обогащение O₂ остановлено'); this.emit('change'); return { ok: true, msg: 'O₂↑ остановлено' }; }
      this.o2up = { t: dur || 120, dur: dur || 120 };
      this.addLog('action', 'Обогащение O₂ (O₂↑) ' + this.o2up.dur + ' с'); this.emit('change');
      return { ok: true };
    }
    suctionStart(dur) {
      if (this.power !== 'vent') return { ok: false, msg: 'Недоступно в режиме ожидания' };
      if (this.suction) return { ok: false, msg: 'Санация уже идёт' };
      this.suction = { stage: 'pre', t: dur || 120, dur: dur || 120 };
      this.o2up = { t: dur || 120, dur: dur || 120 };
      this.addLog('action', 'Санация: пред-обогащение O₂'); this.emit('change'); return { ok: true };
    }
    suctionDisconnect() {
      if (!this.suction || this.suction.stage !== 'pre') return false;
      this.suction.early = !!(this.o2up && this.o2up.t > 0);
      this.suction.stage = 'disc'; this.o2up = null;
      this.ph = 'exp'; this.cur = null;
      Object.keys(this.alarms).forEach(id => { if (!this.isTech(id)) delete this.alarms[id]; });
      this.addLog('action', 'Санация: пациент отсоединён, вентиляция остановлена'); this.emit('change'); return true;
    }
    suctionReconnect() {
      if (!this.suction || this.suction.stage !== 'disc') return false;
      this.suction.stage = 'post'; this.suction.t = this.suction.dur;
      this.o2up = { t: this.suction.dur, dur: this.suction.dur };
      this.cycT = 99; this.phT = 99;
      this.addLog('action', 'Санация: контур подсоединён, пост-обогащение O₂'); this.emit('change'); return true;
    }
    suctionCancel() { this.suction = null; this.o2up = null; this.emit('change'); }
    nebStart(min) {
      if (this.power !== 'vent') return { ok: false, msg: 'Недоступно в режиме ожидания' };
      this.neb = { t: min * 60, total: min * 60 };
      this.addLog('action', 'Небулайзер: ' + min + ' мин'); this.emit('change'); return { ok: true };
    }
    nebStop() { this.neb = null; this.addLog('action', 'Небулайзер остановлен'); this.emit('change'); }

    /* ---------- Самотесты и калибровка ---------- */
    startCheck(kind) {
      if (this.power !== 'standby') return false;
      const items = (kind === 'circuit' ? CIRCUIT_ITEMS : SYS_ITEMS).map(i => Object.assign({ result: null, value: null }, i));
      this.chk = { kind, stage: 'prompt', items, idx: 0, t: 0, overall: null };
      this.addLog('action', kind === 'circuit' ? 'Запуск Circuit Test' : 'Запуск System Check');
      this.emit('change'); return true;
    }
    checkContinue() { if (this.chk && this.chk.stage === 'prompt') { this.chk.stage = 'running'; this.chk.t = 0; this.emit('change'); } }
    checkSkip() {
      const c = this.chk; if (!c || c.stage !== 'running') return;
      c.items[c.idx].result = 'Cancelled'; c.idx++; c.t = 0; if (c.idx >= c.items.length) this.finishCheck(); this.emit('change');
    }
    checkStop() {
      const c = this.chk; if (!c || c.stage !== 'running') return;
      for (let i = c.idx; i < c.items.length; i++) c.items[i].result = 'Cancelled';
      this.finishCheck(); this.emit('change');
    }
    checkClose() { this.chk = null; this.emit('change'); }
    leakMlMin() { return this.faults.disc ? 60000 : Math.round(40 + this.lung.leak * Math.sqrt(30) * 1000); }
    itemResult(it) {
      const lm = this.leakMlMin();
      switch (it.key) {
        case 'o2flow': case 'o2sens':
          return this.faults.o2Lost ? { result: 'Insufficient oxygen supply' } : { result: 'Passed' };
        case 'leak': return { result: lm > 300 ? 'Failed' : 'Passed', value: lm > 9999 ? '>9999' : String(lm) };
        case 'compl': return { result: this.faults.disc ? 'Failed' : 'Passed', value: this.faults.disc ? '—' : '1.9' };
        case 'resist': return { result: this.faults.kink ? 'Failed' : 'Passed', value: this.faults.kink ? '38.0' : '4.6' };
        default: return { result: 'Passed' };
      }
    }
    finishCheck() {
      const c = this.chk; c.stage = 'done';
      const rs = c.items.map(i => i.result);
      const failed = rs.some(r => r === 'Failed' || r === 'Insufficient oxygen supply');
      const cancelled = rs.some(r => r === 'Cancelled');
      const leakItem = c.items.find(i => i.key === 'leak');
      if (leakItem && leakItem.result === 'Failed' && this.leakMlMin() > 1000) c.overall = c.kind === 'circuit' ? 'Failed' : 'Large Leakage, Mechanical Ventilation Disabled';
      else if (failed) c.overall = c.kind === 'circuit' ? 'Failed' : (rs.every(r => r !== 'Passed') ? 'Failed' : 'Mechanical Ventilation Disabled');
      else if (cancelled) c.overall = rs.every(r => r === 'Cancelled') ? 'Cancelled' : 'Partially Passed';
      else c.overall = 'Passed';
      const res = { overall: c.overall, passed: c.overall === 'Passed', t: this.clock };
      if (c.kind === 'circuit') this.lastCircuitTest = res; else this.lastSysCheck = res;
      this.addLog('action', (c.kind === 'circuit' ? 'Circuit Test' : 'System Check') + ': ' + c.overall);
    }
    startCal(kind) {
      if (this.power !== 'standby') return false;
      this.cal = { kind, stage: kind === 'flow' ? 'reverse' : 'running', t: 0, result: null };
      this.addLog('action', 'Калибровка: ' + (kind === 'o2' ? 'O₂%' : 'датчик потока')); this.emit('change'); return true;
    }
    calAdvance() { if (this.cal && this.cal.stage === 'reverse') { this.cal.stage = 'forward'; this.cal.t = 0; this.emit('change'); } }
    calClose() { this.cal = null; this.emit('change'); }

    /* ---------- Цикл моделирования ---------- */
    update(realDt) {
      this.acc += Math.min(realDt, 0.25);
      let n = 0;
      while (this.acc >= DT && n < 20) { this.step(DT); this.acc -= DT; n++; }
    }

    step(dt) {
      this.clock += dt;
      this.sysStep(dt);
      if (this.power === 'vent') {
        this.ventStep(dt);
        this.alarmTimer += dt;
        if (this.alarmTimer >= 0.1) { this.alarmTimer = 0; this.evalAlarms(); }
      } else {
        this.paw = 0; this.pawMeas = 0; this.flow = 0; this.flowMeas = 0; this.volWave = 0;
        this.alarmTimer += dt;
        if (this.alarmTimer >= 0.1) { this.alarmTimer = 0; if (this.power === 'standby') this.evalPowerAlarms(); }
        this.pushSample();
      }
      this.emit('phys-step', dt);
    }

    sysStep(dt) {
      // загрузка
      if (this.power === 'booting') {
        this.bootT += dt;
        if (this.bootT >= 3.5) { this.power = 'standby'; this.addLog('sys', 'Самопроверка пройдена, режим ожидания'); this.emit('change'); }
      }
      // батарея
      if (this.power !== 'off') {
        const ratePerSec = 100 / (280 * 60);
        if (!this.ac) {
          this.batt = Math.max(0, this.batt - ratePerSec * this.battAccel * dt);
          if (this.batt < 11 && this.runOutT == null) this.runOutT = 300;
          if (this.runOutT != null) {
            this.runOutT -= dt;
            if (this.runOutT <= 0 || this.batt <= 0) { this.runOutT = null; this.forceOff('Battery Running Out'); return; }
          }
        } else {
          this.batt = Math.min(100, this.batt + (100 / (3 * 3600)) * this.battAccel * dt);
          this.runOutT = null;
        }
      }
      if (this.audioPause > 0) { this.audioPause = Math.max(0, this.audioPause - dt); if (this.audioPause === 0) this.emit('change'); }
      // таймеры инструментов
      if (this.o2up) { this.o2up.t -= dt; if (this.o2up.t <= 0) { const wasPost = this.suction && this.suction.stage === 'post'; this.o2up = null; if (wasPost) this.suction = null; this.emit('change'); } }
      if (this.neb) { this.neb.t -= dt; if (this.neb.t <= 0) { this.neb = null; this.addLog('action', 'Небулайзер завершён'); this.emit('change'); } }
      if (this.suction && this.suction.stage === 'pre' && !this.o2up) { /* пред-обогащение закончилось — ждём отсоединения */ }
      // самотест
      const c = this.chk;
      if (c && c.stage === 'running') {
        c.t += dt;
        if (c.t >= 1.0) {
          const it = c.items[c.idx]; const r = this.itemResult(it);
          it.result = r.result; it.value = r.value || null; c.idx++; c.t = 0;
          if (c.idx >= c.items.length) this.finishCheck();
          this.emit('change');
        }
      }
      const k = this.cal;
      if (k && (k.stage === 'running' || k.stage === 'forward')) {
        k.t += dt;
        const need = k.kind === 'o2' ? 6 : 3;
        if (k.t >= need) {
          k.stage = 'done';
          k.result = (k.kind === 'o2' && this.faults.o2Lost) ? 'Failed' : 'Passed';
          this.lastCal[k.kind] = k.result; this.addLog('action', 'Калибровка ' + k.kind + ': ' + k.result); this.emit('change');
        }
      }
    }

    /* ---------- Усилия пациента ---------- */
    effortStep(dt) {
      const L = this.lung, e = this.eff;
      let drive = 0, spike = 0;
      if (e.active) {
        e.t += dt; const ph = e.t / L.effortTi;
        if (ph >= 1) e.active = false; else drive = L.drive * Math.sin(Math.PI * ph);
      }
      if (!e.active && L.effortRate > 0) {
        e.wait -= dt;
        if (e.wait <= 0) { e.active = true; e.t = 0; e.counted = false; e.wait = (60 / L.effortRate) * (0.9 + 0.2 * this.rand()) - L.effortTi; if (e.wait < 0.2) e.wait = 0.2; }
      }
      if (this.cough > 0) {
        this.cough -= dt; const x = clamp(this.cough / 0.6, 0, 1); const s = Math.sin(Math.PI * (1 - x));
        drive -= 35 * s * s; spike = 30 * s * s;
      }
      this.drive = drive; this.spike = spike;
    }
    startCough() { this.cough = 0.6; this.addLog('sim', 'Пациент кашляет'); }

    /* ---------- Основной цикл вентиляции ---------- */
    ventStep(dt) {
      const s = this.set;
      const susp = this.suction && this.suction.stage === 'disc';
      this.effortStep(dt);
      this.phT += dt;
      if (!susp) {
        this.cycT += dt; this.noBreathT += dt; this.spontGap += dt;
        if (this.ph !== 'hold' && this.ph !== 'ehold') this.modeLogic(dt);
        else this.holdLogic(dt);
      }
      // команда давления и динамика клапана
      const pCmd = susp ? 0 : this.pressureCmd();
      this.paw += (pCmd - this.paw) * Math.min(1, dt / 0.03);
      this.lungStep(dt, susp);
      // измеряемые значения
      const leakLpm = this.faults.disc ? 0 : this.lung.leak * Math.sqrt(Math.max(this.paw, 0));
      if (this.faults.disc) {
        this.pawMeas = Math.min(this.paw, 0.6) + this.spike * 0.1;
        this.flowMeas = this.ph === 'insp' ? 55 : this.flow * 60;
      } else {
        this.pawMeas = this.paw + this.spike;
        this.flowMeas = this.flow > 0 && (this.ph === 'insp') ? this.flow * 60 + leakLpm : this.flow * 60;
      }
      this.leakLpm = leakLpm;
      // накопление параметров дыхания
      const b = this.cur;
      if (b) {
        if (this.ph === 'insp' || this.ph === 'hold') {
          b.ppeak = Math.max(b.ppeak, this.pawMeas);
          if (this.flowMeas > 0 && this.ph === 'insp') b.tvi += this.flowMeas / 60 * dt * 1000;
        } else if (this.ph === 'exp') {
          if (this.flow < 0) b.tve += -this.flow * dt * 1000;
          b.peepEnd = this.pawMeas; b.teT += dt;
        }
        b.pawSum += this.pawMeas * dt; b.dur += dt;
      }
      if (this.pawMeas > this.lim.pawHigh) this.pawHighT = 0; else this.pawHighT += dt;
      // FiO2
      let tgt = this.faults.o2Lost ? 21 : this.set.o2;
      if (this.o2up && !this.faults.o2Lost) tgt = Math.min(100, this.set.o2 + (this.patient.ptype === 'infant' ? 40 : 60));
      this.fio2 += (tgt - this.fio2) * (1 - Math.exp(-dt / 6));
      if (this.o2up && this.faults.o2Lost) { this.o2up = null; this.addLog('alarm', 'O₂↑ прервано: отсутствует подача O₂'); }
      if (this.faults.disc) this.discT += dt; else this.discT = 0;
      this.pushSample();
    }

    pressureCmd() {
      const s = this.set;
      const base = this.basePressure;
      if (this.ph === 'hold' || this.ph === 'ehold') return this.V / this.lung.C;
      if (this.ph === 'insp') {
        const tau = Math.max(s.tslope / 1000 / 3, 0.006);
        const rise = 1 - Math.exp(-this.phT / tau);
        return base + this.dpUsed * rise;
      }
      return base;
    }

    lungStep(dt, susp) {
      const L = this.lung;
      if (this.ph === 'hold' || this.ph === 'ehold') { this.flow = 0; return; }
      const Paw = (this.faults.disc || susp) ? 0 : this.paw;
      const Peq = Paw + this.drive;
      const Veq = Math.max(0, L.C * Peq);
      const Rt = L.R * (Veq < this.V ? (L.RexpFactor || 1) : 1) * (this.faults.kink ? 12 : 1);
      const tau = Math.max(Rt * L.C / 1000, 0.004);
      const V0 = this.V;
      this.V = V0 + (Veq - V0) * (1 - Math.exp(-dt / tau));
      this.flow = (this.V - V0) / 1000 / dt;     // л/с
    }

    /* ---------- Логика режимов ---------- */
    trigDetected() {
      const ft = this.set.ftrig;
      return ft > 0 && this.ph === 'exp' && this.phT > 0.3 && (this.flow * 60) > ft;
    }
    tcycle() { return 60 / Math.max(this.set.f, 1); }

    modeLogic(dt) {
      const s = this.set, k = this.kind, tc = this.tcycle();
      const lim = this.lim;
      // подсчёт усилий пациента в двухуровневых режимах и CPAP
      if (this.eff.active && !this.eff.counted && s.ftrig > 0 && (this.flow * 60) > s.ftrig && this.ph !== 'hold') {
        if (k === 'duo' || k === 'aprv') { this.eff.counted = true; this.noteBreath(); this.spontGap = 0; this.trigFlash = 0.5; }
      }
      if (this.trigFlash > 0) this.trigFlash -= dt;

      if (this.ph === 'insp') {
        const b = this.cur;
        // конец вдоха
        let end = false;
        const type = this.brType;
        if (type === 'ps') {
          const ex = s.exp > 0 ? s.exp / 100 : 0.25;
          this.peakFlow = Math.max(this.peakFlow, this.flow * 60);
          const tmax = k === 'psvst' ? s.timax : this.patient.ptype === 'adult' ? 4 : 1.5;
          if (this.phT > 0.25 && (this.flow * 60) <= ex * this.peakFlow) end = true;
          if (this.phT >= tmax) end = true;
        } else if (this.phT >= this.Ti) end = true;
        if (this.pawMeas >= lim.pawHigh && this.phT > 0.05) { end = true; this.pawCut = true; }
        if (end) this.endInsp(false);
        return;
      }
      if (this.ph !== 'exp') return;

      const trig = this.trigDetected();
      const gate = (type) => this.startInspGate(type);
      switch (k) {
        case 'ac':
          if (this.cycT >= tc || (trig && s.assist && this.cycT > 0.25 * tc)) { if (trig && s.assist) this.trigFlash = 0.5; gate('mand'); }
          break;
        case 'simv': {
          const win = Math.min(this.patient.ptype === 'adult' ? 5 : 1.5, tc);
          const inWin = this.cycT >= tc - win;
          if (this.cycT >= tc) gate('mand');
          else if (trig) { this.trigFlash = 0.5; gate(inWin ? 'mand' : 'ps'); }
          break;
        }
        case 'cpap':
          if (this.apnea.on && this.cycT >= 60 / s.fapnea && !trig) { this.cycT = 0; gate('apnea'); }
          else if (trig) { this.trigFlash = 0.5; gate('ps'); }
          break;
        case 'psvst':
          if (trig) { this.trigFlash = 0.5; gate('ps'); }
          else if (this.cycT >= tc) { gate('mand'); }
          break;
        case 'duo': case 'aprv': {
          const tlow = k === 'aprv' ? s.tlow : Math.max(0.2, tc - s.thigh);
          if (this.phT >= tlow) gate('level');
          break;
        }
      }
      // апноэ
      if (k === 'cpap') this.apneaLogic();
    }

    apneaLogic() {
      const s = this.set, lim = this.lim;
      if (!this.apnea.on && this.spontGap >= lim.tapnea && s.apneaVent) {
        this.apnea.on = true; this.apnea.spont = 0; this.prvcA = { dp: 5, n: 0 }; this.cycT = 99;
        this.addLog('sim', 'Включилась апноэ-вентиляция');
      }
    }

    startInspGate(type) {
      if (this.ehReq && this.ph === 'exp' && type !== 'manual') {
        this.ph = 'ehold'; this.ehT = 0; return;
      }
      this.startInsp(type);
    }

    noteBreath() {
      this.breathTimes.push(this.clock);
      if (this.breathTimes.length > 8) this.breathTimes.shift();
      const bt = this.breathTimes;
      if (bt.length >= 2) {
        const n = Math.min(4, bt.length - 1);
        this.mon.ftotal = Math.round(60 / ((bt[bt.length - 1] - bt[bt.length - 1 - n]) / n));
      }
    }

    startInsp(type) {
      this.finishBreath();
      const s = this.set, k = this.kind, tc = this.tcycle();
      this.ph = 'insp'; this.phT = 0; this.brType = type; this.pawCut = false; this.peakFlow = 0;
      this.noteBreath(); this.noBreathT = 0;
      this.breathCount++;
      const mandLike = type !== 'ps' && type !== 'level';
      let dp, Ti;
      const mandKind = MODES[this.mode].mand;
      const maxDp = Math.max(3, this.lim.pawHigh - 10 - s.peep);
      if (type === 'ps') {
        dp = s.dpsupp; Ti = 99; this.spontGap = 0;
        if (this.apnea.on) { this.apnea.spont++; if (this.apnea.spont >= 2) { this.apnea.on = false; this.apneaEndT = 10; this.addLog('sim', 'Апноэ-вентиляция завершена'); } }
      } else if (type === 'apnea') {
        dp = Math.min(this.prvcA.dp, maxDp); Ti = s.apneaTinsp;
      } else if (type === 'level') {
        dp = s.phigh - this.basePressure; Ti = s.thigh; this.cycT = 0; this.spontGap = 0;
      } else { // mand / manual
        this.cycT = 0;
        if (k === 'psvst') { dp = s.dpsupp; Ti = s.tinsp; }
        else {
          dp = mandKind === 'prvc' ? Math.min(this.prvc.dp, maxDp) : s.dpinsp;
          Ti = (k === 'ac') ? tc / (1 + s.ie) : s.tinsp;
        }
        if (type === 'manual' && k === 'cpap') { dp = Math.min(this.prvcA.dp, maxDp); Ti = s.apneaTinsp; }
        this.spontGap = 0;
      }
      this.dpUsed = Math.max(0, dp);
      this.Ti = Ti;
      this.cur = { type, mech: mandLike || type === 'level', t0: this.clock, V0: this.V, ppeak: 0, pawSum: 0, dur: 0,
                   tvi: 0, tve: 0, peepEnd: this.pawMeas, teT: 0, dp: this.dpUsed, ti: 0 };
      if (this.kind === 'aprv' || this.kind === 'duo') this.cur.mech = true;
    }

    endInsp(afterHold) {
      if (!afterHold && this.holdReq && this.brType !== 'ps' && this.brType !== 'level') {
        this.ph = 'hold'; this.holdT = 0; return;
      }
      if (this.cur) this.cur.ti = this.phT;
      this.ph = 'exp'; this.phT = 0;
    }

    passiveManeuver() {
      return !this.faults.disc && !this.faults.kink && !(this.suction && this.suction.stage === 'disc') &&
        this.lung.effortRate === 0 && !this.eff.active && this.cough <= 0 && this.lung.leak === 0;
    }

    holdLogic(dt) {
      if (this.ph === 'hold') {
        this.holdT += dt;
        if (this.holdT >= 0.8 && this.cur && this.passiveManeuver()) {
          this.mon.pplat = this.paw;
          // Actual lung volume, not circuit flow that may include leakage.
          // V0/C represents total end-expiratory pressure at the preceding breath start.
          const totalPeep = this.cur.V0 / this.lung.C;
          const dp = this.paw - totalPeep;
          const tv = this.V - this.cur.V0;
          this.mon.cstat = dp > .5 && tv > 0 ? tv / dp : null;
          this.mon.driving = this.mon.cstat !== null ? dp : null;
        }
        if (!this.passiveManeuver()) this.mon.pplat = this.mon.cstat = this.mon.driving = null;
        if (this.holdT >= 15) { this.holdReq = false; this.endHold(); }
      } else if (this.ph === 'ehold') {
        this.ehT += dt;
        if (this.ehT >= 1.0 && this.passiveManeuver()) this.mon.peepi = Math.max(0, this.paw - this.basePressure);
        if (!this.passiveManeuver()) this.mon.peepi = null;
        if (!this.ehReq || this.ehT >= 30) { this.ehReq = false; this.expHoldUp(); }
      }
    }

    /* завершение дыхания: расчёт мониторируемых величин и PRVC-адаптация */
    finishBreath() {
      const b = this.cur; if (!b) return;
      this.cur = null;
      const s = this.set;
      b.te = b.teT; b.pmean = b.dur > 0 ? b.pawSum / b.dur : 0;
      b.cdyn = b.ppeak - b.peepEnd > 0.5 ? b.tve / (b.ppeak - b.peepEnd) : null;
      this.breaths.push(b); if (this.breaths.length > 12) this.breaths.shift();
      const m = this.mon;
      m.ppeak = b.ppeak; m.pmean = b.pmean; m.peep = b.peepEnd; m.tvi = b.tvi; m.tve = b.tve;
      m.cdyn = b.cdyn; m.ti = b.ti; m.te = b.te;
      const last = this.breaths.slice(-3);
      const tvAvg = last.reduce((a, x) => a + x.tve, 0) / last.length;
      const ft = m.ftotal != null ? m.ftotal : s.f;
      m.mve = tvAvg * ft / 1000;
      this.autoHistory.push({t:this.clock,tve:m.tve,mve:m.mve,ppeak:m.ppeak,peep:m.peep,ftotal:ft});
      if(this.autoHistory.length>8) this.autoHistory.shift();
      // PRVC-адаптация
      const mandKind = MODES[this.mode].mand;
      const maxDp = Math.max(3, this.lim.pawHigh - 10 - s.peep);
      if (b.type === 'mand' && mandKind === 'prvc') this.adapt(this.prvc, b, s.tv, maxDp);
      if (b.type === 'apnea') this.adapt(this.prvcA, b, s.tvapnea, maxDp);
      this.breathAlarms(b);
    }
    adapt(ctrl, b, target, maxDp) {
      if (this.faults.disc) return;               // при разъединении контура адаптация не выполняется
      const inc = ctrl.n < 3 ? 10 : 3;
      let want;
      if (b.tve < 2) want = ctrl.dp + inc; else want = ctrl.dp * target / b.tve;
      ctrl.dp = clamp(want, Math.max(3, ctrl.dp - inc), Math.min(maxDp, ctrl.dp + inc));
      ctrl.dp = Math.min(ctrl.dp, maxDp);
      ctrl.n++;
    }

    /* счётчики для тревог по дыханиям */
    breathAlarms(b) {
      const lim = this.lim, s = this.set, c = this.cnt, m = this.mon;
      const useAll = this.kind === 'cpap' || this.kind === 'psvst';
      const eligible = b.mech || useAll;
      const inc = (key, cond) => { c[key] = cond ? (c[key] || 0) + 1 : 0; };
      if (eligible) {
        inc('tveHigh', lim.tveHigh != null && b.tve > lim.tveHigh);
        inc('tveLow', lim.tveLow != null && b.tve < lim.tveLow);
        inc('ftotHigh', lim.ftotHigh != null && (m.ftotal || 0) > lim.ftotHigh);
        inc('ftotLow', lim.ftotLow != null && m.ftotal != null && m.ftotal < lim.ftotLow);
      }
      c.mvHigh = lim.mvHigh != null && m.mve > lim.mvHigh;
      c.mvLow = lim.mvLow != null && m.mve < lim.mvLow;
      inc('pawLow', lim.pawLow != null && b.ppeak < lim.pawLow);
      inc('peepHigh', b.peepEnd > s.peep + 5 && this.kind !== 'duo' && this.kind !== 'aprv');
      inc('peepLow', b.peepEnd < s.peep - 3 && this.kind !== 'duo' && this.kind !== 'aprv');
      // инверсное I:E
      c.inv = (this.kind === 'ac') && s.ie < 1;
      // утечка
      c.leakFrac = b.tvi > 20 ? (b.tvi - b.tve) / b.tvi : 0;
      inc('leak', c.leakFrac > 0.3 && !this.faults.disc && this.lung.leak > 0);
      // окклюзия
      inc('kink', this.faults.kink);
      // Pinsp too low (давление плато при разъединении/утечке)
      const mandKind = MODES[this.mode].mand;
      if (b.type === 'mand' && mandKind === 'pc') inc('pinspLow', b.ppeak < Math.min(s.peep + s.dpinsp - 3, (s.peep + s.dpinsp) * 2 / 3));
      // заданный TV не достигнут
      if (b.type === 'mand' && mandKind === 'prvc') inc('tvNot', b.tve < s.tv - (s.tv / 10 + 10));
    }

    evalPowerAlarms() {
      this.setAlarm('BATT_USE', !this.ac && this.batt >= 20);
      this.setAlarm('BATT_LOW', !this.ac && this.batt >= 11 && this.batt < 20);
      this.setAlarm('BATT_OUT', !this.ac && this.batt < 11);
    }

    evalAlarms() {
      const susp = this.suction && this.suction.stage === 'disc';
      this.evalPowerAlarms();
      if (susp) return;
      const c = this.cnt, lim = this.lim, s = this.set, m = this.mon, A = (id, on) => this.setAlarm(id, !!on);
      A('PAW_HIGH', this.pawHighT < 1.5);
      A('PAW_LOW', (c.pawLow || 0) >= 2);
      A('TVE_HIGH', (c.tveHigh || 0) >= 3);
      A('TVE_LOW', (c.tveLow || 0) >= 3);
      A('MV_HIGH', c.mvHigh); A('MV_LOW', c.mvLow);
      A('FTOT_HIGH', (c.ftotHigh || 0) >= 3); A('FTOT_LOW', (c.ftotLow || 0) >= 3);
      A('PEEP_HIGH', (c.peepHigh || 0) >= 2); A('PEEP_LOW', (c.peepLow || 0) >= 2);
      A('INV_RATIO', c.inv);
      A('PINSP_LOW', (c.pinspLow || 0) >= 3);
      A('TV_NOT_REACHED', (c.tvNot || 0) >= 9);
      // контур
      A('TUBE_DISC', this.faults.disc && this.discT > 1.2);
      A('TUBE_LEAK', (c.leak || 0) >= 2 && !this.faults.disc);
      A('TUBE_BLOCK', (c.kink || 0) >= 2);
      A('O2_SUPPLY', this.faults.o2Lost);
      // FiO2: порог ±7 % от заданного (учебное допущение по значениям O₂ Therapy 43/57 % при 50 %)
      const setO2 = this.o2up ? Math.min(100, s.o2 + (this.patient.ptype === 'infant' ? 40 : 60)) : s.o2;
      const hi = Math.min(100, setO2 + 7), lo = Math.max(18, setO2 - 7);
      const dt = 0.1;
      this.fio2LowT = (this.fio2 < lo && s.o2 > 21) ? this.fio2LowT + dt : 0;
      this.fio2HighT = (this.fio2 > hi && s.o2 < 100) ? this.fio2HighT + dt : 0;
      A('FIO2_LOW', this.fio2LowT >= 30 || this.fio2 < 18);
      A('FIO2_HIGH', this.fio2HighT >= 30);
      // апноэ
      if (this.kind === 'cpap') {
        const a = this.spontGap >= lim.tapnea;
        A('APNEA', a);
        A('APNEA_VENT', this.apnea.on);
      } else { A('APNEA', false); A('APNEA_VENT', false); }
      if (this.apneaEndT > 0) { this.apneaEndT -= 0.1; A('APNEA_END', true); } else A('APNEA_END', false);
    }

    /* ---------- Буфер кривых ---------- */
    pushSample() {
      const w = this.wave;
      const base = this.cur ? this.cur.V0 : 0;
      const vol = Math.max(0, this.V - base);
      w.paw[w.idx] = this.pawMeas; w.flow[w.idx] = this.flowMeas; w.vol[w.idx] = vol;
      w.idx = (w.idx + 1) % WAVE_N; w.n = Math.min(WAVE_N, w.n + 1);
    }

    /* ---------- Приведение моделей пациента ---------- */
    clearClinicalCase() {
      if(!this.clinicalCase)return;
      this.clinicalCase=null;this.faults={disc:false,kink:false,o2Lost:false};this.lung.leak=0;
      this.setLungPreset('normal');
    }
    setLungPreset(key) {
      const p = LUNGS[key]; if (!p) return;
      this.clinicalCase = null;
      this.lungPreset = key;
      Object.assign(this.lung, { ru: p.ru, C: p.C, R: p.R, RexpFactor: p.RexpFactor || 1, effortRate: p.effortRate, drive: p.drive });
      this.addLog('sim', 'Модель пациента: ' + p.ru); this.emit('profile', key); this.emit('change');
    }
    setFault(name, v) {
      if (name === 'leak') this.lung.leak = v;
      else this.faults[name] = v;
      this.addLog('sim', 'Неисправность ' + name + ': ' + (v === true ? 'включена' : v === false ? 'выключена' : v));
      if (name === 'o2Lost' && v && this.power === 'vent') this.emit('change');
      this.emit('change');
    }
    /* Действия «у кровати» */
    bedside(action) {
      const f = this.faults; let msg, changed = false;
      switch (action) {
        case 'reconnect': {
          const disconnected = f.disc, leaking = this.lung.leak > 0;
          changed = disconnected || leaking;
          if (changed) {
            f.disc = false; this.lung.leak = 0;
            this.discT = 0; this.cnt.leak = 0;
            msg = disconnected ? 'Контур подсоединён' : 'Утечка устранена: соединения восстановлены';
          } else msg = 'Разъединения и утечки не обнаружено';
          break;
        }
        case 'unkink':
          changed = f.kink;
          if (changed) { f.kink = false; this.cnt.kink = 0; msg = 'Перегиб/окклюзия трубки устранены'; }
          else msg = 'Перегиба или окклюзии не найдено';
          break;
        case 'o2':
          changed = f.o2Lost;
          if (changed) { f.o2Lost = false; msg = 'Подача O₂ восстановлена · измерение обновляется постепенно'; }
          else msg = 'Подача O₂ в порядке';
          break;
        case 'ac':
          changed = !this.ac;
          if (changed) { this.setAC(true); msg = 'Внешнее питание подключено'; }
          else msg = 'Внешнее питание уже подключено';
          break;
        case 'bvm':
          changed = true; this.bvm = !this.bvm;
          msg = this.bvm ? 'Мешок Амбу подготовлен (резерв); ручная вентиляция не моделируется' : 'Мешок Амбу убран из резерва';
          break;
        default: return null;
      }
      if (changed && (action === 'reconnect' || action === 'unkink')) {
        this.prvc.n = 0; this.prvcA.n = 0;
      }
      this.lastBedside = { action, changed, msg, t: this.clock };
      this.addLog('bedside', msg);
      this.emit('bedside', this.lastBedside);
      this.emit('change');
      return this.lastBedside;
    }
  }

  CV1.Device = Device;
  CV1.ENGINE = { ibwFor, ptypeFor, tvFor, fFor, QUICK, LUNGS, SYS_ITEMS, CIRCUIT_ITEMS, WAVE_N, DT };
})(typeof window !== 'undefined' ? window : globalThis);

