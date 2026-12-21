/* Fictional adult cases. Initial assumptions of exercises, not clinical targets. */
(function(G){
  'use strict';
  const CV1=G.CV1, {PROFILES}=CV1.PHYSIOLOGY, F=CV1.GAS;
  const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x);}return x;};
  const make=(c)=>freeze({...c,gas:{...PROFILES[c.base],...c.gas},faults:{disc:false,kink:false,o2Lost:false,...c.faults}});
  const cases=[
    make({id:'postop',title:'Послеоперационная вентиляция',category:'Контрольный профиль',age:54,sex:'m',height:178,weight:82,base:'normal',
      history:'После плановой операции под общей анестезией. Пациент седатирован; самостоятельных вдохов нет.',
      exam:'Дыхание проводится симметрично. Гемодинамика исходно стабильна.',
      investigations:'Условная рентгенограмма: без значимых очаговых изменений.',
      goals:['Сопоставить заданные и измеренные параметры аппарата.','Сравнить давление, объём, минутную вентиляцию и газы крови.'],
      lung:{C:48,R:9,RexpFactor:1,effortRate:0,drive:0},gas:{pao2:100,paco2:39,hb:13.6},vitals:{hr:78,sbp:118,dbp:72},vent:{mode:'P-A/C',settings:{o2:35,peep:5,dpinsp:12,f:12,ie:2}}}),
    make({id:'ards',title:'ОРДС',category:'Рестрикция и шунт',age:62,sex:'f',height:165,weight:76,base:'ards',
      history:'На фоне тяжёлой инфекции развилась острая дыхательная недостаточность. Интубирована, седатирована.',
      exam:'Диффузные влажные хрипы, снижение растяжимости лёгких.',
      investigations:'Условная визуализация: двусторонние диффузные затемнения; эхоКГ не предполагает ведущую кардиогенную причину.',
      goals:['Оценить сниженный объём при том же давлении и выраженные нарушения оксигенации.','Наблюдать расчётные P/F, ΔP и динамику газов крови.'],
      lung:{C:24,R:8,RexpFactor:1,effortRate:0,drive:0},gas:{pao2:58,paco2:49,shunt:.35,hco3:24,hb:11.2,frc:.85},vitals:{hr:112,sbp:102,dbp:60},vent:{mode:'P-A/C',settings:{o2:60,peep:8,dpinsp:15,f:18,ie:2}}}),
    make({id:'copd',title:'Обострение ХОБЛ',category:'Обструкция',age:69,sex:'m',height:171,weight:64,base:'copd',
      history:'Длительный анамнез ХОБЛ, хроническая гиперкапния. Инвазивная вентиляция после ухудшения дыхания.',
      exam:'Удлинённый выдох, рассеянные сухие хрипы.',
      investigations:'Условная визуализация: гиперинфляция; повышенный HCO₃⁻ задан как исходная хроническая компенсация.',
      goals:['Оценить поток на выдохе, PEEPi и разницу Ppeak/Pplat.','Сопоставить PaCO₂ и EtCO₂ с эффективной вентиляцией.'],
      lung:{C:65,R:25,RexpFactor:1.35,effortRate:0,drive:0},gas:{pao2:68,paco2:62,hco3:31,cap:31,hb:15.5},vitals:{hr:104,sbp:136,dbp:82},vent:{mode:'P-A/C',settings:{o2:35,peep:5,dpinsp:15,f:18,ie:2}}}),
    make({id:'asthma',title:'Тяжёлая бронхиальная астма',category:'Обструкция',age:32,sex:'f',height:168,weight:59,base:'asthma',
      history:'Длительный приступ бронхиальной астмы; интубирована, седатирована.',
      exam:'Резко удлинённый выдох, затруднённое проведение дыхания.',
      investigations:'Условная визуализация: повышенная воздушность лёгких; очаговых изменений не задано.',
      goals:['Наблюдать экспираторную постоянную времени, капнограмму и признаки неполного выдоха.','Сопоставить давление и объём при изменении механики.'],
      lung:{C:44,R:38,RexpFactor:1.5,effortRate:0,drive:0},gas:{pao2:74,paco2:56,hco3:24,frc:2.8,deadSpace:3.0},vitals:{hr:126,sbp:110,dbp:68},vent:{mode:'P-A/C',settings:{o2:50,peep:4,dpinsp:17,f:15,ie:2}}}),
    make({id:'pneumonia',title:'Пневмония с дыхательной недостаточностью',category:'Рестрикция и шунт',age:47,sex:'m',height:182,weight:91,base:'ards',
      history:'Лихорадка и нарастающая дыхательная недостаточность на фоне пневмонии; пациент интубирован.',
      exam:'Неравномерное проведение дыхания, локальные влажные хрипы.',
      investigations:'Условная визуализация: очаговая консолидация, без моделирования отдельных долей.',
      goals:['Сравнить шунт и оксигенацию с контрольным профилем.','Оценить изменение газов крови при изменении работы аппарата.'],
      lung:{C:34,R:12,RexpFactor:1.1,effortRate:0,drive:0},gas:{pao2:65,paco2:43,hco3:23,shunt:.23,recruit:.3,frc:1.5,deadSpace:2.7,metabolism:1.25,hb:12.8,gap:6,slope:.5},vitals:{hr:110,sbp:116,dbp:70},vent:{mode:'P-A/C',settings:{o2:50,peep:7,dpinsp:14,f:16,ie:2}}}),
    make({id:'edema',title:'Кардиогенный отёк лёгких',category:'Рестрикция и шунт',age:72,sex:'f',height:160,weight:73,base:'ards',
      history:'Декомпенсация сердечной недостаточности с выраженной одышкой. Интубирована.',
      exam:'Двусторонние влажные хрипы, признаки застоя.',
      investigations:'Условная визуализация: двусторонний застой; сниженная насосная функция сердца задана через Q.',
      goals:['Различить низкую оксигенацию и низкую доставку O₂ при сниженной перфузии.','Сравнить CaO₂, DO₂ и расчётную SvO₂.'],
      lung:{C:30,R:11,RexpFactor:1,effortRate:0,drive:0},gas:{pao2:60,paco2:46,hco3:24,shunt:.28,recruit:.4,frc:1.2,q:3.6,hb:10.8},vitals:{hr:122,sbp:100,dbp:64},vent:{mode:'P-A/C',settings:{o2:60,peep:8,dpinsp:14,f:16,ie:2}},
      limitation:'Нет модели сердца, жидкости и лекарственной терапии: Q задан, а не изменяется как гемодинамический ответ.'}),
    make({id:'apnea',title:'Угнетение дыхательного центра',category:'Нарушение дыхательного привода',age:41,sex:'m',height:176,weight:78,base:'normal',
      history:'После седации отсутствуют самостоятельные вдохи. В упражнении аппарат оставлен в спонтанном режиме с включённым резервом.',
      exam:'Самостоятельные дыхательные усилия отсутствуют.',
      investigations:'Условная визуализация: без значимых изменений лёгких.',
      goals:['Наблюдать отсутствие триггеров и переход к резервной вентиляции.','Сопоставить отсутствие сигнала EtCO₂ с динамикой PaCO₂.'],
      lung:{C:46,R:10,RexpFactor:1,effortRate:0,drive:0},gas:{pao2:80,paco2:57,hco3:24},vitals:{hr:72,sbp:108,dbp:66},vent:{mode:'CPAP/PSV',settings:{o2:35,peep:5,dpsupp:8,apneaVent:true,fapnea:12,apneaTinsp:1.2}},
      limitation:'Уровень сознания и фармакология не моделируются; стартовое состояние намеренно учебное.'}),
    make({id:'weaning',title:'Восстановление самостоятельного дыхания',category:'Нарушение дыхательного привода',age:58,sex:'f',height:169,weight:68,base:'awake',
      history:'После острого заболевания пациентка в сознании, с самостоятельным дыханием; в упражнении находится на поддержке давлением.',
      exam:'Сохранённые дыхательные усилия, умеренная слабость.',
      investigations:'Условная визуализация: остаточные изменения без выраженного нарушения растяжимости.',
      goals:['Наблюдать триггирование, поддержку и завершение спонтанного вдоха.','Сопоставить ЧДД, объём и газы крови при изменении поддержки.'],
      lung:{C:42,R:11,RexpFactor:1,effortRate:18,drive:8},gas:{pao2:85,paco2:42,hco3:25,shunt:.07,frc:1.9,hb:11.5},vitals:{hr:92,sbp:124,dbp:74},vent:{mode:'CPAP/PSV',settings:{o2:30,peep:5,dpsupp:10,exp:25,ftrig:3}},
      limitation:'Не оценивает готовность к экстубации и не моделирует силу кашля, сознание или утомление.'}),
    make({id:'tube',title:'Окклюзия дыхательного контура',category:'Неисправность',age:50,sex:'m',height:180,weight:83,base:'normal',
      history:'У ранее стабильного седатированного пациента нарушена проходимость контура. В модели задан перегиб.',
      exam:'Снижение движения грудной клетки в условиях нарушения потока.',
      investigations:'Исходные газы крови заданы в момент развития нарушения; отдельное исследование контура не требуется для просмотра карты.',
      goals:['Сопоставить тревоги, давление и выдыхаемый объём.','Проверить действие у кровати «Устранить окклюзию» и динамику после него.'],
      lung:{C:46,R:10,RexpFactor:1,effortRate:0,drive:0},gas:{pao2:78,paco2:46,hco3:24},vitals:{hr:98,sbp:126,dbp:78},vent:{mode:'PRVC',settings:{o2:40,peep:5,tv:480,f:14,ie:2}},faults:{kink:true}}),
    make({id:'pneumothorax',title:'Пневмоторакс · модель механики',category:'Рестрикция и шунт',age:35,sex:'m',height:185,weight:79,base:'ards',
      history:'На фоне ИВЛ у пациента внезапно ухудшилась механика дыхания. Условно выявлен односторонний пневмоторакс.',
      exam:'Асимметрия дыхательных шумов (описание случая, не измеряемый сигнал).',
      investigations:'Условная визуализация: воздух в плевральной полости.',
      goals:['Оценить изменение растяжимости, давлений и оксигенации.','Учитывать, что не всякое повышение давления связано с окклюзией контура.'],
      lung:{C:20,R:10,RexpFactor:1,effortRate:0,drive:0},gas:{pao2:63,paco2:47,hco3:24,shunt:.25,recruit:0,frc:1.1,hb:13.7},vitals:{hr:118,sbp:106,dbp:66},vent:{mode:'P-A/C',settings:{o2:55,peep:5,dpinsp:16,f:14,ie:2}},
      limitation:'Однокамерное лёгкое: не моделирует плевральное давление, напряжённый пневмоторакс, дренирование или лечебные действия.'})
  ];
  const byId=new Map(cases.map(c=>[c.id,c]));
  const get=id=>byId.get(id)||null;
  const summary=c=>({ibw:CV1.ENGINE.ibwFor(c.sex,c.height),spo2:Math.round(100*F.saturation(c.gas.pao2)),pao2:c.gas.pao2,paco2:c.gas.paco2,ph:F.bloodPH(c.gas.paco2,c.gas.hco3).toFixed(2),hco3:c.gas.hco3,pf:Math.round(c.gas.pao2/(c.vent.settings.o2/100)),fio2:c.vent.settings.o2,...c.vitals});
  function load(d,id){
    const c=get(id);if(!c)return false;
    d.hardReset();d.power='standby';
    return d.startNew({caseId:id});
  }
  CV1.CLINICAL=Object.freeze({cases:Object.freeze(cases),get,summary,load});
})(typeof window==='undefined'?globalThis:window);
