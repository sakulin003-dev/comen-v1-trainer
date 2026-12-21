const assert=require('node:assert/strict');
const {test}=require('node:test');
require('../js/data');require('../js/engine');require('../js/gas-exchange');require('../js/patient');require('../js/clinical-cases');
const {CLINICAL:L,Device,PatientEngine,DATA}=CV1;
const setup=id=>{const d=new Device(42),p=new PatientEngine(d);assert.ok(L.load(d,id));return {d,p}};
const run=(d,s)=>{for(let i=0;i<Math.round(s/.02);i++)d.step(.02);};
test('ten unique frozen, complete, initialised patient cases with valid mode settings',()=>{
  assert.equal(L.cases.length,10);assert.equal(new Set(L.cases.map(c=>c.id)).size,10);
  for(const c of L.cases){
    assert.ok(Object.isFrozen(c.gas)&&Object.isFrozen(c.vent.settings)&&Object.isFrozen(c.goals));
    const {d,p}=setup(c.id),s=p.snapshot(),b=L.summary(c);
    assert.equal(d.mode,c.vent.mode);assert.equal(d.power,'vent');assert.equal(d.patient.ibw,b.ibw);assert.equal(s.caseId,c.id);
    assert.equal(s.pao2,b.pao2);assert.equal(s.paco2,b.paco2);assert.equal(s.ph,Number(b.ph));assert.equal(s.spo2,b.spo2);
    assert.equal(s.hr,b.hr);assert.equal(s.sbp,b.sbp);assert.equal(s.fio2,b.fio2);assert.equal(s.pf,b.pf);
    assert.equal(d.lung.C,c.lung.C);assert.equal(d.lung.R,c.lung.R);
    for(const [k,v] of Object.entries(c.vent.settings)){assert.equal(d.set[k],v);assert.ok(DATA.PARAM_VALUES[k].includes(v));}
  }
});
test('all ten case trajectories remain finite; case identity remains intact',()=>{
  for(const c of L.cases){const {d,p}=setup(c.id);run(d,120);const s=p.snapshot();
    for(const k of ['spo2','pao2','paco2','ph','hr','sbp','dbp','va','mv','cao2','do2','q','svo2'])assert.ok(Number.isFinite(s[k]),c.id+':'+k);
    assert.equal(s.caseId,c.id);assert.ok(s.spo2>=0&&s.spo2<=100);assert.ok(p.history.length>0);
  }
});
test('baseline card independent of settings, physiology changes and immutable samples',()=>{
 const {d,p}=setup('ards'),c=L.get('ards'),baseline=L.summary(c);const a=p.sampleBloodGas();
 run(d,60);assert.ok(d.setParam('o2',80));run(d,100);const b=p.sampleBloodGas();
 assert.notEqual(a.pao2,b.pao2);assert.equal(a.pao2,baseline.pao2);assert.equal(a.caseId,'ards');
 assert.ok(Object.isFrozen(a));assert.deepEqual(L.summary(c),baseline);
});
test('invalid case id does not reset a live patient',()=>{
 const {d,p}=setup('copd');run(d,10);assert.equal(L.load(d,'BAD'),false);assert.equal(d.clinicalCase.id,'copd');assert.ok(p.elapsed>9);
});
test('loading a new case resets observations, faults, samples, initial mechanics and overrides',()=>{
 const {d,p}=setup('tube');run(d,15);p.sampleBloodGas();p.setGasParameter('hb',8);
 assert.ok(d.faults.kink);assert.ok(L.load(d,'postop'));assert.equal(d.faults.kink,false);assert.equal(p.samples.length,0);assert.equal(p.history.length,0);assert.equal(p.elapsed,0);assert.equal(p.hb,L.get('postop').gas.hb);assert.equal(p.snapshot().caseId,'postop');
});
test('bedside action restores tube patency, unrelated action does not, case stays selected',()=>{
 const {d,p}=setup('tube');run(d,40);const low=p.va;
 assert.equal(d.bedside('o2').changed,false);assert.ok(d.faults.kink);
 assert.equal(d.bedside('unkink').changed,true);run(d,45);assert.ok(p.va>low);assert.equal(p.snapshot().caseId,'tube');
 assert.equal(d.bedside('unkink').changed,false);
});
test('apnea case enters backup while weaning case triggers spontaneous breaths',()=>{
 const a=setup('apnea'),b=setup('weaning');run(a.d,35);run(b.d,35);
 assert.ok(a.p.va>0);assert.ok(b.p.va>0);assert.equal(a.d.lung.effortRate,0);assert.equal(b.d.lung.effortRate,18);
 assert.ok(Object.values(a.d.alarms).some(x=>JSON.stringify(x).toLowerCase().includes('apnea'))||a.d.logs.some(x=>JSON.stringify(x).toLowerCase().includes('апноэ')));
});
test('standby/Last Patient preserves identity and samples; New Patient clears it',()=>{
 const {d,p}=setup('copd');run(d,10);const a=p.sampleBloodGas();d.enterStandby();assert.ok(d.startLast());
 assert.equal(p.snapshot().caseId,'copd');assert.equal(p.samples[0],a);
 d.enterStandby();assert.ok(d.startNew({sex:'f',height:163,mode:'P-A/C'}));assert.equal(d.clinicalCase,null);assert.equal(p.samples.length,0);assert.equal(d.lungPreset,'normal');
});
test('manual generic lung preset detaches the case; next guided hard reset is clean',()=>{
 const {d,p}=setup('edema');d.setLungPreset('awake');assert.equal(p.snapshot().caseId,null);assert.equal(p.profile,CV1.PHYSIOLOGY.PROFILES.awake);
 d.hardReset();assert.equal(d.clinicalCase,null);assert.equal(p.samples.length,0);assert.equal(d.power,'off');
});
test('individualised physiology even for cases that share a base preset',()=>{
 const a=setup('ards'),b=setup('pneumonia'),c=setup('edema'),n=setup('postop');
 assert.equal(a.d.lungPreset,b.d.lungPreset);assert.notEqual(a.d.lung.C,b.d.lung.C);
 assert.notEqual(a.p.baselineShunt,b.p.baselineShunt);assert.ok(c.p.q<n.p.q);assert.notEqual(a.p.vco2,b.p.vco2);
});
