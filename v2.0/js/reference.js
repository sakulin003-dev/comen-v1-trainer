/* Справочник по данным CV1.DATA: запуск, кнопки, режимы, тревоги, параметры, инструменты, питание, безопасность. */
(function (G) {
  'use strict';
  const CV1 = G.CV1, D = CV1.DATA;
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const experimentalNote = message => message
    ? '<p class="experimental-note">Требует проверки: ' + esc(message) + '</p>'
    : '';

  const SECTIONS = [
    ['start', 'Запуск'], ['keys', 'Кнопки'], ['modes', 'Режимы'], ['alarms', 'Тревоги'],
    ['params', 'Параметры'], ['tools', 'Инструменты'], ['power', 'Питание'], ['safety', 'Безопасность'], ['beta', 'Вопросы эксперту'],
  ];

  class Reference {
    constructor() {
      this.root = $('#ref-root');
      this.sec = 'start'; this.pri = 'all'; this.q = '';
      this.root.addEventListener('click', e => {
        const b = e.target.closest('[data-rs]');
        if (b) { this.sec = b.dataset.rs; this.render(); return; }
        const p = e.target.closest('[data-rp]');
        if (p) { this.pri = p.dataset.rp; this.renderAlarms(); }
      });
      this.root.addEventListener('input', e => {
        if (e.target.id === 'ref-q') { this.q = e.target.value; this.renderAlarms(true); }
      });
      this.render();
    }

    render() {
      const nav = '<nav class="ref-nav" aria-label="Разделы справочника">' + SECTIONS.map(([k, l]) =>
        '<button type="button" data-rs="' + k + '" class="' + (k === this.sec ? 'is-active' : '') + '" aria-pressed="' + (k === this.sec) + '">' + l + '</button>').join('') + '</nav>';
      this.root.innerHTML = '<h2 class="page-h">Справочник</h2>' + nav + '<div id="ref-body"></div>';
      const body = $('#ref-body');
      const fn = { start: 'secStart', keys: 'secKeys', modes: 'secModes', alarms: 'secAlarms', params: 'secParams', tools: 'secTools', power: 'secPower', safety: 'secSafety', beta: 'secBeta' }[this.sec];
      body.innerHTML = this[fn]();
      if (this.sec === 'alarms') this.renderAlarms();
    }

    kv(rows) {
      return '<table class="ref-tbl"><tbody>' + rows.map(r => '<tr><th scope="row">' + esc(r[0]) + '</th><td>' + esc(r[1]) + '</td></tr>').join('') + '</tbody></table>';
    }

    secStart() {
      const R = D.REFERENCE;
      return '<h3 class="card-h2">Порядок подготовки к работе</h3><ol class="ref-ol">' + R.startup.map(x => '<li>' + esc(x) + '</li>').join('') + '</ol>' +
        '<h3 class="card-h2">Пункты System Check</h3><ul class="ref-ul">' + R.sysCheckItems.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' +
        '<h3 class="card-h2">Значения по умолчанию</h3>' + this.kv(R.defaults) + experimentalNote(D.EXPERIMENTAL.patientSetup) +
        '<h3 class="card-h2">Пределы тревог по умолчанию</h3>' + this.kv(R.alarmDefaults) +
        '<h3 class="card-h2">Автоматические пределы</h3>' + this.kv(R.autoLimits) + experimentalNote(D.EXPERIMENTAL.autoLimits);
    }
    secKeys() { return '<h3 class="card-h2">Аппаратные кнопки</h3>' + this.kv(D.REFERENCE.keys); }
    secTools() { return '<h3 class="card-h2">Инструменты</h3>' + this.kv(D.REFERENCE.tools); }
    secPower() { return '<h3 class="card-h2">Питание и батарея</h3>' + this.kv(D.REFERENCE.power); }
    secSafety() { return '<h3 class="card-h2">Меры безопасности</h3><ul class="ref-ul">' + D.REFERENCE.safety.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>'; }

    secModes() {
      return '<div class="ref-modes">' + Object.keys(D.MODES).map(k => {
        const m = D.MODES[k];
        return '<article class="ref-mode"><h3>' + esc(k) + '</h3><p class="ref-ru">' + esc(m.ru) + '</p><p>' + esc(m.desc) + '</p>' + experimentalNote(D.EXPERIMENTAL.modes[k]) +
          '<p class="ref-params">Параметры: ' + m.params.map(p => '<span class="pill">' + esc(D.PARAMS[p] ? D.PARAMS[p].label : p) + '</span>').join(' ') + '</p></article>';
      }).join('') + '</div>';
    }

    secParams() {
      const rows = Object.keys(D.PARAMS).map(k => {
        const p = D.PARAMS[k];
        let range = '—';
        if (p.bool) range = 'Вкл / Выкл';
        else if (p.list) range = p.fmt(p.list[0]) + ' … ' + p.fmt(p.list.at(-1));
        else if (p.min != null) range = p.min + ' … ' + p.max + (p.special ? ' (или ' + p.special.label + ')' : '');
        let def = '—';
        if (p.def != null) def = D.formatParam(p, p.def);
        if (['tv', 'f', 'tinsp', 'exp', 'tvapnea', 'fapnea', 'apneaTinsp'].includes(k)) def = 'По IBW';
        return '<tr><th scope="row">' + esc(p.label) + '</th><td>' + esc(p.ru) + experimentalNote(D.EXPERIMENTAL.params[k]) + '</td><td>' + esc(range) + (p.unit ? ' ' + esc(p.unit) : '') + '</td><td>' + esc(def) + '</td></tr>';
      }).join('');
      return '<h3 class="card-h2">Параметры вентиляции</h3><div class="tbl-wrap"><table class="ref-tbl wide"><thead><tr><th>Параметр</th><th>Название</th><th>Диапазон</th><th>По умолч.</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
        '<p class="page-p">Таблица показывает доступные настройки тренажёра. Источники технической сверки: COMEN V1/V1A, стр. 8-2–8-3 и III-9–III-12. Параметры, требующие уточнения, перечислены в документации проекта.</p>';
    }

    secBeta() {
      return '<h3 class="card-h2">Вопросы для стендовой проверки</h3>' +
        experimentalNote(D.EXPERIMENTAL.missing) +
        experimentalNote(D.EXPERIMENTAL.monitoring) +
        '<p><a href="docs/clinical-patients-2.0.md">Спецификация библиотеки пациентов 2.0</a></p><p><a href="docs/expert-checklist.md">Скачать чек-лист эксперта (Markdown)</a></p><p><a href="docs/virtual-patient-engine-1.9.md">Спецификация физиологической модели 1.9</a></p>';
    }

    secAlarms() {
      const pris = [['all', 'Все'], ['H', '!!! Высокий'], ['M', '!! Средний'], ['L', '! Низкий']];
      return '<h3 class="card-h2">Сообщения о тревогах</h3><div class="ref-filter"><div class="seg" role="group" aria-label="Приоритет">' +
        pris.map(([k, l]) => '<button type="button" data-rp="' + k + '" class="' + (k === this.pri ? 'is-active' : '') + '">' + l + '</button>').join('') + '</div>' +
        '<label class="fld ref-search"><span>Поиск</span><input type="search" id="ref-q" placeholder="Название, причина, действие" value="' + esc(this.q) + '"></label></div><div id="ref-alarms"></div>';
    }
    renderAlarms(onlyList) {
      const box = $('#ref-alarms'); if (!box) return;
      if (!onlyList) $('.ref-filter .seg', this.root).querySelectorAll('button').forEach(b => b.classList.toggle('is-active', b.dataset.rp === this.pri));
      const q = this.q.trim().toLowerCase();
      const items = Object.keys(D.ALARMS).map(k => D.ALARMS[k]).filter(a => (this.pri === 'all' || a.pri === this.pri) &&
        (!q || (a.name + ' ' + a.ru + ' ' + a.cause + ' ' + a.action).toLowerCase().includes(q)));
      if (!items.length) { box.innerHTML = '<p class="page-p">Ничего не найдено.</p>'; return; }
      box.innerHTML = items.map(a => {
        const pr = D.PRI[a.pri];
        return '<article class="ref-alarm pri-' + a.pri + '"><div class="ref-alarm-h"><span class="ref-pri" style="--c:' + pr.color + '">' + pr.prefix + '</span><h4>' + esc(a.name) + '</h4><span class="ref-ru">' + esc(a.ru) + '</span></div>' +
          '<dl><dt>Причина</dt><dd>' + esc(a.cause) + '</dd><dt>Действия</dt><dd>' + esc(a.action) + '</dd></dl></article>';
      }).join('');
    }
  }

  CV1.Reference = Reference;
})(window);

