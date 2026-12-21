const assert=require('node:assert/strict');
const {test}=require('node:test');
require('../js/data');require('../js/engine');require('../js/gas-exchange');require('../js/patient');
const {Device,PatientEngine,PHYSIOLOGY:F}=CV1;
const advance=(d,s)=>{for(let i=0;i<Math.round(s/.02);i++)d.step(.02)};
function fixture(profile='normal',mode='P-A/C'){
  const d=new Device(42),p=new PatientEngine(d);d.power='standby';d.setLungPreset(profile);
  assert.equal(d.startNew({sex:'m',ibw:70,mode}),true);
  if(mode==='P-A/C'){d.setParam('dpinsp',15);d.setParam('f',14)}
  d.setParam('o2',40);return {d,p,run:s=>advance(d,s)};
}
test('physiology arithmetic: equal MV does not imply equal alveolar ventilation',()=>{
  assert.equal(F.alveolarVentilation(500,150,12),4.2);
  assert.equal(F.alveolarVentilation(250,150,24),2.4);
  assert.equal(F.alveolarVentilation(100,150,24),0);
  assert.ok(F.co2Equilibrium(200,2.4)>F.co2Equilibrium(200,4.2));
  assert.equal(F.co2Equilibrium(200,0),Infinity);
  assert.ok(F.alveolarOxygen(.4,40)>F.alveolarOxygen(.21,40));
  assert.ok(F.alveolarOxygen(.21,60)<F.alveolarOxygen(.21,40));
  assert.equal(F.saturation(26.8),.5);
  assert.ok(Math.abs(F.tension(F.saturation(75))-75)<1e-10);
});
test('patient shares simulated device clock without frame-rate dependent duplicate stepping',()=>{
  const {d,p,run}=fixture();run(20);
  assert.ok(Math.abs(p.elapsed-20)<.001);assert.ok(p.history.length>=19);
  assert.ok(p.va>0&&p.va<p.mv);assert.equal(p.snapshot().profile,'Норма (седатирован)');
});
test('ARDS profile has lower oxygenation under identical settings; obstruction increases expiratory tau',()=>{
  const n=fixture(),a=fixture('ards'),c=fixture('copd'),b=fixture('asthma');
  for(const x of [n,a,c,b])x.run(90);
  assert.ok(a.p.vitals.spo2<n.p.vitals.spo2-5);
  assert.ok(a.p.vitals.paco2>n.p.vitals.paco2);
  assert.ok(c.p.snapshot().tauEx>c.p.snapshot().tauIn);
  assert.ok(b.p.snapshot().rexp>b.p.snapshot().rinsp);
  assert.match(a.p.snapshot().profile,/ОРДС/);
});
test('loss of oxygen lowers oxygenation at equal ventilation; restoring supply improves it',()=>{
  const {d,p,run}=fixture('ards');run(100);const high=p.vitals.spo2;
  d.setFault('o2Lost',true);run(60);const low=p.vitals.spo2;assert.ok(low<high);
  d.bedside('o2');run(60);assert.ok(p.vitals.spo2>low);
});
test('disconnect removes sensor signal, CO2 accumulates, history gaps preserved, reconnect restores signal',()=>{
  const {d,p,run}=fixture();run(90);const co2=p.vitals.paco2,spo=p.vitals.spo2;
  assert.ok(Number.isFinite(p.vitals.etco2));d.setFault('disc',true);run(.02);
  assert.equal(p.snapshot().etco2,null);run(35);assert.ok(p.vitals.paco2>co2);
  assert.ok(p.vitals.spo2<spo);assert.equal(p.snapshot().rr,0);
  assert.equal(p.history.at(-1).etco2,null);d.bedside('reconnect');run(.02);
  assert.equal(p.snapshot().etco2,null);run(30);assert.ok(Number.isFinite(p.vitals.etco2));
});
test('occlusion lowers alveolar ventilation; only matching bedside action restores it',()=>{
  const {d,p,run}=fixture();run(90);const before=p.va;d.setFault('kink',true);run(35);
  const low=p.va;assert.ok(low<before*.7);assert.equal(d.bedside('o2').changed,false);
  d.bedside('unkink');run(35);assert.ok(p.va>low);
});
test('cessation of ventilation after start does not reset blood gases to normal',()=>{
  const {d,p,run}=fixture();run(90);const before=p.vitals.paco2;d.enterStandby();run(20);
  assert.equal(p.snapshot().etco2,null);assert.ok(p.vitals.paco2>before);assert.equal(p.va,0);
});
test('pause uses actual total end-expiratory pressure, returns static compliance near model C',()=>{
  const {d,run}=fixture('copd');d.setParam('f',24);d.setParam('ie',1);run(50);
  assert.equal(d.inspHoldDown().ok,true);run(3);
  assert.ok(d.mon.cstat!==null);assert.ok(Math.abs(d.mon.cstat-d.lung.C)<2,JSON.stringify(d.mon));
  assert.ok(d.mon.driving>0);d.inspHoldUp();
});
test('passive maneuver rejects unreliable static readings in spontaneous preset',()=>{
  const {d,run}=fixture('awake');run(30);d.inspHoldDown();run(4);
  assert.equal(d.mon.cstat,null);assert.equal(d.mon.pplat,null);d.inspHoldUp();
});
test('all eight modes yield finite bounded model variables even when respiratory support differs',()=>{
  for(const mode of Object.keys(CV1.DATA.MODES)){
    const {p,run}=fixture('normal',mode);run(60);const v=p.snapshot();
    for(const k of ['spo2','pao2','paco2','rr','va','mv','hr','sbp','dbp'])assert.ok(Number.isFinite(v[k]),mode+' '+k);
    assert.ok(v.spo2>=0&&v.spo2<=100,mode);
    assert.ok(v.va<=v.mv+.1,mode);
  }
});
test('severe hypoventilation is not treated as effective simply because display settings remain unchanged',()=>{
  const {d,p,run}=fixture();run(90);const old=p.vitals.paco2;
  d.setParam('dpinsp',3);run(90);
  assert.ok(p.vitals.paco2>old);assert.ok(p.va<p.mv);
});
test('new patient resets model and capnographic signal; normal bedside reserve has no ventilation effect',()=>{
  const {d,p,run}=fixture();run(60);d.setFault('disc',true);run(30);
  const va=p.va;d.bedside('bvm');run(5);assert.ok(p.va<=va+.1);assert.equal(p.snapshot().etco2,null);
  d.hardReset();assert.equal(p.history.length,0);assert.equal(p.snapshot().etco2,null);assert.equal(p.snapshot().paco2,40);
});
