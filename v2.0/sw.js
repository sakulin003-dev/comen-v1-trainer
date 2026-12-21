/* Изолированный кэш только этой папки. Никаких внешних запросов. */
const PREFIX='cv1-training-'+self.registration.scope+'-';
const CACHE=PREFIX+'2.0.0';
const FILES=['index.html','css/style.css','js/data.js','js/engine.js','js/audio.js','js/gas-exchange.js','js/patient.js','js/clinical-cases.js','js/clinical-ui.js','js/patient-monitor.js','js/screen.js','js/panels.js','js/attempts.js','js/scenarios.js','js/training-ui.js','js/quiz.js','js/reference.js','js/app.js','js/offline.js','manifest.webmanifest','icons/icon-192.png','icons/icon-512.png'];
const URLS=FILES.map(f=>new URL(f,self.registration.scope).href);
const OPTIONAL=['docs/expert-checklist.md','docs/technical-audit-1.5.md','docs/virtual-patient-engine-1.8.md','docs/virtual-patient-engine-1.9.md','docs/clinical-patients-2.0.md'].map(f=>new URL(f,self.registration.scope).href);
const INDEX=new URL('index.html',self.registration.scope).href;
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(async c=>{await c.addAll(URLS);await Promise.all(OPTIONAL.map(url=>c.add(url).catch(()=>{})));}).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith(PREFIX)&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const url=new URL(e.request.url),scope=new URL(self.registration.scope);
  if(url.origin!==scope.origin||!url.pathname.startsWith(scope.pathname))return;
  const clean=url.origin+url.pathname;
  if(e.request.mode==='navigate'&&(clean===INDEX||clean===scope.href)){
    e.respondWith(fetch(e.request).catch(()=>caches.open(CACHE).then(c=>c.match(INDEX))));return;
  }
  if(!URLS.includes(clean)&&!OPTIONAL.includes(clean))return;
  e.respondWith(caches.open(CACHE).then(async c=>{
    const hit=await c.match(clean);
    return hit||fetch(e.request);
  }));
});
