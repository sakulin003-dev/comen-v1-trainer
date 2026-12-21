const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const vm=require('node:vm');
test('scoped worker precaches all required app files; offline navigation keeps query links',async()=>{
  const scope='https://example.test/comen/v2.0/',events={},saved=new Map(),deleted=[];
  const cache={addAll:async urls=>{for(const u of urls){const p=new URL(u).pathname.slice(new URL(scope).pathname.length);assert.equal(fs.existsSync(path.join(__dirname,'..',p)),true,p);saved.set(u,p);}},add:async u=>{saved.set(u,u);},match:async u=>saved.get(u)};
  const ctx={URL,Promise,self:{registration:{scope},addEventListener:(k,fn)=>events[k]=fn,skipWaiting:()=>{},clients:{claim:()=>{}}},caches:{open:async()=>cache,keys:async()=>['foreign-cache','cv1-training-'+scope+'-old'],delete:async k=>deleted.push(k)},fetch:async()=>{throw Error('offline');}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../sw.js'),'utf8'),ctx);
  let work;events.install({waitUntil:p=>work=p});await work;
  assert.ok(saved.size>=19);events.activate({waitUntil:p=>work=p});await work;
  assert.deepEqual(deleted,['cv1-training-'+scope+'-old']);
  const request=url=>{let response;events.fetch({request:{url,method:'GET',mode:'navigate'},respondWith:p=>response=p});return response;};
  assert.equal(await request(scope+'index.html?task=prep'),'index.html');
  assert.equal(await request('https://example.test/comen/beta/index.html'),undefined);
});
