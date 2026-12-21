/* Учебные сценарии: описания, исполнитель (без DOM) и интерфейс. */
(function (G) {
  'use strict';
  const CV1 = G.CV1;
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const A = CV1.Attempts;
  const HINT_COST = 10, MISTAKE_COST = 15, SKIP_COST = 15;

  /* ---------- вспомогательные функции подготовки ---------- */
  function ready(d) {           // аппарат включён, System Check пройден
    d.power = 'standby';
    d.lastSysCheck = { overall: 'Passed', passed: true, t: 0 };
  }
  function run(d, sec) { const n = Math.round(sec / 0.02); for (let i = 0; i < n; i++) d.step(0.02); }
  function noAlarms(d) { return d.activeList.length === 0; }

  /* ---------- описания сценариев ---------- */
  const SCENARIOS = [
    {
      id: 'prep', title: 'Подготовка и Quick Vent', level: 'Базовый', minutes: 5,
      briefing: 'Аппарат выключен и подключён к сети. Нужно подготовить его к работе, проверить и экстренно запустить вентиляцию взрослому пациенту примерно 70 кг.',
      setup() { /* аппарат выключен */ },
      steps: [
        { text: 'Включите аппарат: нажмите кнопку Power / Standby.', hint: 'Кнопка с символом питания слева под экраном.', check: d => d.power !== 'off' },
        { text: 'Дождитесь самотестирования при включении. Убедитесь, что оба индикатора мигнули и прозвучал звуковой сигнал.', hint: 'Если индикатор или звук не сработали, использовать аппарат нельзя.', check: d => d.power === 'standby' },
        { text: 'В режиме ожидания запустите System Check и дождитесь результата Passed. Контур закройте заглушкой по запросу.', hint: 'Стартовый экран: группа «Проверки и калибровка», кнопка System Check.', check: d => d.lastSysCheck && d.lastSysCheck.passed },
        { text: 'Нажмите Quick Vent и выберите пациента с IBW 70 кг.', hint: 'Quick Vent запускает режим PRVC: TV 490 мл, f 10, PEEP 3, O₂ 50 %.', check: d => d.power === 'vent' && d.mode === 'PRVC' && d.patient.ibw === 70 },
        { text: 'Откройте окно пределов тревог и проверьте значения. Запомните: Paw ↑ по умолчанию 50, Paw ↓ выключен.', hint: 'Кнопка пределов тревог в нижней панели экрана.', check: (d, c) => c.did(/Открыто окно пределов тревог/) },
        { text: 'Установите концентрацию O₂ 60 %.', hint: 'Нажмите на плитку параметра O₂ и поверните ручку.', check: d => d.set.o2 === 60 },
      ],
      traps: [
        { id: 'nocheck', critical: true, text: 'Вентиляция запущена без пройденного System Check.', test: d => d.power === 'vent' && !(d.lastSysCheck && d.lastSysCheck.passed) },
      ],
      debrief: [
        'Перед каждым использованием аппарат проходит самотестирование при включении, а System Check проверяет датчики, клапаны, утечку и O₂.',
        'Quick Vent экстренно запускает PRVC по IBW: 70 кг даёт TV 490 мл и f 10, 25 кг даёт TV 180 мл и f 15, 10 кг даёт TV 70 мл и f 20.',
        'Пределы тревог после запуска нужно проверять и подстраивать под пациента.',
      ],
    },
    {
      id: 'newpatient', title: 'Новый пациент: P-A/C', level: 'Базовый', minutes: 7,
      briefing: 'Женщина, рост 165 см. Нужно запустить контролируемую вентиляцию по давлению (P-A/C) с заданными параметрами и настроить пределы тревог.',
      setup(d) { ready(d); },
      steps: [
        { text: 'New Patient: пол женский, рост 165 см, режим P-A/C. Запустите вентиляцию.', hint: 'IBW рассчитывается по полу и росту, для этого пациента около 57 кг.', check: d => d.power === 'vent' && d.patient.sex === 'f' && d.patient.height === 165 && d.mode === 'P-A/C' },
        { text: 'Установите ΔPinsp 12, PEEP 5, f 14.', hint: 'Нажмите плитку параметра, поверните ручку, нажмите её для подтверждения.', check: d => d.set.dpinsp === 12 && d.set.peep === 5 && d.set.f === 14 },
        { text: 'Установите O₂ 40 %.', hint: 'Плитка O₂.', check: d => d.set.o2 === 40 },
        { text: 'Вручную задайте в тренажёре Paw ↑ = 30.', hint: 'Откройте «Пределы тревог» и отрегулируйте Paw ↑. Функция «Авто» доступна в свободной практике для проверки.', check: (d, c) => d.lim.pawHigh === 30 && c.did(/Предел pawHigh = 30$/) },
        { text: 'Выполните паузу на вдохе (Tools, Insp Hold) и прочтите Pplat и Cstat.', hint: 'Удерживайте кнопку паузы на вдохе до 15 с, значения появятся через секунду.', check: (d, c) => c.did(/Пауза на вдохе: Pplat \d/) },
      ],
      traps: [
        { id: 'pawhigh', text: 'Превышен условный учебный порог Paw 60 смH₂O.', test: d => d.lim.pawHigh != null && d.lim.pawHigh > 60 },
      ],
      debrief: [
        'При ручном изменении f и ΔPinsp пределы MV и TVe не пересчитываются сами: их нужно обновить.',
        'В этом задании 30 и 60 смH₂O — условные учебные значения, не универсальные безопасные пределы.',
        'Пауза на вдохе даёт Pplat и статическую податливость Cstat, это основа для оценки механики лёгких.',
      ],
    },
    {
      id: 'disconnect', title: 'Разъединение контура', level: 'Базовый', minutes: 5,
      briefing: 'Пациент вентилируется в режиме PRVC. Через несколько секунд произойдёт неисправность. Действуйте по приоритетам: сначала безопасность пациента.',
      setup(d) { ready(d); d.startQuick(70); d.setLungPreset('normal'); run(d, 25); d.alarms = {}; },
      steps: [
        { text: 'Наблюдайте за пациентом и показателями (около 8 с).', wait: 8, onDone(d, c) { c.mem.faultT = d.clock; d.setFault('disc', true); } },
        { text: 'Прозвучала тревога высокого приоритета. Приостановите звук тревоги кнопкой Alarm Audio Paused.', hint: 'Кнопка с перечёркнутым колокольчиком. Звук ставится на паузу на 120 с, индикация остаётся.', check: d => d.audioPause > 0 },
        { text: 'Подготовьте мешок Амбу: альтернативная вентиляция должна быть под рукой.', hint: 'Панель «Действия у кровати».', check: d => d.bvm },
        { text: 'Откройте список тревог и прочитайте причину и рекомендуемые действия.', hint: 'Нажмите на строку тревоги вверху экрана.', check: (d, c) => c.didAfter(/Открыт список тревог/, c.mem.faultT) },
        { text: 'Найдите и устраните разъединение контура.', hint: 'Панель «Действия у кровати»: подсоединить контур.', check: d => !d.faults.disc },
        { text: 'Убедитесь, что вентиляция восстановилась и тревог нет, затем уберите мешок Амбу.', hint: 'Адаптация PRVC занимает несколько дыханий.', check: d => !d.bvm && noAlarms(d) && d.mon.tve > 200 },
      ],
      traps: [],
      debrief: [
        'При Tube Disconnected сначала обеспечьте вентиляцию пациента вручную, затем ищите причину.',
        'Пауза звука действует 120 с и не отключает тревоги: индикатор и сообщение остаются.',
        'После устранения причины аппарат продолжает вентиляцию с автоматической адаптацией PRVC.',
      ],
    },
    {
      id: 'occlusion', title: 'Перегиб трубки', level: 'Средний', minutes: 8,
      briefing: 'Пациент вентилируется в режиме P-A/C. Затем падает дыхательный объём. Определите причину, устраните её и оцените механику лёгких.',
      setup(d) {
        ready(d); d.startNew({ sex: 'm', height: 175, mode: 'P-A/C' }); d.setLungPreset('normal');
        d.set.dpinsp = 12; run(d, 25); d.alarms = {};
      },
      steps: [
        { text: 'Наблюдайте за показателями (около 8 с).', wait: 8, onDone(d, c) { c.mem.faultT = d.clock; d.setFault('kink', true); } },
        { text: 'Появились тревоги по объёму и вентиляции. Откройте список тревог и найдите тревогу Tube Blocked.', hint: 'Нажмите на строку тревоги вверху экрана.', check: (d, c) => c.didAfter(/Открыт список тревог/, c.mem.faultT) },
        { text: 'Устраните перегиб или окклюзию трубки.', hint: 'Панель «Действия у кровати»: расправить трубку.', check: d => !d.faults.kink },
        { text: 'Дождитесь исчезновения тревог.', hint: 'Тревоги снимаются после нескольких нормальных дыханий.', check: d => noAlarms(d) && d.mon.tve > 300 },
        { text: 'Выполните паузу на вдохе и прочтите Cstat: это поможет отличить проблему трубки от проблемы лёгких.', hint: 'Tools, Insp Hold.', check: (d, c) => c.did(/Пауза на вдохе: Pplat \d/) },
      ],
      traps: [],
      debrief: [
        'Падение TVe и MV вместе с Tube Blocked указывает на препятствие в контуре или трубке, а не на ухудшение лёгких.',
        'Если Cstat в норме, а пиковое давление и сопротивление выросли, ищите проблему в проходимости дыхательных путей.',
      ],
    },
    {
      id: 'o2lost', title: 'Потеря подачи кислорода', level: 'Средний', minutes: 6,
      briefing: 'Пациент вентилируется с FiO₂ 60 %. Источник кислорода выйдет из строя. Нужно распознать проблему и восстановить подачу.',
      setup(d) { ready(d); d.startQuick(70); d.set.o2 = 60; d.fio2 = 60; run(d, 20); d.alarms = {}; },
      steps: [
        { text: 'Наблюдайте за показателями (около 8 с).', wait: 8, onDone(d, c) { c.mem.faultT = d.clock; d.setFault('o2Lost', true); } },
        { text: 'Приостановите звук тревоги O2 Supply Error.', hint: 'Кнопка с колокольчиком под экраном.', check: d => d.audioPause > 0 },
        { text: 'Подготовьте мешок Амбу с кислородом из резервного источника.', hint: 'Панель «Действия у кровати».', check: d => d.bvm },
        { text: 'Восстановите подачу кислорода.', hint: 'Проверьте шланг высокого давления и баллон.', check: d => !d.faults.o2Lost },
        { text: 'Дождитесь возврата FiO₂ к заданному значению и исчезновения тревог, затем уберите мешок.', hint: 'FiO₂ растёт постепенно.', check: d => !d.bvm && noAlarms(d) && d.fio2 >= 55 },
      ],
      traps: [
        { id: 'fio2low', text: 'Развилась тревога FiO2 Too Low: подача O₂ отсутствовала дольше 30 с.', test: d => !!d.alarms.FIO2_LOW },
      ],
      debrief: [
        'O2 Supply Error возникает сразу, FiO2 Too Low присоединяется, если FiO₂ ниже предела дольше 30 с или ниже 18 % сразу.',
        'Давление источника O₂ высокого давления должно быть 280–600 кПа; при потере подачи FiO₂ постепенно снижается к уровню воздуха (около 21 %).',
      ],
    },
    {
      id: 'battery', title: 'Отключение сети и батарея', level: 'Средний', minutes: 6,
      briefing: 'Аппарат работает от сети. Скоро пропадёт внешнее питание, а батарея заряжена не полностью. Время разряда ускорено для тренировки.',
      setup(d) { ready(d); d.startQuick(70); run(d, 15); d.alarms = {}; d.batt = 35; d.battAccel = 120; },
      steps: [
        { text: 'Наблюдайте за показателями (около 5 с).', wait: 5, onDone(d, c) { c.mem.faultT = d.clock; d.setAC(false); } },
        { text: 'Прочтите сообщение о питании в списке тревог.', hint: 'Нажмите на строку тревоги вверху экрана.', check: (d, c) => c.didAfter(/Открыт список тревог/, c.mem.faultT) },
        { text: 'Восстановите внешнее питание до тревоги Battery Running Out.', hint: 'Панель «Действия у кровати»: подключить сеть.', check: d => d.ac },
        { text: 'Убедитесь, что тревоги питания исчезли.', hint: 'Подождите несколько секунд.', check: d => noAlarms(d) },
      ],
      traps: [
        { id: 'battout', text: 'Допущена тревога Battery Running Out: питание восстановлено слишком поздно.', test: d => !!d.alarms.BATT_OUT },
      ],
      debrief: [
        'Тревога Low Battery появляется при заряде 11–19 % (около 10 мин работы), Battery Running Out при заряде ниже 11 % (около 300 с).',
        'При пропадании внешнего питания сразу ищите источник сети и не ждите критических уровней.',
        'Время работы от полностью заряженной батареи: примерно 280 мин, а с двумя батареями около 560 мин.',
      ],
    },
    {
      id: 'apnea', title: 'Апноэ в режиме CPAP/PSV', level: 'Средний', minutes: 7,
      briefing: 'Пациент дышит самостоятельно в режиме CPAP/PSV. Через несколько секунд самостоятельное дыхание прекратится.',
      setup(d) {
        ready(d); d.startNew({ sex: 'm', height: 175, mode: 'CPAP/PSV' }); d.setLungPreset('awake'); run(d, 30); d.alarms = {};
      },
      steps: [
        { text: 'Наблюдайте за показателями (около 8 с).', wait: 8, onDone(d, c) { c.mem.faultT = d.clock; d.setLungPreset('normal'); } },
        { text: 'Откройте список тревог и убедитесь, что причиной является отсутствие дыхательных усилий. Аппарат включает апноэ-вентиляцию.', hint: 'Тревоги Apnea и Apnea Ventilation появляются через время Tapnea (15 с).', check: (d, c) => c.didAfter(/Открыт список тревог/, c.mem.faultT) },
        { text: 'Переведите пациента на контролируемый режим вентиляции (P-A/C, PRVC, P-SIMV или PRVC-SIMV).', hint: 'Плитка режима вентиляции в верхней части экрана.', check: d => ['P-A/C', 'PRVC', 'P-SIMV', 'PRVC-SIMV'].includes(d.mode) },
        { text: 'Убедитесь, что тревоги апноэ сняты и минутная вентиляция достаточна.', hint: 'Подождите несколько дыханий.', check: d => !d.alarms.APNEA && !d.alarms.APNEA_VENT && d.mon.mve >= 4 },
      ],
      traps: [],
      debrief: [
        'В CPAP/PSV аппарат не обеспечивает обязательных вдохов, поэтому при отсутствии усилий включается апноэ-вентиляция.',
        'Апноэ-вентиляция заканчивается после двух подряд самостоятельных вдохов. При отсутствии восстановления переведите пациента на контролируемый режим.',
      ],
    },
    {
      id: 'autopeep', title: 'Ауто-PEEP при ХОБЛ', level: 'Продвинутый', minutes: 10,
      briefing: 'Пациент с обструктивным заболеванием вентилируется с высокой частотой и коротким выдохом. Нужно выявить скрытое остаточное давление (PEEPi) и устранить его.',
      setup(d) {
        ready(d); d.startNew({ sex: 'm', height: 175, mode: 'P-A/C' }); d.setLungPreset('copd');
        d.set.f = 24; d.set.ie = 1.5; d.set.dpinsp = 18; d.set.peep = 3;
        d.lim.mvHigh = 20; d.lim.tveHigh = 1500; d.lim.ftotHigh = 60; d.lim.pawHigh = 60;
        run(d, 60); d.alarms = {};
      },
      steps: [
        { text: 'Выполните паузу на выдохе (Tools, Exp Hold) и прочтите PEEPi. Он должен быть не меньше 2 смH₂O.', hint: 'Удерживайте кнопку паузы на выдохе, пока на экране не появится значение PEEPi (при низкой частоте это занимает до 8 с).', check: (d, c) => { if (d.mon.peepi != null && d.mon.peepi >= 2) { c.mem.first = d.mon.peepi; return true; } return false; } },
        { text: 'Удлините выдох: уменьшите частоту f до 12 и ниже либо увеличьте соотношение I:E до 1:3 и более.', hint: 'Плитки f и I:E. Чем меньше f и больше E в I:E, тем больше время выдоха.', check: d => d.set.f <= 12 || d.set.ie >= 3 },
        { text: 'Подождите несколько дыханий и повторите паузу на выдохе: PEEPi должен снизиться хотя бы на 30 %.', hint: 'Дождитесь около 30 с после изменения настроек.', check: (d, c) => d.mon.peepi != null && d.mon.peepi < (c.mem.first || 3) * 0.7 && c.did(/Пауза на выдохе: PEEPi/) && c.sinceCount(/Пауза на выдохе: PEEPi/) >= 1 },
      ],
      traps: [],
      debrief: [
        'При обструкции выдох не успевает завершиться до следующего вдоха: в лёгких остаётся воздух и создаётся внутреннее положительное давление (ауто-PEEP).',
        'Пауза на выдохе выявляет PEEPi. Снижение частоты и удлинение выдоха уменьшают его.',
        'В CPAP пауза на выдохе недоступна, как и пауза на вдохе.',
      ],
    },
    {
      id: 'quickped', title: 'Quick Vent: ребёнок 25 кг', level: 'Базовый', minutes: 4,
      briefing: 'Требуется срочно начать вентиляцию ребёнка весом около 25 кг. Аппарат выключен и подготовлен.',
      setup(d) { ready(d); d.setLungPreset('child'); },
      steps: [
        { text: 'Нажмите Quick Vent и выберите IBW 25 кг.', hint: 'Должны установиться TV 180 мл и f 15.', check: d => d.power === 'vent' && d.patient.ibw === 25 && d.set.tv === 180 && d.set.f === 15 },
        { text: 'Установите O₂ 40 %.', hint: 'Плитка O₂.', check: d => d.set.o2 === 40 },
        { text: 'Подождите несколько дыханий и убедитесь, что вентиляция идёт без тревог.', hint: 'Адаптация PRVC занимает несколько дыханий.', check: d => noAlarms(d) && d.mon.tve != null && d.mon.tve > 120 },
      ],
      traps: [],
      debrief: [
        'Quick Vent для IBW 25 кг: PRVC, TV 180 мл, f 15, PEEP 3, I:E 1:2, O₂ 50 %.',
        'В модели тренажёра пациент с IBW от 15 до 35 кг считается педиатрическим, а до 15 кг младенцем: от типа зависят пределы тревог, поэтому проверьте их после запуска.',
      ],
    },
    {
      id: 'suction', title: 'Санация дыхательных путей', level: 'Средний', minutes: 6,
      briefing: 'Пациенту на ИВЛ необходима санация. Нужно обеспечить предварительное обогащение кислородом и корректно отсоединить пациента.',
      setup(d) { ready(d); d.startQuick(70); run(d, 15); d.alarms = {}; },
      steps: [
        { text: 'Откройте Tools и запустите процедуру санации. Выберите длительность обогащения 30 с.', hint: 'Tools: «Санация». Отрицательное давление для отсоса аппарат не создаёт.', check: d => !!d.suction },
        { text: 'Дождитесь окончания пред-обогащения кислородом. Затем нажмите «Отсоединить пациента».', hint: 'Ждите, пока кислородная полоса на экране завершится.', check: d => d.suction && d.suction.stage === 'disc' },
        { text: 'После санации подсоедините контур.', hint: 'Кнопка «Контур подсоединён» на экране.', check: d => d.suction && d.suction.stage === 'post' },
        { text: 'Дождитесь завершения пост-обогащения и возврата к обычной вентиляции.', hint: 'Подождите около 30 с.', check: d => d.suction === null && d.o2up === null },
      ],
      traps: [
        { id: 'early', text: 'Пациент отсоединён до окончания пред-обогащения.', test: d => !!(d.suction && d.suction.early) },
      ],
      debrief: [
        'Пред-обогащение кислородом создаёт запас на время отсоединения. Не отсоединяйте пациента до окончания этапа.',
        'Аппарат не создаёт разрежение для санации: используется отдельный отсос.',
        'После санации выполняется пост-обогащение, после чего вентиляция возвращается к заданным параметрам.',
      ],
    },
  ];

  // MVP 0.5: самостоятельные задания без кнопок физических манипуляций.
  // 1.7: неисправности создаёт сценарий, устранение выполняется обучаемым.
  const MVP_IDS = ['prep', 'newpatient', 'alarms05', 'disconnect05', 'pressure05', 'oxygen05', 'power17'];
  SCENARIOS.push({
    id:'alarms05', title:'Пределы тревог', level:'Базовый', minutes:5,
    briefing:'Аппарат вентилирует учебного взрослого пациента. Откройте настройки тревог и потренируйтесь изменять предел давления вручную.',
    setup(d){ ready(d); d.startQuick(70); run(d, 20); },
    steps:[
      {text:'Откройте окно пределов тревог на экране аппарата.', hint:'Используйте кнопку тревог на экране.', check:(d,c)=>c.did(/Открыто окно пределов тревог/)},
      {text:'Вручную установите в тренажёре Paw ↑ = 40 смH₂O.', hint:'Используйте кнопки изменения Paw ↑ в окне пределов.', check:(d,c)=>d.lim.pawHigh===40 && c.did(/Предел pawHigh = 40$/)},
      {text:'Проверьте, что верхний предел Paw установлен и не превышает 60 смH₂O.', hint:'Проверьте Paw ↑.', check:d=>Number.isFinite(d.lim.pawHigh)&&d.lim.pawHigh<=60},
    ],
    traps:[{id:'paw-too-high',critical:true,text:'Paw ↑ превышает учебный порог 60 смH₂O.',test:d=>d.lim.pawHigh>60}],
    debrief:['Пределы тревог нужно проверять после изменения параметров вентиляции.','Числовые пороги и алгоритмы требуют проверки по оригинальному руководству COMEN V1 и медицинским экспертом.']
  });
  function emergencyScenario({id,title,fault,alarmId,action,task,hint,power=false}){
    const isFault=d=>power?!d.ac:!!d.faults[fault];
    const restore=(d,c)=>{const event=c.mem.bedside?.[action];return !!event&&event.changed&&event.t>=c.mem.faultAt&&!isFault(d);};
    const inject=(d,c)=>{c.mem.faultAt=d.clock; if(power)d.setAC(false);else d.setFault(fault,true);};
    return {
      id,title,level:'Средний',minutes:5,
      briefing:'Идёт учебная вентиляция. Неисправность появится автоматически. Используйте экран аппарата и панель «Действия у кровати». Восстановление больше не выполняется автоматически.',
      setup(d){ready(d);d.startQuick(70);run(d,90);d.alarms={};},
      steps:[
        {text:'Наблюдайте за монитором в течение 5 секунд.',wait:5,onDone:inject,onSkip:inject},
        {text:'Откройте список тревог после появления неисправности. Если причина уже устранена, проверьте список или историю тревог.',
          hint:'Нажмите на верхнюю строку тревог.',
          check:(d,c)=>{
            // Не блокировать обучаемого, устранившего причину до регистрации тревоги.
            // Но просмотр до начала события не засчитывать.
            const alarm=d.alarms[alarmId]||d.inactive.find(x=>x.id===alarmId&&x.t0>=c.mem.faultAt);
            const since=alarm?Math.max(c.mem.faultAt,alarm.t0):restore(d,c)?c.mem.bedside[action].t:null;
            return since!=null&&c.didAfter(/Открыт список тревог/,since);
          },
          onDone(d,c){c.mem.reviewedAt=d.clock;}},
        {text:task,hint,check:restore},
        {text:'Проследите обновление учебных показателей и убедитесь, что причина неисправности устранена.',
          hint:'Для обновления показателей и списка тревог требуется время модели.',
          check:(d,c)=>restore(d,c)&&d.power==='vent'&&!d.alarms[alarmId]&&d.mon.tve>150&&c.elapsed()>=4},
      ],
      traps:[{id:'unreviewed',critical:true,text:'Список тревог в учебном задании не проверен.',test:(d,c)=>c.mem.faultAt!=null&&d.clock-c.mem.faultAt>60&&!c.mem.reviewedAt}],
      debrief:['Действия у кровати и изменения состояния фиксируются в отчёте.','Это модель интерфейса и неисправностей, а не алгоритм оказания помощи. Реальные действия определяются руководством и локальными протоколами.','Показатели виртуального пациента демонстрационные; медицинская экспертиза не завершена.']
    };
  }
  SCENARIOS.push(emergencyScenario({id:'disconnect05',title:'Отсоединение контура: тревога',fault:'disc',alarmId:'TUBE_DISC',action:'reconnect',task:'В учебной панели восстановите соединение контура.',hint:'Действия у кровати → Подсоединить контур.'}));
  SCENARIOS.push(emergencyScenario({id:'pressure05',title:'Окклюзия контура: тревога',fault:'kink',alarmId:'TUBE_BLOCK',action:'unkink',task:'В учебной панели устраните виртуальную окклюзию.',hint:'Действия у кровати → Расправить трубку.'}));
  SCENARIOS.push(emergencyScenario({id:'oxygen05',title:'Потеря подачи O₂',fault:'o2Lost',alarmId:'O2_SUPPLY',action:'o2',task:'В учебной панели восстановите виртуальную подачу O₂.',hint:'Действия у кровати → Восстановить подачу O₂.'}));
  SCENARIOS.push(emergencyScenario({id:'power17',title:'Потеря внешнего питания',power:true,alarmId:'BATT_USE',action:'ac',task:'В учебной панели восстановите внешнее питание.',hint:'Действия у кровати → Подключить сеть.'}));

  /* ---------- исполнитель ---------- */
  function buildAttemptReport(a) { return a && a.done ? A.buildText(a.record || A.record(a)) : ''; }
  class Runner {
    constructor(dev, opts={}) {
      this.dev=dev; this.active=null; this.h=[];
      this.now=opts.now || (()=>Date.now());
      let storage=opts.storage;
      if(!storage) { try { storage=G.localStorage; } catch(_) {} }
      this.archive=new A.Archive(storage);
      this.assignment=null;
      dev.on('bedside', e=>{
        const a=this.active;
        if(!a||a.done||!e.changed)return;
        (a.mem.bedside||(a.mem.bedside={}))[e.action]=e;
      });
      dev.on('log', e=>{
        const a=this.active;
        if(!a || a.done) return;
        const ev={t:Math.max(0,+(e.t-a.t0).toFixed(2)),type:e.type,text:e.text};
        if(a.events.length<A.MAX_EVENTS) a.events.push(ev); else a.eventsTruncated=true;
      });
    }
    on(fn){this.h.push(fn);}
    emit(){this.h.forEach(f=>f());}
    get list(){return SCENARIOS.filter(s=>MVP_IDS.includes(s.id));}
    elapsed(a=this.active){return a?Math.max(0,Math.floor((this.now()-a.startMs)/1000)):0;}
    remaining(){const a=this.active;return a&&a.limitSeconds!=null?Math.max(0,a.limitSeconds-this.elapsed(a)):null;}
    startRandom(passScore=70){
      const last=this.archive.entries.find(r=>r.mode==='check');
      this.start(A.selectTicket(this.list.map(s=>s.id),last?.scenarioId),{mode:'check',passScore});
    }
    start(id,opts={}){
      const def=this.list.find(s=>s.id===id); if(!def)return false;
      if(this.active&&!this.active.done) this.finish('aborted');
      this.active=null;
      const d=this.dev;d.hardReset();def.setup(d);
      const t0=d.clock, startMs=this.now();
      const mode=opts.mode==='check'?'check':'practice';
      const a=this.active={def, id:startMs.toString(36)+'-'+Math.random().toString(36).slice(2,9), i:0,t0,stepT:t0,
        startMs,startedAt:new Date(startMs).toISOString(),mode,passScore:A.threshold(opts.passScore),
        limitSeconds:mode==='check'?def.minutes*60:null,hints:0,hintShown:false,mistakes:[],skipped:0,
        critical:false,passed:false,done:false,score:0,mem:{},stepDone:[],stepTimes:[],events:[],eventsTruncated:false};
      a.ctx={
        mem:a.mem,
        did:re=>d.logs.some(e=>e.t>=a.t0&&re.test(e.text)),
        didAfter:(re,t)=>t!=null&&d.logs.some(e=>e.t>t&&re.test(e.text)),
        sinceCount:re=>d.logs.filter(e=>e.t>a.stepT&&re.test(e.text)).length,
        elapsed:()=>d.clock-a.stepT
      };
      d.addLog('sys','Сценарий: '+def.title);this.enter();d.emit('change');this.emit();return true;
    }
    enter(){
      const a=this.active,d=this.dev;a.stepT=d.clock;a.hintShown=false;
      const s=a.def.steps[a.i];if(s&&s.onEnter)s.onEnter(d,a.ctx);
    }
    tick(){
      const a=this.active;if(!a||a.done)return;
      if(a.limitSeconds!=null&&this.remaining()<=0){this.finish('timeout');return;}
      const d=this.dev,s=a.def.steps[a.i];
      a.def.traps.forEach(t=>{
        if(!a.mistakes.some(m=>m.id===t.id)&&t.test(d,a.ctx)){
          a.mistakes.push({id:t.id,text:t.text,critical:!!t.critical,at:this.elapsed(a)});
          if(t.critical)a.critical=true;
          d.addLog('sys','Ошибка сценария: '+t.text);this.emit();
        }
      });
      if(a.def.onTick)a.def.onTick(d,a.ctx);
      const ok=s.wait!=null&&!s.check?d.clock-a.stepT>=s.wait:!!(s.check&&s.check(d,a.ctx));
      if(ok)this.advance(false);
    }
    advance(skipped){
      const a=this.active,d=this.dev;if(!a||a.done||(skipped&&a.mode==='check'))return;
      if(a.limitSeconds!=null&&this.remaining()<=0){this.finish('timeout');return;}
      const s=a.def.steps[a.i];if(skipped)a.skipped++;
      a.stepDone[a.i]=skipped?'skip':'ok';a.stepTimes[a.i]=this.elapsed(a);
      if(!skipped&&s.onDone)s.onDone(d,a.ctx);
      if(skipped&&s.onSkip)s.onSkip(d,a.ctx);
      d.addLog('sys','Шаг '+(a.i+1)+': '+(skipped?'пропущен':'выполнен'));
      a.i++;if(a.i>=a.def.steps.length)this.finish();else{this.enter();this.emit();}
    }
    finish(reason='complete'){
      const a=this.active;if(!a||a.done)return;
      const steps=a.def.steps.map((_,i)=>a.stepDone[i]||'pending');
      Object.assign(a,A.grade({hints:a.hints,mistakes:a.mistakes,steps,reason,passScore:a.passScore}));
      a.time=this.elapsed(a);a.simSeconds=Math.max(0,Math.round(this.dev.clock-a.t0));
      a.finishedAt=new Date(this.now()).toISOString();
      this.dev.addLog('sys','Сценарий завершён: '+a.score+' баллов; '+A.statusName(a.status));
      a.done=true;a.record=A.record(a);this.archive.add(a.record);this.emit();
    }
    hint(){
      const a=this.active;if(!a||a.done||a.mode==='check'||!a.def.steps[a.i].hint)return;
      if(!a.hintShown){a.hintShown=true;a.hints++;this.dev.addLog('sys','Подсказка к шагу '+(a.i+1));}
      this.emit();
    }
    skip(){this.advance(true);}
    abort(){if(this.active&&!this.active.done)this.finish('aborted');this.active=null;this.emit();}
  }

  CV1.buildAttemptReport=buildAttemptReport;
  CV1.SCENARIOS=SCENARIOS; CV1.ScenarioRunner=Runner;
})(typeof window !== 'undefined' ? window : globalThis);
