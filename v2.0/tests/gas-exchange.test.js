const assert=require('node:assert/strict');
const {test}=require('node:test');
require('../js/data');require('../js/engine');require('../js/gas-exchange');require('../js/patient');
const {Device,PatientEngine,GAS:F}=CV1;
const advance=(d,s)=>{for(let i=0;i<Math.round(s/.02);i++)d.step(.02)};
function fixture(profile='normal',fio2=40){
  const d=new Device(42),p=new PatientEngine(d);d.power='standby';d.setLungPreset(profile);
  assert.equal(d.startNew({sex:'m',ibw:70,mode:'P-A/C'}),true);
  d.setParam('dpinsp',15);d.setParam('f',14);d.setParam('o2',fio2);
  return {d,p,run:s=>advance(d,s)};
}
const near=(a,b,tol=1e-4)=>assert.ok(Math.abs(a-b)<tol,`${a} vs ${b}`);
test('oxygen content includes dissolved oxygen, is monotonic, and inverts across hypoxic and high-O2 states',()=>{
  near(F.oxygenContent(100,14),1.34*14*F.saturation(100)+.3);
  assert.ok(F.oxygenContent(100,8)<F.oxygenContent(100,14));
  for(const p of [0,20,50,100,300,600])near(F.contentToPO2(F.oxygenContent(p,14),14),p,1e-3);
});
test('shunt mass balance honors venous admixture and Fick extraction in the modeled range',()=>{
  const s=.3,hb=14,q=5,vo2=250,m=F.shuntMix(250,hb,s,vo2,q);
  near(m.ca,(1-s)*m.cc+s*m.cv);
  near((m.ca-m.cv)*q*10,vo2);
  assert.ok(m.pao2<250);
  assert.ok(F.shuntMix(250,hb,.4,vo2,q).pao2<m.pao2);
  assert.ok(F.shuntMix(250,hb,s,vo2,3).pao2<m.pao2);
  near(F.shuntMix(250,hb,0,vo2,q).pao2,250,1e-3);
  const low=F.shuntMix(3,hb,.3,vo2,q);assert.ok(low.cv>=0&&low.ca>=0);
});
test('CO2 store converges to alveolar ventilation equilibrium and rises during apnea',()=>{
  const production=200,va=4;
  const eq=F.co2Equilibrium(production,va);
  near(F.co2Step(eq,va,production,24,1),eq);
  near(F.co2Elimination(va,eq),production);
  assert.ok(F.co2Step(eq,0,production,24,60)>eq);
  assert.ok(F.co2Step(eq,8,production,24,60)<eq);
  near(F.co2Step(40,0,production,24,60),40+production/24);
});
test('O2 store converges to balance and preoxygenated reserve is consumed without input',()=>{
  const va=5,vo2=250,fio2=.4,frc=2.2,eq=713*fio2-.863*vo2/va;
  near(F.oxygenStep(eq,va,fio2,vo2,frc,30),eq);
  const a=F.oxygenStep(450,0,.21,vo2,frc,30),b=F.oxygenStep(100,0,.21,vo2,frc,30);
  assert.ok(a<450&&a>b&&b<100);
  assert.ok(F.oxygenStep(100,0,.21,vo2,.8,30)<b);
});
test('acid base estimate is consistent with fixed bicarbonate and reacts to CO2',()=>{
  near(F.bloodPH(40,24),6.1+Math.log10(20));
  assert.ok(F.bloodPH(60,24)<F.bloodPH(40,24));
  assert.ok(F.bloodPH(25,24)>F.bloodPH(40,24));
});
test('capnogram waveform starts with dead-space baseline then rises to plateau',()=>{
  assert.equal(F.capnoShape(0,120,40,.3),0);
  assert.equal(F.capnoShape(80,120,40,.3),0);
  assert.ok(F.capnoShape(125,120,40,.3)>0&&F.capnoShape(125,120,40,.3)<40);
  near(F.capnoShape(200,120,40,.3),40);
  assert.ok(F.capnoShape(125,120,40,1.4)<F.capnoShape(125,120,40,.3));
});
test('capnogram samples actual cycles, breaks on disconnect and restores after real exhalation',()=>{
  const {d,p,run}=fixture();run(90);
  assert.ok(p.capnogram.some(x=>x.co2===0));assert.ok(p.capnogram.some(x=>x.co2>10));
  assert.ok(Number.isFinite(p.snapshot().etco2));assert.ok(p.capnogram.length<=201);
  d.setFault('disc',true);run(.2);assert.equal(p.snapshot().etco2,null);assert.equal(p.capnogram.at(-1).co2,null);
  run(22);assert.ok(p.capnogram.every(x=>x.co2===null));
  d.bedside('reconnect');run(.02);assert.equal(p.snapshot().etco2,null);
  run(25);assert.ok(p.capnogram.some(x=>x.co2>10));assert.ok(Number.isFinite(p.snapshot().etco2));
});
test('anemia model demonstrates content and delivery are distinct from saturation',()=>{
  const {p,run}=fixture();run(120);const before=p.snapshot();
  assert.equal(p.setGasParameter('hb',8),true);const unchanged=p.snapshot();
  assert.equal(unchanged.pao2,before.pao2);assert.ok(unchanged.do2<before.do2*.75);
  run(60);const after=p.snapshot();assert.ok(after.do2<before.do2*.75);
  assert.ok(after.spo2>=before.spo2-4);
  p.resetGasParameters();assert.equal(p.snapshot().hb,14);
});
test('gas controls validate inputs and restore profile on reset/profile selection',()=>{
  const {d,p,run}=fixture();run(10);
  for(const [k,v] of [['hb',0],['shunt',101],['perfusion',NaN],['metabolism',-1],['unknown',1]])assert.equal(p.setGasParameter(k,v),false);
  assert.equal(p.setGasParameter('shunt',50),true);
  assert.equal(p.setGasParameter('perfusion',.5),true);
  assert.equal(p.gasSettings().shunt,50);
  run(90);assert.ok(p.snapshot().shunt>35);
  d.setLungPreset('ards');assert.equal(p.gasSettings().shunt,32);assert.equal(p.gasSettings().hb,12);
  d.hardReset();assert.equal(p.gasSettings().hb,14);assert.deepEqual(p.samples,[]);
});
test('ABG is an immutable timestamped sample, not a live value; reset clears samples',()=>{
  const d=new Device(42),p=new PatientEngine(d);assert.equal(p.sampleBloodGas(),null);
  d.power='standby';d.startQuick(70);advance(d,90);
  const a=p.sampleBloodGas(),old=JSON.stringify(a);assert.ok(Object.isFrozen(a));assert.equal(p.samples.length,1);
  d.setFault('disc',true);advance(d,35);
  assert.equal(JSON.stringify(a),old);
  const b=p.sampleBloodGas();assert.ok(b.time>a.time&&b.paco2>a.paco2&&b.ph<a.ph);
  assert.equal(b.fio2,null);assert.equal(b.pf,null);
  d.bedside('reconnect');advance(d,35);const c=p.sampleBloodGas();assert.ok(c.fio2!==null&&c.pf!==null);
  for(let i=0;i<6;i++)p.sampleBloodGas();assert.equal(p.samples.length,5);
  d.hardReset();assert.deepEqual(p.samples,[]);
});
test('all profiles remain finite under prolonged loss of ventilation, no false sensor measurement',()=>{
  for(const profile of Object.keys(CV1.PHYSIOLOGY.PROFILES)){
    const {d,p,run}=fixture(profile);run(60);d.enterStandby();run(180);const s=p.snapshot();
    for(const k of ['pao2','paco2','spo2','ph','cao2','do2','vo2','co2Elim','svo2','frc','rr'])assert.ok(Number.isFinite(s[k]),profile+' '+k);
    assert.ok(s.spo2>=0&&s.spo2<=100&&s.paco2>=10&&s.paco2<=180);
    assert.equal(s.etco2,null);
  }
});
test('each new patient removes earlier analysis and config; model traces stay on correct clock',()=>{
  const {d,p,run}=fixture();run(30);p.setGasParameter('hb',8);p.sampleBloodGas();
  d.enterStandby();assert.equal(d.startNew({sex:'m',ibw:70,mode:'P-A/C'}),true);
  assert.equal(p.samples.length,0);assert.equal(p.snapshot().hb,14);assert.equal(p.capnogram.length,0);
  run(2);assert.equal(p.capnogram.length,20);near(p.elapsed,2);
});
