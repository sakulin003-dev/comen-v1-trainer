(function(G){
  'use strict';
  const CV1=G.CV1,lib=CV1.CLINICAL;
  const esc=s=>String(s).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
  const e=esc;
  const demographic=c=>[c.sex==='m'?'Мужчина':'Женщина',c.age+' лет',c.height+' см',c.weight+' кг','IBW '+lib.summary(c).ibw+' кг'].join(' · ');
  function initial(c){
    const s=lib.summary(c);
    return [['SpO₂, %',s.spo2],['PaO₂, мм рт. ст.',s.pao2],['PaCO₂, мм рт. ст.',s.paco2],['pH',s.ph],['HCO₃⁻, ммоль/л',s.hco3],['ЧСС, /мин',s.hr],['АД, мм рт. ст.',s.sbp+'/'+s.dbp],['FiO₂, %',s.fio2],['PaO₂/FiO₂',s.pf]];
  }
  function initialHTML(c){return '<dl class="clinical-values">'+initial(c).map(([k,v])=>'<div><dt>'+e(k)+'</dt><dd>'+e(v)+'</dd></div>').join('')+'</dl>';}
  function details(c){
    const entries=[['Осмотр',c.exam],['Исследования',c.investigations]];
    return entries.map(([k,v])=>'<p><strong>'+e(k)+':</strong> '+e(v)+'</p>').join('')+
      '<h4>Исходные механика и газообмен</h4><p>C '+e(c.lung.C)+' мл/смH₂O · R вдоха '+e(c.lung.R)+' смH₂O·с/л · Шунт '+Math.round(c.gas.shunt*100)+'% · Hb '+e(c.gas.hb)+' г/дл</p>'+
      '<h4>Условия упражнения на старте</h4><p>'+e(c.vent.mode)+' · '+Object.entries(c.vent.settings).map(([k,v])=>{let p=CV1.DATA.PARAMS[k];return e(p.label)+' '+e(CV1.DATA.formatParam(p,v))+(p.unit?' '+e(p.unit):'');}).join(' · ')+'</p>'+
      '<h4>Что наблюдать</h4><ul>'+c.goals.map(x=>'<li>'+e(x)+'</li>').join('')+'</ul>'+
      (c.limitation?'<p class="clinical-limit">'+e(c.limitation)+'</p>':'');
  }
  class ClinicalLibrary{
    constructor(root,load){
      this.root=root;this.load=load;
      root.innerHTML='<header class="clinical-header"><div><h1>Клинические пациенты</h1><p>Выберите виртуального пациента для свободной практики с индивидуальными условиями и исходной картой.</p></div><div class="clinical-counter" aria-live="polite"></div></header>'+
        '<p class="clinical-limit">Все случаи вымышлены. Исходные параметры — условия учебного упражнения, не рекомендации по лечению. Экспертная валидация не завершена.</p>'+
        '<div class="clinical-filters"><label>Поиск пациента<input type="search" placeholder="Например, ХОБЛ" aria-label="Поиск пациента"></label><label>Группа<select aria-label="Группа"><option value="">Все группы</option>'+[...new Set(lib.cases.map(c=>c.category))].map(x=>'<option>'+e(x)+'</option>').join('')+'</select></label></div>'+
        '<div class="clinical-grid"></div><p class="clinical-empty" hidden>Пациенты не найдены. Измените условия поиска.</p>';
      this.grid=root.querySelector('.clinical-grid');this.search=root.querySelector('input');this.filter=root.querySelector('select');
      this.count=root.querySelector('.clinical-counter');this.empty=root.querySelector('.clinical-empty');
      this.search.addEventListener('input',()=>this.render());this.filter.addEventListener('change',()=>this.render());
      this.grid.addEventListener('click',ev=>{const btn=ev.target.closest('[data-load-case]');if(btn)this.load(btn.dataset.loadCase);});
      this.render();
    }
    render(){
      const term=this.search.value.trim().toLocaleLowerCase('ru'),cat=this.filter.value;
      const list=lib.cases.filter(c=>(!cat||cat===c.category)&&[c.title,c.category,c.history].join(' ').toLocaleLowerCase('ru').includes(term));
      this.count.textContent=list.length+' из '+lib.cases.length;this.empty.hidden=!!list.length;
      this.grid.innerHTML=list.map(c=>'<article class="clinical-card"><span class="clinical-category">'+e(c.category)+'</span><h2>'+e(c.title)+'</h2><p class="clinical-demographic">'+e(demographic(c))+'</p><p>'+e(c.history)+'</p>'+
        initialHTML(c)+'<details class="clinical-details"><summary>Клиническая карта и задачи</summary>'+details(c)+'</details><button type="button" class="clinical-load" data-load-case="'+e(c.id)+'">Загрузить пациента</button></article>').join('');
    }
  }
  CV1.ClinicalLibrary=ClinicalLibrary;
  CV1.ClinicalHTML={demographic,initialHTML,details};
})(window);
