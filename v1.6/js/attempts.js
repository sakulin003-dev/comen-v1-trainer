/* 1.6: локальные учебные результаты, правила оценивания и отчёты. Без медицинских алгоритмов. */
(function(G){
  'use strict';
  const CV1 = G.CV1;
  const VERSION = '1.6-beta', SCHEMA = 1, KEY = 'comen-v1-attempts-1.6';
  const MAX_RECORDS = 100, MAX_EVENTS = 600;
  const WARNING = 'Учебная самопроверка. Медицинская экспертиза не завершена. Не подтверждает клиническую компетентность и не предназначена для клинических решений.';
  const esc = v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const threshold = v => /^[0-9]{2,3}$/.test(String(v)) && +v >= 70 && +v <= 100 ? +v : 70;
  const timeLabel = s => Math.floor(s/60) + ':' + String(s%60).padStart(2,'0');
  const modeName = m => m === 'check' ? 'Самопроверка' : 'Обучение';
  const statusName = s => ({passed:'Выполнено',failed:'Не выполнено',timeout:'Время истекло',aborted:'Прервано'})[s] || 'Не выполнено';
  const stepName = s => ({ok:'Выполнено',skip:'Пропущено',pending:'Не завершено'})[s] || 'Не завершено';
  function grade({hints=0, mistakes=[], steps=[], reason='complete', passScore=70}){
    const missing = steps.filter(x=>x!=='ok').length;
    const score = Math.max(0,100-10*hints-15*mistakes.length-15*missing);
    const critical = mistakes.some(m=>m.critical);
    const passed = reason==='complete' && !critical && missing===0 && score>=passScore;
    return {score,critical,passed,status:reason==='timeout'?'timeout':reason==='aborted'?'aborted':passed?'passed':'failed'};
  }
  function record(a){
    return {
      schema:SCHEMA, version:VERSION, id:a.id, scenarioId:a.def.id, title:a.def.title,
      mode:a.mode, status:a.status, startedAt:a.startedAt, finishedAt:a.finishedAt,
      time:a.time, simSeconds:a.simSeconds, limitSeconds:a.limitSeconds, passScore:a.passScore,
      score:a.score, passed:a.passed, critical:a.critical, hints:a.hints, skipped:a.skipped,
      steps:a.def.steps.map((s,i)=>({text:s.text,status:a.stepDone[i]||'pending',at:a.stepTimes[i]??null})),
      mistakes:a.mistakes.map(m=>({...m})), debrief:a.def.debrief.slice(),
      events:a.events.map(e=>({...e})), eventsTruncated:a.eventsTruncated, warning:WARNING
    };
  }
  class Archive {
    constructor(storage){
      this.storage=storage; this.available=true; this.entries=[];
      try { const raw=JSON.parse(storage.getItem(KEY)||'[]');
        if(!Array.isArray(raw)) throw Error('format');
        this.entries=raw.filter(x=>x&&x.schema===SCHEMA&&x.version===VERSION&&typeof x.id==='string'&&Array.isArray(x.steps)&&Array.isArray(x.events)&&Array.isArray(x.mistakes)&&Array.isArray(x.debrief)).slice(0,MAX_RECORDS);
      } catch(_) { this.available=false; }
    }
    write(){
      try { this.storage.setItem(KEY,JSON.stringify(this.entries)); this.available=true; }
      catch(_) { this.available=false; }
    }
    add(r){this.entries=[r,...this.entries.filter(x=>x.id!==r.id)].slice(0,MAX_RECORDS);this.write();}
    clear(){this.entries=[];this.write();}
    best(id,mode='practice'){
      const items=this.entries.filter(r=>r.scenarioId===id&&r.mode===mode&&!['aborted','timeout'].includes(r.status));
      return items.length?Math.max(...items.map(r=>r.score)):null;
    }
  }
  function selectTicket(ids,previous,random=Math.random){
    const pool=ids.filter(id=>id!==previous);
    const list=pool.length?pool:ids;
    return list[Math.min(list.length-1,Math.floor(random()*list.length))];
  }
  function assignmentURL(href,id,mode,score){
    const u=new URL(href);
    u.search=''; u.hash='scen';
    u.searchParams.set('task',id); u.searchParams.set('mode',mode==='check'?'check':'practice'); u.searchParams.set('pass',threshold(score));
    return u.href;
  }
  function readAssignment(href,ids){
    try {
      const u=new URL(href), id=u.searchParams.get('task');
      if(!ids.includes(id)) return null;
      return {id,mode:u.searchParams.get('mode')==='check'?'check':'practice',passScore:threshold(u.searchParams.get('pass'))};
    } catch(_) { return null; }
  }
  function buildText(r){
    const lines=[
      'COMEN V1 '+VERSION+' — учебный отчёт',WARNING,'',
      'Сценарий: '+r.title,'Режим: '+modeName(r.mode),'Итог: '+statusName(r.status),
      'Баллы: '+r.score+'/100 (порог '+r.passScore+')','Время: '+timeLabel(r.time)+'; время модели: '+r.simSeconds+' с',
      'Начало: '+r.startedAt,'Окончание: '+r.finishedAt,
      'Подсказки: '+r.hints+'; пропуски: '+r.skipped+'; критические ошибки: '+(r.critical?'да':'нет'),
      '', 'ШАГИ',...r.steps.map(s=>'['+stepName(s.status)+'] '+s.text),
      '', 'ЗАМЕЧАНИЯ',...(r.mistakes.length?r.mistakes.map(m=>(m.critical?'[КРИТИЧЕСКАЯ] ':'')+m.text):['Не зарегистрированы']),
      '', 'УЧЕБНЫЙ РАЗБОР',...r.debrief,'','ЖУРНАЛ (время модели)',
      ...r.events.map(e=>timeLabel(Math.max(0,Math.floor(e.t)))+' '+e.text)
    ];
    if(r.eventsTruncated) lines.push('Журнал ограничен: сохранены первые '+MAX_EVENTS+' событий.');
    return lines.join('\n')+'\n';
  }
  function download(r,kind){
    const json=kind==='json';
    const blob=new Blob(json?[JSON.stringify(r,null,2)]:['\uFEFF',buildText(r)],{type:json?'application/json':'text/plain;charset=utf-8'});
    const url=URL.createObjectURL(blob), a=document.createElement('a');
    a.href=url; a.download='COMEN_V1_'+r.scenarioId+'_'+r.id+'.'+(json?'json':'txt');
    document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  function reportHTML(r){
    return '<h1>Учебный отчёт · '+VERSION+'</h1><p class="report-warning">'+esc(WARNING)+'</p><h2>'+esc(r.title)+'</h2>'+
      '<dl class="report-meta"><dt>Режим</dt><dd>'+modeName(r.mode)+'</dd><dt>Итог</dt><dd>'+statusName(r.status)+'</dd><dt>Баллы</dt><dd>'+r.score+' / 100 (порог '+r.passScore+')</dd><dt>Время</dt><dd>'+timeLabel(r.time)+' · модель '+r.simSeconds+' с</dd><dt>Дата</dt><dd>'+esc(new Date(r.finishedAt).toLocaleString('ru-RU'))+'</dd><dt>Подсказки / пропуски</dt><dd>'+r.hints+' / '+r.skipped+'</dd><dt>Критические ошибки</dt><dd>'+(r.critical?'Да':'Нет')+'</dd></dl>'+
      '<h2>Шаги</h2><ol class="report-steps">'+r.steps.map(s=>'<li><b>'+stepName(s.status)+'</b> — '+esc(s.text)+'</li>').join('')+'</ol>'+
      '<h2>Замечания</h2>'+(r.mistakes.length?'<ul>'+r.mistakes.map(m=>'<li>'+(m.critical?'Критическая: ':'')+esc(m.text)+'</li>').join('')+'</ul>':'<p>Не зарегистрированы.</p>')+
      '<h2>Учебный разбор</h2><ul>'+r.debrief.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>'+
      '<h2>Журнал событий (время модели)</h2><ol class="report-log">'+r.events.map(e=>'<li><time>'+timeLabel(Math.max(0,Math.floor(e.t)))+'</time><span>'+esc(e.text)+'</span></li>').join('')+'</ol>'+
      (r.eventsTruncated?'<p>Сохранены только первые '+MAX_EVENTS+' событий.</p>':'');
  }
  function printReport(r){
    const root=document.getElementById('print-report');
    root.innerHTML=reportHTML(r);
    document.body.classList.add('printing-attempt');
    const cleanup=()=>document.body.classList.remove('printing-attempt');
    G.addEventListener('afterprint',cleanup,{once:true});
    try { G.print(); } catch(e) {cleanup();throw e;}
  }
  CV1.Attempts={VERSION,SCHEMA,MAX_RECORDS,MAX_EVENTS,WARNING,esc,threshold,timeLabel,modeName,statusName,stepName,grade,record,Archive,selectTicket,assignmentURL,readAssignment,buildText,download,reportHTML,printReport};
})(typeof window!=='undefined'?window:globalThis);
