/* =========================================================================
   data.js — справочные данные тренажёра ИВЛ COMEN V1
   Источник: Руководство пользователя COMEN V1/V1A (Emergency and Transport
   Ventilator) и технические характеристики производителя.
   Значения, которых нет в руководстве, помечены «учебное допущение».
   ========================================================================= */
(function (G) {
  'use strict';
  const CV1 = (G.CV1 = G.CV1 || {});

  /* ---------- Параметры вентиляции (диапазоны из руководства) ---------- */
  const round = (v, n) => Math.round(v * Math.pow(10, n)) / Math.pow(10, n);

  // Значения I:E хранятся как отношение E/I = r.  1:10 → r=10;  4:1 → r=0.25
  const IE_LIST = (function () {
    const a = [];
    for (let r = 10; r >= 4; r -= 1) a.push(r);                 // 1:10 … 1:4, шаг 1
    for (let r = 3.9; r >= 0.999; r -= 0.1) a.push(round(r, 1)); // 1:3.9 … 1:1, шаг 0.1
    for (let x = 1.1; x <= 4.001; x += 0.1) a.push(round(1 / round(x, 1), 4)); // 1.1:1 … 4:1
    return a;
  })();

  function fmtIE(r) {
    if (r >= 1) return '1:' + (Math.abs(r - Math.round(r)) < 0.001 ? Math.round(r) : r.toFixed(1));
    const x = 1 / r;
    return (Math.abs(x - Math.round(x)) < 0.001 ? Math.round(x) : x.toFixed(1)) + ':1';
  }

  const volume = { min: 20, max: 2200, stepFn: v => v < 100 ? 5 : v < 1000 ? 10 : 50 };
  const time = { dec: 2, stepFn: v => v < 1 ? 0.01 : v < 3 ? 0.05 : 0.1 };
  const frequency = { min: 1, max: 80, step: 1 };
  const PARAMS = {
    o2:     { label: 'O₂',      ru: 'Концентрация O₂',        unit: '%',      min: 21,  max: 100,  step: 1,  def: 50 },
    dpinsp: { label: 'ΔPinsp',  ru: 'Давление вдоха над PEEP', unit: 'смH₂O',  min: 3,   max: 65,   step: 1,  def: 15 },
    dpsupp: { label: 'ΔPsupp',  ru: 'Поддержка давлением',     unit: 'смH₂O',  min: 0,   max: 65,   step: 1,  def: 10 },
    tv:     { label: 'TV',      ru: 'Дыхательный объём',       unit: 'мл',     ...volume, def: 490 },
    f:      { label: 'f',       ru: 'Частота дыхания',         unit: '/мин',   ...frequency, def: 10 },
    ie:     { label: 'I:E',     ru: 'Соотношение вдох:выдох',  unit: '',       list: IE_LIST, def: 2, fmt: fmtIE },
    tinsp:  { label: 'Tinsp',   ru: 'Время вдоха',            unit: 'с',      min: 0.1, max: 12, ...time, def: 2 },
    peep:   { label: 'PEEP',    ru: 'ПДКВ',                   unit: 'смH₂O',  min: 0,   max: 40,   step: 1,  def: 3 },
    ftrig:  { label: 'F-Trig',  ru: 'Триггер по потоку',      unit: 'л/мин',  min: 1,   max: 20,   stepFn: v => v < 2 ? 0.1 : 0.5, dec: 1, def: 5.0, special: { value: 0, label: 'Выкл' } },
    tslope: { label: 'Tslope',  ru: 'Время нарастания',       unit: 'мс',     min: 0,   max: 2000, step: 50, def: 200 },
    exp:    { label: 'Exp%',    ru: 'Экспираторный триггер',  unit: '%',      min: 5,   max: 80,   step: 5,  def: 25, special: { value: 0, label: 'Авто' } },
    phigh:  { label: 'Phigh',   ru: 'Высокое давление',       unit: 'смH₂O',  min: 0,   max: 65,   step: 1,  def: 20 },
    plow:   { label: 'Plow',    ru: 'Низкое давление',        unit: 'смH₂O',  min: 0,   max: 40,   step: 1,  def: 5 },
    thigh:  { label: 'Thigh',   ru: 'Время высокого давления', unit: 'с',     min: 0.1, max: 40, ...time, def: 3 },
    tlow:   { label: 'Tlow',    ru: 'Время сброса',           unit: 'с',      min: 0.2, max: 40, ...time, def: 0.8 },
    assist: { label: 'Assist Trig', ru: 'Триггер вспомогательных вдохов', unit: '', bool: true, def: true },
    apneaVent: { label: 'Apnea Vent', ru: 'Апноэ-вентиляция', unit: '', bool: true, def: true },
    timax: { label: 'Timax', ru: 'Максимальное время спонтанного вдоха', unit: 'с', min: 1, max: 3, step: 0.05, dec: 2, def: 3 },
    apneaTinsp: { label: 'Apnea Tinsp', ru: 'Время вдоха при апноэ', unit: 'с', min: 0.1, max: 12, ...time, def: 2 },
    tvapnea: { label: 'TVapnea', ru: 'ДО при апноэ',          unit: 'мл',     ...volume, def: 490 },
    fapnea: { label: 'fapnea',  ru: 'Частота при апноэ',      unit: '/мин',   ...frequency, def: 10 },
  };

  // Appendix III, pages III-15–III-16. Defaults and Auto factors are from Appendix IV.
  const alarmVolumeStep = v => v < 500 ? 5 : v < 1000 ? 10 : 50;
  const minuteVolumeStep = v => v < 1 ? .1 : v < 10 ? .5 : 1;
  const LIMIT_DEFS = [
    { key: 'pawHigh', label: 'Paw ↑', ru: 'Давление, верхний предел', unit: 'смH₂O', min: 5, max: 75, step: 1, def: 50, pair: 'pawLow', high: true },
    { key: 'pawLow', label: 'Paw ↓', ru: 'Давление, нижний предел', unit: 'смH₂O', min: 1, max: 74, step: 1, off: true, def: null, pair: 'pawHigh' },
    { key: 'tveHigh', label: 'TVe ↑', ru: 'Выдыхаемый ДО, верхний', unit: 'мл', min: 10, max: 3000, stepFn: alarmVolumeStep, off: true, pair: 'tveLow', high: true },
    { key: 'tveLow', label: 'TVe ↓', ru: 'Выдыхаемый ДО, нижний', unit: 'мл', min: 10, max: 3000, stepFn: alarmVolumeStep, off: true, pair: 'tveHigh' },
    { key: 'mvHigh', label: 'MV ↑', ru: 'Минутная вентиляция, верхний', unit: 'л/мин', min: .2, max: 50, stepFn: minuteVolumeStep, dec: 1, pair: 'mvLow', high: true },
    { key: 'mvLow', label: 'MV ↓', ru: 'Минутная вентиляция, нижний', unit: 'л/мин', min: .1, max: 49, stepFn: minuteVolumeStep, dec: 1, pair: 'mvHigh' },
    { key: 'ftotHigh', label: 'ftotal ↑', ru: 'Общая частота, верхний', unit: '/мин', min: 1, max: 100, step: 1, pair: 'ftotLow', high: true },
    { key: 'ftotLow', label: 'ftotal ↓', ru: 'Общая частота, нижний', unit: '/мин', min: 1, max: 99, step: 1, off: true, def: null, pair: 'ftotHigh' },
    { key: 'tapnea', label: 'Tapnea', ru: 'Время апноэ', unit: 'с', min: 15, max: 60, step: 5, def: 15 },
  ];
  const LIMITS = Object.fromEntries(LIMIT_DEFS.map(def => [def.key, def]));

  function valuesFor(def) {
    if (def.bool) return [false, true];
    if (def.list) return def.list;
    const values = def.special ? [def.special.value] : [];
    for (let value = def.min; value < def.max;) {
      values.push(value);
      value = round(value + (def.stepFn ? def.stepFn(value) : def.step), def.dec ?? 0);
    }
    return [...values, def.max];
  }

  const PARAM_VALUES = Object.fromEntries(Object.entries(PARAMS).map(([key, def]) => [key, valuesFor(def)]));
  const LIMIT_VALUES = Object.fromEntries(LIMIT_DEFS.map(def => [def.key, valuesFor(def)]));

  function nextValue(key, value, direction) {
    const def = LIMITS[key] ?? PARAMS[key];
    if (def.bool) return !value;
    const values = LIMIT_VALUES[key] ?? PARAM_VALUES[key];
    const ascending = !def.list;
    const later = (a, b) => ascending ? a > b : a < b;
    if (direction > 0) return values.find(candidate => later(candidate, value)) ?? values.at(-1);
    return values.findLast(candidate => later(value, candidate)) ?? values[0];
  }

  function formatParam(def, value) {
    if (def.bool) return value ? 'Вкл' : 'Выкл';
    if (def.list) return def.fmt(value);
    if (def.special && value === def.special.value) return def.special.label;
    return def.dec == null ? String(value) : Number(value).toFixed(def.dec);
  }

  /* ---------- Режимы вентиляции (раздел 4 руководства) ---------- */
  const MODES = {
    'P-A/C': {
      kind: 'ac', mand: 'pc',
      ru: 'Вспомогательно-контролируемая вентиляция по давлению',
      desc: 'Давление нарастает до заданного уровня за время нарастания и поддерживается весь вдох. Поток зависит от сопротивления и растяжимости лёгких. Попытка пациента на выдохе запускает следующий принудительный вдох раньше времени.',
      params: ['o2', 'dpinsp', 'f', 'ie', 'peep', 'assist', 'ftrig', 'tslope'],
    },
    'P-SIMV': {
      kind: 'simv', mand: 'pc',
      ru: 'Синхронизированная перемежающаяся принудительная вентиляция по давлению',
      desc: 'Гарантирует заданную минимальную частоту. Принудительные вдохи по давлению; вне окна триггера пациент дышит спонтанно или с поддержкой давлением. Окно триггера: взрослые 5 с, дети и младенцы 1,5 с.',
      params: ['o2', 'dpinsp', 'f', 'tinsp', 'dpsupp', 'peep', 'ftrig', 'exp', 'tslope'],
    },
    'CPAP/PSV': {
      kind: 'cpap',
      ru: 'CPAP / поддержка давлением',
      desc: 'PSV подаёт поддержку, когда усилие пациента достигает порога триггера; вдох заканчивается по экспираторному триггеру. CPAP поддерживает постоянное положительное давление, частоту и объём определяет пациент. При отсутствии вдохов дольше Tapnea включается резервная апноэ-вентиляция.',
      params: ['o2', 'peep', 'dpsupp', 'ftrig', 'exp', 'tslope', 'apneaVent', 'tvapnea', 'fapnea', 'apneaTinsp'],
    },
    'PRVC': {
      kind: 'ac', mand: 'prvc',
      ru: 'Вентиляция с регулируемым давлением и контролем объёма',
      desc: 'Стремится достичь заданного ДО при минимально возможном давлении в дыхательных путях. Первый вдох тестовый: 5 смH₂O + PEEP. Давление растёт не более чем на 10 смH₂O в первых трёх циклах, далее не более чем на 3 смH₂O за цикл; максимум — верхний предел Paw минус 10.',
      params: ['o2', 'tv', 'f', 'ie', 'peep', 'assist', 'ftrig', 'tslope'],
    },
    'PRVC-SIMV': {
      kind: 'simv', mand: 'prvc',
      ru: 'SIMV с регулируемым давлением и контролем объёма',
      desc: 'Заданная частота SIMV с принудительными вдохами PRVC; вне окна триггера — спонтанные вдохи или вдохи с поддержкой давлением. Окно триггера: взрослые 5 с, дети и младенцы 1,5 с.',
      params: ['o2', 'tv', 'f', 'tinsp', 'dpsupp', 'peep', 'ftrig', 'exp', 'tslope'],
    },
    'DuoVent': {
      kind: 'duo',
      ru: 'Двухуровневое положительное давление',
      desc: 'Чередует два уровня положительного давления; пациент может дышать на обоих уровнях. В учебной модели поддержка давлением на нижнем уровне не моделируется.',
      params: ['o2', 'phigh', 'peep', 'f', 'thigh', 'ftrig', 'tslope'],
    },
    'APRV': {
      kind: 'aprv',
      ru: 'Вентиляция со сбросом давления в дыхательных путях',
      desc: 'Похожа на CPAP, но с периодическим кратковременным сбросом давления с высокого уровня (Phigh) на низкий (Plow). Давление ограничено верхним пределом Paw минус 10.',
      params: ['o2', 'phigh', 'plow', 'thigh', 'tlow', 'ftrig', 'tslope'],
    },
    'PSV-S/T': {
      kind: 'psvst',
      ru: 'Поддержка давлением, спонтанный/принудительный (S/T)',
      desc: 'Поддержка давлением начинается при достижении триггера. Если триггера нет в течение максимального цикла (60 с / f), запускается принудительный вдох по f и Tinsp.',
      params: ['o2', 'dpsupp', 'f', 'tinsp', 'peep', 'ftrig', 'exp', 'tslope', 'timax'],
    },
  };

  const QUICK = {
    70: { ibw: 70, tv: 490, f: 10, ptype: 'adult' },
    25: { ibw: 25, tv: 180, f: 15, ptype: 'pediatric' },
    10: { ibw: 10, tv: 70,  f: 20, ptype: 'infant' },
  };

  function newPatientTiming(ibw) {
    const bands = [[6, 35, .57], [9, 25, .8], [20, 20, 1], [30, 15, 1.3],
      [40, 14, 1.4], [60, 12, 1.7], [Infinity, 10, 2]];
    const [, f, tinsp] = bands.find(([upper]) => ibw < upper);
    const exp = ibw < 9 ? 10 : ibw < 15 ? 15 : ibw <= 30 ? 20 : 25;
    return { f, tinsp, exp, fapnea: f, apneaTinsp: tinsp };
  }

  /* ---------- Тревоги (раздел 3 руководства) ---------- */
  // pri: H — высокий, M — средний, L — низкий
  const ALARMS = {
    PAW_HIGH:   { name: 'Paw Too High', pri: 'H', cat: 'phys', ru: 'Давление в дыхательных путях слишком высокое',
                  cause: 'Давление в дыхательных путях превысило верхний предел.',
                  action: 'Осмотреть пациента; проверить настройки вентиляции и пределы тревог; проверить контур на окклюзию.' },
    PAW_LOW:    { name: 'Paw Too Low', pri: 'H', cat: 'phys', ru: 'Давление в дыхательных путях слишком низкое',
                  cause: 'Давление ниже нижнего предела в течение двух дыхательных циклов.',
                  action: 'Осмотреть пациента; проверить настройки и пределы; проверить контур на утечку или разъединение.' },
    FIO2_HIGH:  { name: 'FiO2 Too High', pri: 'H', cat: 'phys', ru: 'FiO₂ слишком высокая',
                  cause: 'FiO₂ выше верхнего предела не менее 30 с.',
                  action: 'Проверить настройки и пределы; проверить HEPA-фильтр на засорение; откалибровать датчик O₂.' },
    FIO2_LOW:   { name: 'FiO2 Too Low', pri: 'H', cat: 'phys', ru: 'FiO₂ слишком низкая',
                  cause: 'FiO₂ ниже нижнего предела не менее 30 с или сразу при значении ниже 18 %.',
                  action: 'Проверить настройки, пределы и подачу O₂; откалибровать датчик O₂.' },
    TVE_HIGH:   { name: 'TVe Too High', pri: 'M', cat: 'phys', ru: 'Выдыхаемый ДО слишком большой',
                  cause: 'TVe выше верхнего предела в 3 последовательных принудительных вдохах.',
                  action: 'Проверить настройки вентиляции и пределы тревог.' },
    TVE_LOW:    { name: 'TVe Too Low', pri: 'M', cat: 'phys', ru: 'Выдыхаемый ДО слишком маленький',
                  cause: 'TVe ниже нижнего предела в 3 последовательных принудительных вдохах.',
                  action: 'Осмотреть пациента; проверить настройки и пределы; проверить контур на утечку или окклюзию; выполнить System Check для оценки утечки.' },
    MV_HIGH:    { name: 'MV Too High', pri: 'H', cat: 'phys', ru: 'Минутная вентиляция слишком высокая',
                  cause: 'MV выше верхнего предела.',
                  action: 'Проверить настройки вентиляции и пределы тревог.' },
    MV_LOW:     { name: 'MV Too Low', pri: 'H', cat: 'phys', ru: 'Минутная вентиляция слишком низкая',
                  cause: 'MV ниже нижнего предела.',
                  action: 'Проверить настройки и пределы; проверить контур на утечку или окклюзию; выполнить System Check.' },
    APNEA:      { name: 'Apnea', pri: 'H', cat: 'phys', ru: 'Апноэ',
                  cause: 'Дыхание не обнаружено дольше установленного Tapnea.',
                  action: 'Осмотреть пациента; применить ручную вентиляцию; проверить настройку времени апноэ и подключение контура.' },
    APNEA_VENT: { name: 'Apnea Ventilation', pri: 'H', cat: 'phys', ru: 'Апноэ-вентиляция',
                  cause: 'Дыхание не обнаружено дольше Tapnea — запущена резервная вентиляция.',
                  action: 'Проверить настройки апноэ-вентиляции.' },
    APNEA_END:  { name: 'Apnea Vent Ended', pri: 'L', cat: 'phys', ru: 'Апноэ-вентиляция завершена',
                  cause: 'Апноэ-вентиляция завершена (два последовательных спонтанных вдоха).',
                  action: 'Проверить настройки апноэ-вентиляции.' },
    FTOT_HIGH:  { name: 'ftotal Too High', pri: 'M', cat: 'phys', ru: 'Общая частота слишком высокая',
                  cause: 'ftotal выше верхнего предела в 3 последовательных вдохах.',
                  action: 'Осмотреть пациента; проверить настройки и пределы.' },
    FTOT_LOW:   { name: 'ftotal Too Low', pri: 'M', cat: 'phys', ru: 'Общая частота слишком низкая',
                  cause: 'ftotal ниже нижнего предела в 3 последовательных вдохах.',
                  action: 'Осмотреть пациента; проверить настройки и пределы.' },
    PEEP_HIGH:  { name: 'PEEP Too High', pri: 'M', cat: 'phys', ru: 'PEEP слишком высокий',
                  cause: 'Измеренный PEEP > заданный + 5 в двух последовательных вдохах.',
                  action: 'Проверить настройки и контур на окклюзию.' },
    PEEP_LOW:   { name: 'PEEP Too Low', pri: 'M', cat: 'phys', ru: 'PEEP слишком низкий',
                  cause: 'Измеренный PEEP < заданный − 3 смH₂O в двух последовательных вдохах.',
                  action: 'Проверить настройки и контур (утечка, разъединение).' },
    INV_RATIO:  { name: 'Inverse Ratio Vent', pri: 'L', cat: 'phys', ru: 'Вентиляция с инверсным отношением',
                  cause: 'Заданное I:E больше 1:1 — инверсное дыхание.',
                  action: 'Проверить состояние пациента и настройки вентиляции.' },
    PINSP_LOW:  { name: 'Pinsp Too Low', pri: 'L', cat: 'sys', ru: 'Давление вдоха слишком низкое',
                  cause: 'В режиме по давлению давление «плато» ниже меньшего из значений: заданное − 3 или 2/3 заданного, в течение 3 вдохов.',
                  action: 'Проверить контур на разъединение и утечку.' },
    TV_NOT_REACHED: { name: 'Set TV Not Reached', pri: 'L', cat: 'sys', ru: 'Заданный ДО не достигнут',
                  cause: 'TVe < заданный TV − (TV/10 + 10) в течение 9 вдохов.',
                  action: 'Проверить контур на утечку; выполнить System Check.' },
    TUBE_DISC:  { name: 'Tube Disconnected', pri: 'H', cat: 'sys', ru: 'Контур разъединён',
                  cause: 'Дыхательный контур разъединён.',
                  action: 'Подключить дыхательный контур заново; при необходимости — ручная вентиляция мешком Амбу.' },
    TUBE_LEAK:  { name: 'Tube Leak', pri: 'H', cat: 'sys', ru: 'Утечка в контуре',
                  cause: 'Утечка в дыхательном контуре.',
                  action: 'Проверить контур на утечку; выполнить System Check для оценки объёма утечки.' },
    TUBE_BLOCK: { name: 'Tube Blocked', pri: 'H', cat: 'sys', ru: 'Контур заблокирован',
                  cause: 'Слишком высокое давление в конце выдоха при слишком низком потоке в конце выдоха.',
                  action: 'Осмотреть пациента; проверить и очистить клапан выдоха, мембрану и крышку; устранить перегиб.' },
    O2_SUPPLY:  { name: 'O2 Supply Error', pri: 'H', cat: 'sys', ru: 'Ошибка подачи O₂',
                  cause: 'Давление подачи O₂ ниже 170 кПа.',
                  action: 'Проверить давление высокого давления O₂ в магистрали / баллоне; при необходимости — альтернативная вентиляция.' },
    BATT_USE:   { name: 'Battery in Use', pri: 'L', cat: 'power', ru: 'Работа от батареи',
                  cause: 'Аппарат питается от батареи.',
                  action: 'Следить за расходом заряда и своевременно подключить внешнее питание.' },
    BATT_LOW:   { name: 'Low Battery', pri: 'M', cat: 'power', ru: 'Низкий заряд батареи',
                  cause: 'Работа от батареи, заряд 11–19 % — может остаться около 10 минут.',
                  action: 'Немедленно подключить питание AC или DC.' },
    BATT_OUT:   { name: 'Battery Running Out', pri: 'H', cat: 'power', ru: 'Батарея разряжается',
                  cause: 'Работа от батареи, заряд ниже 11 %; система отключится через 300 с.',
                  action: 'Немедленно подключить питание AC или DC.' },
    NO_BATT:    { name: 'No Battery', pri: 'H', cat: 'power', ru: 'Нет батареи',
                  cause: 'Батарея не установлена.',
                  action: 'Установить батарею.' },
    PRESS_NOT_REL: { name: 'Press Not Released', pri: 'L', cat: 'sys', ru: 'Давление не сбрасывается',
                  cause: 'Давление превышает верхний предел и не сбрасывается через клапан выдоха в течение 5 с.',
                  action: 'Осмотреть пациента, проверить настройки и клапан выдоха на засорение.' },
    VOL_LIMITED:{ name: 'Volume Limited', pri: 'M', cat: 'sys', ru: 'Объём ограничен',
                  cause: 'Вдыхаемый ДО более чем в 1,5 раза превышает верхний предел TV.',
                  action: 'Скорректировать верхний предел TV и/или заданный ДО.' },
  };

  /* Уровни приоритета */
  const PRI = {
    H: { label: 'Высокий', prefix: '!!!', color: '#ff3b30', ru: 'красный, быстро мигает' },
    M: { label: 'Средний', prefix: '!!',  color: '#ffc400', ru: 'жёлтый, медленно мигает' },
    L: { label: 'Низкий',  prefix: '!',   color: '#ffc400', ru: 'жёлтый, горит постоянно' },
  };

  /* ---------- Прочие справочные данные ---------- */
  const REFERENCE = {
    startup: [
      'Подключите питание AC/DC и кислород, соберите дыхательный контур.',
      'Нажмите [Power/Standby]. Выполнится самопроверка, аппарат перейдёт в режим ожидания (Standby).',
      'При включении красный и жёлтый индикаторы должны мигнуть поочерёдно и должен прозвучать зуммер. Иначе аппарат использовать нельзя.',
      'Проверьте целостность аппарата и принадлежностей, подключение контура, датчик O₂ и HEPA-фильтр, герметичность подачи O₂.',
      'Отсоедините пациента и подготовьте альтернативную вентиляцию (мешок Амбу). Выполните [System Check] в режиме Standby.',
      'При необходимости откалибруйте датчик O₂. Вызовите тревогу и убедитесь, что сообщение отображается и сбрасывается.',
      'Выберите [Quick Vent], [New Patient] или [Last Patient], проверьте тип пациента и параметры, нажмите [Start Ventilation].',
    ],
    sysCheckItems: [
      'Blower test — тест турбины', 'O₂ flow sensor — датчик потока O₂', 'Inspiratory flow sensor — датчик вдоха',
      'Pressure sensor — датчики давления (вдох и выдох)', 'Expiratory valve — клапан выдоха', 'Safety valve — предохранительный клапан',
      'Leakage (мл/мин)', 'Compliance (мл/смH₂O)', 'Tube resistance (смH₂O/(л/с))', 'O₂ sensor — датчик O₂',
    ],
    keys: [
      ['Power/Standby', 'Включение; короткое нажатие — переход в Standby; в Standby удержание — выключение.'],
      ['Screen Lock', 'Блокировка/разблокировка экрана (зелёный индикатор = заблокирован). Работают только аппаратные кнопки.'],
      ['Manual Ventilation / Inspiration Hold', 'На выдохе: нажать и отпустить — ручной вдох; нажать и удерживать — пауза на вдохе (до 15 с).'],
      ['Oxygen Enrichment / Suction', 'Обогащение O₂ (по умолчанию +60 % у взрослых/детей, +40 % у младенцев; 120 с) и подготовка к санации.'],
      ['Alarm Audio Paused', 'Пауза звука тревоги на 120 с; повторное нажатие отменяет паузу.'],
      ['Rotary knob', 'Вращение — выбор/изменение значения; нажатие — подтверждение.'],
    ],
    defaults: [
      ['Режим (новый пациент)', 'P-A/C'], ['O₂', '50 %'], ['ΔPinsp', '15 смH₂O'], ['f', '10/мин'], ['I:E', '1:2'], ['PEEP', '3 смH₂O'],
      ['Assist Trig', 'Вкл в тренажёре'], ['F-Trig', '5,0 л/мин в тренажёре'], ['Tslope', '0,20 с'], ['Sigh', 'Выкл'],
      ['Quick Vent', 'PRVC, O₂ 50 %, PEEP 3, I:E 1:2, TVe/IBW 7 мл/кг'],
      ...[70, 25, 10].map(ibw => [
        'Quick Vent IBW ' + ibw + ' кг', 'TV ' + QUICK[ibw].tv + ' мл, f ' + QUICK[ibw].f + '/мин',
      ]),
    ],
    alarmDefaults: [
      ['TVe высокий', 'TV × 2'], ['TVe низкий', 'TV ÷ 2'], ['MV высокий', 'TV × f × 3/2'], ['MV низкий', 'TV × f × 1/2'],
      ['Paw высокий', '50 смH₂O (рекомендуется не выше 60)'], ['Paw низкий', 'Выкл (OFF)'],
      ['ftotal высокий', 'Взрослые/дети 40/мин; младенцы 70/мин'], ['ftotal низкий', 'Выкл (OFF)'],
      ['Tapnea', '15 с'], ['Громкость тревоги', '6 (45–85 дБ(А))'],
    ],
    autoLimits: [
      ['TVe высокий', '1,5 × TVe'], ['TVe низкий', '0,5 × TVe'], ['MV высокий', '1,5 × измеренная MVe'], ['MV низкий', '0,6 × измеренная MVe'],
      ['Paw высокий', 'среднее Ppeak + 10 или 35 смH₂O — что больше'], ['Paw низкий', 'измеренный PEEP'],
      ['ftotal высокий', '1,4 × измеренная ftotal, с ограничением диапазоном настройки'], ['ftotal низкий', '0,6 × измеренная ftotal'],
    ],
    tools: [
      ['Ручной вдох', 'На выдохе, нажать и отпустить кнопку. Недоступен в Standby и CPAP (кроме апноэ-вентиляции).'],
      ['Пауза на вдохе', 'Удерживать кнопку, максимум 15 с. Показывает Cstat и Pplat. Между паузами должен быть выдох. Недоступна в CPAP.'],
      ['Пауза на выдохе', '[Tools] → [Basic] → [Exp Hold], удерживать, максимум 30 с. Показывает PEEPi. Недоступна в CPAP.'],
      ['Обогащение O₂ (O₂↑)', 'По умолчанию +60 % (взрослые/дети), +40 % (младенцы); 30/60/90/120 с, по умолчанию 120 с. Прекращается при O₂ Supply Failure.'],
      ['Санация', 'Аппарат не создаёт разрежение — подготовьте отсос. Пред-обогащение O₂ → отсоединение контура → санация → присоединение → пост-обогащение O₂. Связанные тревоги блокируются.'],
      ['Небулайзер', '[Nebulizer] → [Neb Time] 1–60 мин → [Start]. Недоступен в Standby и при подаче O₂ низкого давления. Не использовать с фильтром на выдохе или HME.'],
    ],
    power: [
      ['Сеть AC', '100–240 В, 50/60 Гц'], ['Внешний DC', '12–30,3 В'], ['Батарея', 'Li-ion 10,8 В, 6600 мА·ч; 300 циклов'],
      ['Время работы', '280 мин от одной новой батареи, 560 мин от двух'],
      ['Low Battery', 'Заряд 11–19 % — ориентировочно 10 минут'], ['Battery Running Out', 'Заряд ниже 11 % — отключение через 300 с'],
      ['Power Failure', 'Нет внешнего питания и батареи: только звук «Di---» ≥ 120 с, без индикации'],
      ['Хранение батареи', '40–60 % заряда, желательно ниже 15 °C; проверка каждые 3 месяца'],
    ],
    safety: [
      'Работать с аппаратом может только обученный и квалифицированный персонал.',
      'Альтернативный способ вентиляции (мешок Амбу с маской) должен быть доступен немедленно.',
      'Не использовать с горючими анестетиками, в МРТ и гипербарической среде; не использовать гелиевые смеси.',
      'Нельзя использовать Oxygen 93 / кислород из концентратора с высоким давлением: точность мониторинга O₂ не гарантируется.',
      'Не полагайтесь только на звуковую сигнализацию; громкость выше фонового шума.',
      'Подача O₂ высокого давления: 280–600 кПа. O₂ низкого давления: поток не более 15 л/мин; не подключать высокое и низкое давление одновременно.',
      'При использовании маски избегайте высокого давления: при Ppeak > 33 смH₂O возрастает риск растяжения желудка.',
      'Максимальное ограничение давления 80 смH₂O; максимальная минутная вентиляция 60 л/мин. ΔPinsp или Paw high > 60 требует подтверждения ручкой.',
      'Перед применением: тип пациента, параметры, подходящий контур и результат System Check «Passed». При сбое теста применение запрещено.',
      'Рост пациента 30–250 см (IBW 3–139 кг); минимальный ДО 20 мл. При массе выше 139 кг TV и f задаются вручную.',
    ],
  };

  CV1.DATA = { PARAMS, MODES, QUICK, LIMIT_DEFS, LIMITS, PARAM_VALUES, LIMIT_VALUES, nextValue, formatParam, newPatientTiming, ALARMS, PRI, REFERENCE, IE_LIST, fmtIE, round };
})(typeof window !== 'undefined' ? window : globalThis);
