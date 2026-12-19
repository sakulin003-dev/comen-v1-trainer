(function(){
  'use strict';
  const el=document.getElementById('offline-state');
  if(!('serviceWorker' in navigator)||!window.isSecureContext||location.protocol==='file:'){
    el.textContent='Офлайн-кэш недоступен в этом режиме. Локальные файлы можно открыть напрямую.';return;
  }
  let ready=false;
  const render=()=>{el.textContent=ready?(navigator.onLine?'Офлайн-доступ готов · можно добавить на главный экран':'Офлайн-режим · данные остаются на устройстве'):'Офлайн-доступ: подготовка…';};
  window.addEventListener('online',render);window.addEventListener('offline',render);
  navigator.serviceWorker.register('./sw.js',{scope:'./'}).then(reg=>{
    const check=()=>{
      if(reg.active&&reg.active.state==='activated'){ready=true;render();}
    };
    check();
    const watch=worker=>{if(worker)worker.addEventListener('statechange',()=>{check();if(worker.state==='redundant'&&!ready)el.textContent='Офлайн-кэш не подготовлен. Обновите страницу при наличии сети.';});};
    watch(reg.installing);watch(reg.waiting);watch(reg.active);
    reg.addEventListener('updatefound',()=>watch(reg.installing));
  }).catch(()=>{el.textContent='Офлайн-кэш не подготовлен. Обновите страницу при наличии сети.';});
})();
