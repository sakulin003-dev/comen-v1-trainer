const {test}=require('node:test');
const assert=require('node:assert/strict');
require('../js/data');require('../js/engine');require('../js/attempts');require('../js/scenarios');
const {Device,Attempts:A,ScenarioRunner}=globalThis.CV1;
function memory(){const m=new Map();return {getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,v)};}
function fixture(){
  let now=1700000000000;const storage=memory(),d=new Device(42),r=new ScenarioRunner(d,{storage,now:()=>now});
  const sim=sec=>{for(let i=0;i<Math.round(sec/.02);i++){d.step(.02);now+=20;if(i%10===0)r.tick();}r.tick();};
  const action=fn=>{fn();sim(.3);};
  return {d,r,storage,sim,action,wall:ms=>{now+=ms;r.tick();}};
}
function passed(r){assert.equal(r.active.done,true);assert.equal(r.active.passed,true);assert.equal(r.active.score,100);assert.equal(r.active.record.steps.every(s=>s.status==='ok'),true);}
test('rubric: penalties and no pass after a critical error, skip, timeout or abort',()=>{
  let base={hints:1,mistakes:[{critical:false}],steps:['ok','ok'],passScore:70};
  assert.equal(A.grade(base).score,75);assert.equal(A.grade(base).passed,true);
  assert.equal(A.grade({...base,passScore:80}).passed,false);
  assert.equal(A.grade({...base,mistakes:[{critical:true}]}).passed,false);
  assert.equal(A.grade({...base,steps:['ok','skip']}).passed,false);
  for(const reason of ['aborted','timeout'])assert.equal(A.grade({...base,reason}).passed,false);
});
test('assignment URL is sanitized, strict and preserves a nonstandard valid threshold',()=>{
  const url=A.assignmentURL('https://example.test/course/v1.6/?tracking=abc#sim','prep','check',73);
  assert.deepEqual(A.readAssignment(url,['prep']),{id:'prep',mode:'check',passScore:73});
  assert.equal(url.includes('tracking'),false);
  assert.equal(A.readAssignment(url,['other']),null);
  assert.equal(A.readAssignment(url.replace('73','101'),['prep']).passScore,70);
  assert.equal(A.selectTicket(['a','b'],'a',()=>0),'b');
});
test('archive persists full records, isolates legacy key, clears and handles unavailable storage',()=>{
  const {r,storage}=fixture();storage.setItem('comen-v1-scenario-results-beta','{"prep":{"best":100}}');
  r.start('prep');r.abort();const loaded=new A.Archive(storage);
  assert.equal(loaded.entries.length,1);assert.equal(loaded.entries[0].status,'aborted');
  assert.equal(loaded.entries[0].steps.length,6);assert.equal(loaded.best('prep'),null);
  loaded.clear();assert.deepEqual(new A.Archive(storage).entries,[]);
  assert.equal(storage.getItem('comen-v1-scenario-results-beta'),'{"prep":{"best":100}}');
  const broken=new A.Archive({getItem(){throw Error()},setItem(){throw Error()}});
  broken.add({id:'id'});assert.equal(broken.entries.length,1);assert.equal(broken.available,false);
});
test('self-check forbids hints and skips; wall time expires even without model steps',()=>{
  const {r,wall}=fixture();r.start('prep',{mode:'check',passScore:80});
  r.hint();r.skip();assert.equal(r.active.i,0);assert.equal(r.active.hints,0);
  wall(299999);assert.equal(r.active.done,false);wall(1);assert.equal(r.active.status,'timeout');
  assert.equal(r.active.passed,false);assert.equal(r.active.record.steps[0].status,'pending');
});
test('manual practice hints charged once, skip and restart recorded',()=>{
  const {r}=fixture();r.start('prep');r.hint();r.hint();assert.equal(r.active.hints,1);
  r.skip();r.start('alarms05');assert.equal(r.archive.entries[0].status,'aborted');
  assert.equal(r.archive.entries[0].skipped,1);assert.equal(r.archive.entries[0].hints,1);
});
test('event log uses attempt-relative timestamps and reports identical result fields',()=>{
  const {r,d,action}=fixture();r.start('alarms05');action(()=>d.addLog('ui','Открыто окно пределов тревог'));action(()=>d.setLimit('pawHigh',40));action(()=>{});passed(r);
  const rec=r.active.record;assert.ok(rec.events.every(e=>e.t>=0));assert.equal(rec.events[0].t,0);
  assert.equal(JSON.parse(JSON.stringify(rec)).score,100);
  assert.match(A.buildText(rec),/Баллы: 100\/100/);assert.match(A.reportHTML(rec),/100 \/ 100/);
  assert.equal(r.archive.best('alarms05'),100);
});
test('scenario prep completes from power-on through system check',()=>{
  const {d,r,sim,action}=fixture();r.start('prep');
  action(()=>d.powerPress());sim(4);action(()=>d.startCheck('system'));action(()=>d.checkContinue());sim(40);
  assert.ok(d.lastSysCheck.passed);action(()=>d.checkClose());action(()=>d.startQuick(70));
  action(()=>d.addLog('ui','Открыто окно пределов тревог'));action(()=>d.setParam('o2',60));passed(r);
});
test('new patient completes with manual limits and inspiratory hold',()=>{
  const {d,r,sim,action}=fixture();r.start('newpatient');action(()=>d.startNew({sex:'f',height:165,mode:'P-A/C'}));
  action(()=>d.setParam('dpinsp',12));action(()=>d.setParam('peep',5));action(()=>d.setParam('f',14));
  action(()=>d.setParam('o2',40));action(()=>d.setLimit('pawHigh',30));sim(20);
  action(()=>d.inspHoldDown());sim(4);action(()=>d.inspHoldUp());sim(2);passed(r);
});
for(const [id,fault,alarm] of [['disconnect05','disc','TUBE_DISC'],['pressure05','kink','TUBE_BLOCK'],['oxygen05','o2Lost','O2_SUPPLY']]){
  test(id+' requires active fault alarm and review, then restores simulated ventilation',()=>{
    const {d,r,sim,action}=fixture();r.start(id);sim(5.2);
    assert.ok(d.faults[fault]);
    // Wait until the specific alert exists; unrelated or premature views cannot pass.
    for(let i=0;i<30&&!d.alarms[alarm];i++)sim(1);
    assert.ok(d.alarms[alarm]);sim(.2);
    action(()=>d.addLog('ui','Открыт список тревог'));sim(50);
    assert.equal(d.faults[fault],false);passed(r);
  });
}
test('premature opening alarm list does not count for disconnect scenario',()=>{
  const {d,r,sim,action}=fixture();r.start('disconnect05');sim(5.2);assert.equal(d.alarms.TUBE_DISC,undefined);
  action(()=>d.addLog('ui','Открыт список тревог'));sim(3);
  assert.ok(d.alarms.TUBE_DISC);assert.equal(r.active.i,1);
});
