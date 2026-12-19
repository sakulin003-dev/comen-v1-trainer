const assert = require('node:assert/strict');
const { test } = require('node:test');
require('../js/data');
require('../js/engine');

const { DATA, Device } = globalThis.CV1;

function ventilating(mode = 'P-A/C', ibw = 70) {
  const device = new Device(1234);
  device.power = 'standby';
  assert.equal(device.startNew({ sex: 'm', ibw, mode }), true);
  return device;
}

function advance(device, seconds) {
  for (let i = 0; i < Math.round(seconds / .02); i++) device.step(.02);
}

test('availability for all eight modeled modes, including conditional CPAP controls', () => {
  const expected = {
    'P-A/C': 'o2 dpinsp f ie peep assist ftrig tslope',
    'P-SIMV': 'o2 dpinsp f tinsp dpsupp peep ftrig exp tslope',
    'CPAP/PSV': 'o2 peep dpsupp ftrig exp tslope apneaVent tvapnea fapnea apneaTinsp',
    PRVC: 'o2 tv f ie peep assist ftrig tslope',
    'PRVC-SIMV': 'o2 tv f tinsp dpsupp peep ftrig exp tslope',
    DuoVent: 'o2 phigh peep f thigh ftrig tslope',
    APRV: 'o2 phigh plow thigh tlow ftrig tslope',
    'PSV-S/T': 'o2 dpsupp f tinsp peep ftrig exp tslope timax',
  };
  assert.deepEqual(Object.keys(DATA.MODES).sort(), Object.keys(expected).sort());
  for (const [mode, keys] of Object.entries(expected)) {
    const device = ventilating(mode);
    assert.deepEqual(device.paramKeys(), keys.split(' '), mode);
    for (const key of Object.keys(DATA.PARAMS)) {
      if (!device.paramKeys().includes(key)) assert.equal(device.setParam(key, DATA.PARAMS[key].def), false, key);
    }
  }
  const cpap = ventilating('CPAP/PSV');
  assert.equal(cpap.setParam('apneaVent', false), true);
  assert.equal(cpap.setParam('tvapnea', 400), false);
  assert.equal(cpap.setParam('apneaVent', true), true);
  assert.equal(cpap.setParam('tvapnea', 400), true);
});

test('each parameter accepts grid endpoints subject to dependencies and rejects malformed values', () => {
  for (const [key, values] of Object.entries(DATA.PARAM_VALUES)) {
    const mode = Object.keys(DATA.MODES).find(name => DATA.MODES[name].params.includes(key));
    for (const value of [values[0], values.at(-1)]) {
      const device = ventilating(mode);
      if (key === 'tinsp' || key === 'fapnea') device.set.f = device.set.fapnea = 1;
      if (key === 'phigh') device.set.peep = 3;
      assert.equal(device.setParam(key, value), !device.settingsError(mode, { ...device.set, [key]: value }), key);
    }
    const device = ventilating(mode);
    const previous = device.set[key];
    for (const invalid of [NaN, Infinity, -1, 99999, null, String(previous)]) {
      assert.equal(device.setParam(key, invalid), false, key);
      assert.equal(device.set[key], previous, key);
    }
  }
  const d = ventilating();
  assert.equal(d.setParam('ftrig', 2.1), false);
  assert.equal(d.setParam('o2', 21.5), false);
});

test('piecewise steps and special positions are bidirectional', () => {
  for (const [key, a, b] of [
    ['ftrig', 0, 1], ['ftrig', 1.9, 2], ['ftrig', 2, 2.5],
    ['tv', 95, 100], ['tv', 100, 110], ['tv', 1000, 1050],
    ['tinsp', .99, 1], ['tinsp', 1, 1.05], ['tinsp', 3, 3.1],
    ['tlow', 1, 1.05], ['thigh', 39.9, 40], ['ie', 4, 3.9],
    ['exp', 0, 5], ['timax', 1, 1.05], ['tveHigh', 495, 500],
    ['mvHigh', 1, 1.5], ['tapnea', 15, 20],
  ]) {
    assert.equal(DATA.nextValue(key, a, 1), b, key);
    assert.equal(DATA.nextValue(key, b, -1), a, key);
  }
  assert.equal(DATA.nextValue('thigh', 40, 1), 40);
  assert.equal(DATA.nextValue('tlow', .2, -1), .2);
});

test('new patient timing follows IBW bands, including boundaries', () => {
  const bands = [[3, 35, .57], [6, 25, .8], [9, 20, 1], [20, 15, 1.3],
    [30, 14, 1.4], [40, 12, 1.7], [60, 10, 2], [139, 10, 2]];
  for (const [ibw, f, tinsp] of bands) {
    const d = ventilating('DuoVent', ibw);
    assert.deepEqual([d.set.f, d.set.fapnea, d.set.tinsp, d.set.thigh], [f, f, tinsp, tinsp]);
  }
});

test('timing and pressure dependencies reject changes atomically', () => {
  const d = ventilating('P-SIMV');
  assert.equal(d.setParam('tinsp', 6), false);
  assert.equal(d.setParam('f', 30), false);
  assert.equal(d.setParam('tinsp', .5), true);
  assert.equal(d.setParam('f', 30), true);
  assert.equal(d.setMode('DuoVent'), false);
  assert.equal(d.mode, 'P-SIMV');
  assert.equal(d.setMode('APRV'), true);
  assert.equal(d.setParam('plow', 20), false);
  assert.equal(d.setParam('phigh', 5), false);
  assert.equal(d.setParam('thigh', 1), true);
  assert.equal(d.setMode('DuoVent'), true);
  assert.equal(d.setParam('peep', 20), false);
});

test('changes between all modes invalidate old monitor and Auto samples', () => {
  const d = ventilating();
  for (const mode of Object.keys(DATA.MODES)) {
    d.mon.ppeak = 30;
    d.autoHistory.push({ ppeak: 30 });
    assert.equal(d.setMode(mode), true, mode);
    assert.equal(d.mon.ppeak, null);
    assert.deepEqual(d.autoHistory, []);
    assert.equal(d.autoLimits(), false);
    advance(d, 30);
    assert.ok(Number.isFinite(d.paw), mode);
    assert.ok(d.breathCount > 0, mode);
    assert.ok(Number.isFinite(d.mon.ppeak), mode);
  }
});

test('flow trigger OFF, threshold, and the S/T inspiration timer', () => {
  const d = ventilating('PSV-S/T');
  d.ph = 'exp';
  d.phT = 1;
  assert.equal(d.setParam('ftrig', 2), true);
  d.flow = 2 / 60;
  assert.equal(d.trigDetected(), false);
  d.flow = 3 / 60;
  assert.equal(d.trigDetected(), true);
  assert.equal(d.setParam('ftrig', 0), true);
  assert.equal(d.trigDetected(), false);
  assert.equal(d.setParam('timax', 1), true);
  d.startInsp('ps');
  d.phT = 1;
  d.modeLogic(.02);
  assert.equal(d.ph, 'exp');
});

test('configured CPAP backup starts, uses Apnea Tinsp, and clears on mode change', () => {
  const d = ventilating('CPAP/PSV');
  assert.equal(d.setParam('apneaTinsp', 1.3), true);
  advance(d, 16);
  assert.equal(d.apnea.on, true);
  assert.equal(d.brType, 'apnea');
  assert.equal(d.Ti, 1.3);
  assert.equal(d.setMode('PRVC'), true);
  assert.equal(d.apnea.on, false);
  assert.equal(d.mon.tvi, null);
});

test('manual alarm bounds, ordering, and automatic settings', () => {
  const d = ventilating();
  assert.equal(d.setLimit('pawHigh', 76), false);
  assert.equal(d.setLimit('pawHigh', 19), false);
  assert.equal(d.setLimit('pawHigh', 20), true);
  assert.equal(d.setLimit('pawLow', 20), false);
  assert.equal(d.setLimit('pawLow', null), true);
  assert.equal(d.setLimit('tveLow', 3000), false);
  assert.equal(d.setLimit('ftotHigh', 101), false);
  assert.equal(d.setLimit('tapnea', 10), false);
  assert.equal(d.setLimit('tapnea', 16), false);
  assert.equal(d.setLimit('tapnea', 60), true);
  assert.equal(d.autoLimits(), false);
  assert.equal(d.setLimit('pawHigh', 50), true);
  advance(d, 30);
  assert.equal(d.autoLimits(), true);
  assert.ok(d.lim.tveHigh > d.lim.tveLow);
  assert.ok(d.lim.ftotHigh > d.lim.ftotLow);
  assert.equal(d.lim.tapnea, 15);
  for (const [key, value] of Object.entries(d.lim)) {
    const { min, max, off } = DATA.LIMITS[key];
    assert.ok(value === null ? off : value >= min && value <= max, key);
  }
});

