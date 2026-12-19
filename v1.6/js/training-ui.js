/* Обучение и результаты 1.6. Интерфейс не является аттестационной системой. */
(function(G){
  'use strict';
  const CV1=G.CV1,A=CV1.Attempts,$=s=>document.querySelector(s),esc=A.esc;
  const btn=(action,label,extra='')=>'<button type="button" class="btn-s" data-sc="'+action+'" '+extra+'>'+label+'</button>';
  const exportButtons=()=>'<div class="btn-row">'+btn('export-json','JSON')+btn('export-txt','TXT')+btn('print','Печать / PDF')+'</div>';
  class ScenarioUI {
    constructor(runner,opts={}){
      this.r=runner;this.opts=opts;this.card=$('#card-scenario');this.root=$('#scen-root');this.history=$('#history-root');
      this.filter='all';this.selected=null;this.mode=runner.assignment?.mode||'practice';this.passScore=runner.assignment?.passScore||70;
      runner.on(()=>this.render());
      for(const root of [this.card,this.root,this.history])root.addEventListener('click',e=>this.click(e));
      this.root.addEventListener('change',e=>{
        if(e.target.id==='training-mode')this.mode=e.target.value==='check'?'check':'practice';
        if(e.target.id==='training-pass')this.passScore=A.threshold(e.target.value);
        this.renderList();
      });
      this.history.addEventListener('change',e=>{
        if(e.target.id==='attempt-filter'){this.filter=e.target.value;this.selected=null;this.renderHistory();}
      });
      this.render();
    }
    start(id,mode=this.mode,passScore=this.passScore){
      if(this.r.active&&!this.r.active.done&&!G.confirm('Прервать текущую попытку и начать новую?'))return;
      if(this.r.start(id,{mode,passScore}))this.opts.goSim?.();
    }
    click(e){
      const b=e.target.closest('[data-sc]');if(!b)return;
      const r=this.r,v=b.dataset.sc;
      if(v==='start')this.start(b.dataset.id);
      else if(v==='random'){
        if(r.active&&!r.active.done&&!G.confirm('Прервать текущую попытку?'))return;
        r.startRandom(this.passScore);this.opts.goSim?.();
      }else if(v==='assignment'&&r.assignment)this.start(r.assignment.id,r.assignment.mode,r.assignment.passScore);
      else if(v==='hint')r.hint();
      else if(v==='skip')r.skip();
      else if(v==='abort'){
        if(G.confirm('Завершить попытку досрочно? Она будет сохранена как прерванная.'))r.abort();
      }else if(v==='again'&&r.active)this.start(r.active.def.id,r.active.mode,r.active.passScore);
      else if(v==='list'){if(r.active&&!r.active.done&&!G.confirm('Прервать попытку?'))return;r.abort();this.opts.goScen?.();}
      else if(v==='history'){this.selected=r.active?.record?.id||null;this.filter='all';this.renderHistory();this.opts.goHistory?.();}
      else if(v==='select'){this.selected=b.dataset.id;this.renderHistory();$('#attempt-detail')?.scrollIntoView({block:'start'});}
      else if(v==='clear'){
        if(G.confirm('Удалить все результаты версии 1.6 из этого браузера?')){r.archive.clear();this.selected=null;this.render();}
      }else if(v==='share'){
        const url=A.assignmentURL(location.href,b.dataset.id,this.mode,this.passScore);
        const box=$('#assignment-share');box.hidden=false;
        const field=$('#assignment-url');field.value=url;field.focus();field.select();
      }else{
        const rec=this.history.contains(b)?r.archive.entries.find(x=>x.id===this.selected):r.active?.record;
        if(!rec)return;
        if(v==='export-json')A.download(rec,'json');
        else if(v==='export-txt')A.download(rec,'txt');
        else if(v==='print')A.printReport(rec);
      }
    }
    render(){this.renderCard();this.renderList();this.renderHistory();}
    frame(){
      const a=this.r.active,el=$('#attempt-clock');
      if(el&&a&&!a.done){
        const left=this.r.remaining();
        el.textContent=left==null?'Время '+A.timeLabel(this.r.elapsed()):'Осталось '+A.timeLabel(left);
        el.classList.toggle('clock-warn',left!=null&&left<=60);
      }
    }
    level(l){return '<span class="lvl lvl-'+(l==='Базовый'?1:l==='Средний'?2:3)+'">'+esc(l)+'</span>';}
    renderCard(){
      const a=this.r.active;
      if(!a){this.card.innerHTML='<h3 class="card-h">Учебное задание</h3><p class="card-p">Свободная практика. Выберите сценарий для обучения или самопроверки.</p>'+btn('list','Выбрать сценарий');return;}
      const d=a.def;
      let html='<div class="card-hrow"><h3 class="card-h">'+esc(d.title)+'</h3>'+this.level(d.level)+'</div><p class="attempt-mode">'+A.modeName(a.mode)+' · порог '+a.passScore+'/100</p>';
      if(a.done){
        const r=a.record;
        html+='<div class="result"><div class="result-score">'+r.score+'<small>из 100</small></div><div class="result-t '+(r.passed?'attempt-pass':'attempt-fail')+'">'+A.statusName(r.status)+'<br><small>'+A.timeLabel(r.time)+'</small></div></div>'+
          '<p class="card-p">'+esc(A.WARNING)+'</p><p class="card-p">'+(this.r.archive.available?'Результат сохранён в журнале.':'Сохранение недоступно: скачайте отчёт до перезагрузки.')+'</p>'+
          '<ul class="res-list"><li>Подсказки: '+r.hints+'</li><li>Пропуски: '+r.skipped+'</li><li>Критические ошибки: '+(r.critical?'есть':'нет')+'</li>'+r.mistakes.map(m=>'<li class="bad">'+esc(m.text)+'</li>').join('')+'</ul>'+
          '<h4 class="card-h2">Шаги</h4><ul class="res-list">'+r.steps.map(s=>'<li>'+ (s.status==='ok'?'✓ ':'✗ ')+esc(s.text)+' <small>('+A.stepName(s.status)+')</small></li>').join('')+'</ul><h4 class="card-h2">Разбор</h4><ul class="debrief">'+r.debrief.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>'+
          exportButtons()+'<div class="btn-row">'+btn('history','Журнал')+btn('again','Повторить')+btn('list','К списку')+'</div>';
      }else{
        html+='<div class="attempt-clock-row"><span>Шаг '+(a.i+1)+' из '+d.steps.length+'</span><strong id="attempt-clock" aria-live="off"></strong></div><progress class="attempt-progress" max="'+d.steps.length+'" value="'+a.i+'"></progress><p class="card-p">'+esc(d.briefing)+'</p><ol class="steps">';
        d.steps.forEach((s,i)=>{
          const st=i<a.i?(a.stepDone[i]==='skip'?'skip':'done'):i===a.i?'cur':'todo';
          html+='<li class="st st-'+st+'"><span class="st-n">'+(st==='done'?'✓':i+1)+'</span><span class="st-b"><span class="st-t">'+esc(s.text)+'</span>'+(st==='cur'&&a.hintShown&&s.hint?'<span class="st-h">Подсказка: '+esc(s.hint)+'</span>':'')+'</span></li>';
        });
        html+='</ol>';
        if(a.mode==='practice'){
          if(a.mistakes.length)html+='<ul class="res-list">'+a.mistakes.map(m=>'<li class="bad">'+esc(m.text)+'</li>').join('')+'</ul>';
          html+='<div class="btn-row">'+btn('hint','Подсказка (−10)',d.steps[a.i].hint?'':'disabled')+btn('skip','Пропустить (−15)')+btn('abort','Прервать')+'</div>';
        }else html+='<p class="card-p">Подсказки и пропуск недоступны. Замечания будут видны в отчёте. Таймер не останавливается при переключении вкладок браузера.</p>'+btn('abort','Прервать');
      }
      this.card.innerHTML=html;this.frame();
    }
    renderList(){
      const r=this.r;
      const options=[70,75,80,85,90,95,100];if(!options.includes(this.passScore))options.push(this.passScore);options.sort((a,b)=>a-b);
      let html='<h2 class="page-h">Учебные сценарии</h2><p class="page-p">Шесть заданий. Обучение с подсказками или самостоятельное прохождение по времени. Результаты условные и не заменяют медицинскую аттестацию.</p>';
      if(r.assignment){
        const a=r.assignment,d=r.list.find(s=>s.id===a.id);
        if(d)html+='<section class="training-assignment"><div><h3>Задание по ссылке</h3><b>'+esc(d.title)+'</b><p>'+A.modeName(a.mode)+' · порог '+a.passScore+'/100</p></div><button class="btn-p" type="button" data-sc="assignment">Начать задание</button></section>';
      }
      html+='<section class="training-controls"><label>Режим<select id="training-mode"><option value="practice" '+(this.mode==='practice'?'selected':'')+'>Обучение</option><option value="check" '+(this.mode==='check'?'selected':'')+'>Самопроверка</option></select></label><label>Проходной балл<select id="training-pass">'+options.map(x=>'<option '+(x===this.passScore?'selected':'')+'>'+x+'</option>').join('')+'</select></label><button class="btn-p" type="button" data-sc="random">Случайный билет</button><p>Билет — случайный сценарий в режиме самопроверки. Без подсказок, с лимитом времени. Баллы: −10 за подсказку, −15 за ошибку или незавершённый шаг. Критическая ошибка или пропуск исключают успешное завершение.</p></section>'+
        '<div id="assignment-share" class="training-share" hidden><label for="assignment-url">Ссылка на задание (доступна другим после размещения в интернете)</label><input id="assignment-url" readonly></div><div class="scen-grid">';
      r.list.forEach(s=>{
        const best=r.archive.best(s.id,this.mode);
        html+='<article class="sc-card"><div class="sc-top">'+this.level(s.level)+'<span class="sc-min">'+s.minutes+' мин</span></div><h3>'+esc(s.title)+'</h3><p>'+esc(s.briefing)+'</p><span class="sc-best">'+(best!=null?'Лучший результат: '+best+'/100':'Нет результатов в этом режиме')+'</span><div class="sc-foot"><button class="btn-p" type="button" data-sc="start" data-id="'+s.id+'">Начать</button>'+btn('share','Ссылка','data-id="'+s.id+'"')+'</div></article>';
      });
      html+='</div>';
      if(this.listHTML!==html){this.root.innerHTML=html;this.listHTML=html;}
    }
    renderHistory(){
      const items=this.r.archive.entries;
      const selected=items.find(r=>r.id===this.selected);
      const subset=items.filter(r=>this.filter==='all'||r.mode===this.filter);
      const finished=subset.filter(r=>!['timeout','aborted'].includes(r.status));
      const mean=finished.length?Math.round(finished.reduce((n,r)=>n+r.score,0)/finished.length):null;
      let html='<div class="history-heading"><div><h2 class="page-h">Журнал попыток</h2><p class="page-p">Сохраняются на этом устройстве, до '+A.MAX_RECORDS+' последних попыток. Нет передачи на сервер.</p></div>'+btn('clear','Очистить',items.length?'':'disabled')+'</div>'+
        (!this.r.archive.available?'<p class="training-warning">Хранилище браузера недоступно. Записи текущей сессии можно скачать, но они могут не сохраниться после перезагрузки.</p>':'')+
        '<label class="history-filter">Режим <select id="attempt-filter"><option value="all" '+(this.filter==='all'?'selected':'')+'>Все</option><option value="practice" '+(this.filter==='practice'?'selected':'')+'>Обучение</option><option value="check" '+(this.filter==='check'?'selected':'')+'>Самопроверка</option></select></label>'+
        '<div class="history-summary"><div><span>Попытки</span><strong>'+subset.length+'</strong></div><div><span>Успешные</span><strong>'+subset.filter(r=>r.passed).length+'</strong></div><div><span>Средний балл завершённых</span><strong>'+(mean==null?'—':mean)+'</strong></div></div>';
      if(!subset.length)html+='<div class="history-empty">Пока нет попыток в выбранном режиме.<br>'+btn('list','К сценариям')+'</div>';
      else html+='<div class="attempt-table"><table><thead><tr><th>Сценарий / дата</th><th>Режим</th><th>Результат</th><th>Баллы</th><th></th></tr></thead><tbody>'+subset.map(r=>'<tr><td><b>'+esc(r.title)+'</b><small>'+esc(new Date(r.finishedAt).toLocaleString('ru-RU'))+'</small></td><td>'+A.modeName(r.mode)+'</td><td class="'+(r.passed?'attempt-pass':'attempt-fail')+'">'+A.statusName(r.status)+'</td><td>'+r.score+'</td><td>'+btn('select','Отчёт','data-id="'+esc(r.id)+'"')+'</td></tr>').join('')+'</tbody></table></div>';
      if(selected)html+='<section id="attempt-detail" class="attempt-detail">'+exportButtons()+A.reportHTML(selected)+'</section>';
      if(this.historyHTML!==html){this.history.innerHTML=html;this.historyHTML=html;}
    }
  }
  CV1.ScenarioUI=ScenarioUI;
})(window);
