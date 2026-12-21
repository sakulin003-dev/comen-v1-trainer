/* VPE 1.9: educational effective gas stores, O2 content mixing, sampled CO2 signal.
   Unvalidated virtual patient, not a medical model or a device calibration. */
(function(G){
  'use strict';
  const CV1=G.CV1=G.CV1||{};
  const F=CV1.GAS;
  const {clamp,approach,saturation,alveolarVentilation}=F;
  // Profile assumptions, not reference or treatment values. FRC is an effective adult reference volume (L).
  const PROFILES=Object.freeze({
    normal:{deadSpace:2.0,anatomic:1.75,shunt:.035,recruit:.1,gap:3,metabolism:1,pao2:90,paco2:40,frc:2.2,hb:14,q:5,hco3:24,cap:24,slope:.30},
    awake: {deadSpace:2.0,anatomic:1.75,shunt:.035,recruit:.1,gap:3,metabolism:1,pao2:90,paco2:40,frc:2.2,hb:14,q:5,hco3:24,cap:24,slope:.30},
    ards:  {deadSpace:3.2,anatomic:1.75,shunt:.32,recruit:.55,gap:9,metabolism:1.15,pao2:58,paco2:44,frc:.85,hb:12,q:5,hco3:24,cap:24,slope:.75},
    copd:  {deadSpace:3.0,anatomic:1.8,shunt:.12,recruit:.15,gap:8,metabolism:1.05,pao2:70,paco2:48,frc:3.1,hb:14,q:4.7,hco3:27,cap:27,slope:1.15},
    asthma:{deadSpace:2.6,anatomic:1.75,shunt:.1,recruit:.1,gap:6,metabolism:1.1,pao2:76,paco2:42,frc:2.5,hb:14,q:5,hco3:24,cap:24,slope:1.40},
    child: {deadSpace:2.5,anatomic:2.1,shunt:.035,recruit:.1,gap:3,metabolism:1,pao2:90,paco2:40,frc:2.0,hb:13,q:5,hco3:24,cap:24,slope:.35},
    infant:{deadSpace:3.0,anatomic:2.5,shunt:.045,recruit:.1,gap:3,metabolism:1,pao2:85,paco2:40,frc:1.8,hb:13,q:5,hco3:24,cap:24,slope:.40}
  });
  class PatientEngine {
    constructor(device){
      this.device=device;this.reset();
      device.on('reset',()=>this.reset());
      device.on('newpatient',()=>this.reset());
      device.on('profile',()=>{if(!this.active)this.reset();else{this.resetGasParameters(false);this.clearFlow();}});
      device.on('startvent',()=>{this.active=true;this.clearFlow();this.actualFio2=device.faults.disc?null:device.fio2/100;});
      device.on('phys-step',dt=>this.step(dt));
    }
    get profile(){return this.device.clinicalCase?.gas||PROFILES[this.device.lungPreset]||PROFILES.normal;}
    get weightScale(){return this.device.patient.ibw/70;}
    get metabolicScale(){return Math.pow(this.weightScale,.75);}
    get vd(){return this.profile.deadSpace*this.device.patient.ibw;}
    get vdAnatomic(){return this.profile.anatomic*this.device.patient.ibw;}
    get vco2(){return 200*this.metabolicScale*this.profile.metabolism*(this.overrides.metabolism??1);}
    get vo2Demand(){return this.vco2/F.RQ;}
    get q(){return this.profile.q*this.metabolicScale*(this.overrides.perfusion??1);}
    get hb(){return this.overrides.hb??this.profile.hb;}
    get baselineShunt(){return this.overrides.shunt??this.profile.shunt;}
    gasSettings(){return {hb:this.hb,perfusion:this.overrides.perfusion??1,shunt:Math.round(this.baselineShunt*100),metabolism:this.overrides.metabolism??1};}
    setGasParameter(key,value){
      const bounds={hb:[6,18],perfusion:[.5,1.5],shunt:[2,60],metabolism:[.6,1.6]};
      if(!Object.hasOwn(bounds,key)||!Number.isFinite(value)||value<bounds[key][0]||value>bounds[key][1])return false;
      this.overrides[key]=key==='shunt'?value/100:value;
      // Changing Hb changes oxygen content, not instantaneous arterial tension.
      if(key==='hb')this.ca=F.oxygenContent(this.vitals.pao2,this.hb);
      return true;
    }
    resetGasParameters(notify=true){
      this.overrides={};this.ca=F.oxygenContent(this.vitals.pao2,this.hb);
      if(notify)this.device.emit('change');
    }
    get hco3(){return this.profile.hco3;}
    get capacity(){return this.profile.cap*this.metabolicScale;}
    clearFlow(){
      this.bins=[];this.bin={t:this.elapsed,va:0,mv:0};
      this.expired=0;this.expiring=false;this.lastAlveolar=null;this.breathPeak=null;
      this.breathTimes=[];this.flowSince=this.elapsed;this.signal=null;this.waveValue=null;
    }
    reset(){
      this.overrides={};this.elapsed=0;this.active=this.device.power==='vent';this.history=[];this.capnogram=[];
      this.historyClock=0;this.waveClock=0;this.clearFlow();this.prevConnected=null;this.samples=[];
      const p=this.profile,b=this.device.clinicalCase?.vitals||{hr:82,sbp:122,dbp:76};
      this.vitals={spo2:100*saturation(p.pao2),...b,etco2:null,rr:0,pao2:p.pao2,paco2:p.paco2};
      this.oxygenStore=Math.min(300,p.pao2+20);this.ca=F.oxygenContent(p.pao2,this.hb);
      this.va=0;this.mv=0;this.shunt=p.shunt;this.state='Ожидание вентиляции';this.actualFio2=null;
      this.frc=p.frc*this.weightScale;this.vo2=Math.min(this.vo2Demand,.75*F.oxygenDelivery(this.ca,this.q));
      this.cv=Math.max(0,this.ca-this.vo2/(10*this.q));this.svo2=saturation(F.contentToPO2(this.cv,this.hb))*100;
      if(this.device.clinicalCase){this.oxygenStore=clamp(F.contentToPO2((this.ca-p.shunt*this.cv)/(1-p.shunt),this.hb),0,F.DRY_PRESSURE);}
    }
    collectFlow(flow,dt,connected){
      const t=this.elapsed,threshold=.003;
      if(flow>threshold&&this.expiring){
        // End of expiration: update numeric EtCO2 only from a completed sampled breath.
        if(connected){this.signal=this.breathPeak; if(this.signal!==null)this.lastAlveolar=t;else this.lastAlveolar=null;}
        this.expired=0;this.expiring=false;this.breathPeak=null;
      }
      if(flow>threshold&&connected)this.waveValue=0;
      if(flow < -threshold){
        if(!this.expiring){this.expired=0;this.expiring=true;this.breathPeak=null;}
        const before=this.expired;this.expired+=-flow*dt*1000;
        this.bin.mv+=this.expired-before;
        this.bin.va+=Math.max(0,this.expired-this.vd)-Math.max(0,before-this.vd);
        if(before<Math.max(5,this.vd*.15)&&this.expired>=Math.max(5,this.vd*.15)){
          this.breathTimes.push(t);this.breathTimes=this.breathTimes.slice(-5);
        }
        if(connected){
          const plateau=Math.max(0,this.vitals.paco2-this.profile.gap);
          this.waveValue=F.capnoShape(this.expired,this.vdAnatomic,plateau,this.profile.slope);
          if(this.expired>=this.vdAnatomic*.9+this.vdAnatomic*this.profile.slope*.8){
            this.breathPeak=this.waveValue;
          }
        }
      }
      if(!connected)this.waveValue=null;
      if(t-this.bin.t>=1){this.bins.push(this.bin);this.bin={t,va:0,mv:0};}
      this.bins=this.bins.filter(b=>b.t>t-12);
      const span=Math.max(4,Math.min(12,t-this.flowSince));
      this.va=60/1000*(this.bins.reduce((a,b)=>a+b.va,0)+this.bin.va)/span;
      this.mv=60/1000*(this.bins.reduce((a,b)=>a+b.mv,0)+this.bin.mv)/span;
    }
    step(dt){
      if(!(dt>0)||!Number.isFinite(dt))return;dt=Math.min(dt,.25);
      const d=this.device,v=this.vitals,p=this.profile;
      this.elapsed+=dt;
      const ventilating=d.power==='vent',disconnected=!!d.faults.disc;
      const suction=!!(d.suction&&d.suction.stage==='disc'),connected=ventilating&&!disconnected&&!suction;
      if(connected!==this.prevConnected){this.clearFlow();this.prevConnected=connected;}
      if(ventilating)this.active=true;
      if(this.active){
        if(ventilating){
          this.collectFlow(d.flow,dt,connected);
          // A passive disconnected patient gets no fresh gas from the apparatus.
          if(!connected&&d.lung.effortRate===0){this.va=0;this.mv=0;}
        }else{
          const rate=d.lung.effortRate,vt=Math.max(0,d.lung.C*d.lung.drive*.65);
          this.va=alveolarVentilation(vt,this.vd,rate);this.mv=vt*rate/1000;
        }
        const va=Math.max(0,this.va);
        this.actualFio2=connected?clamp(d.fio2/100,.21,1):d.lung.effortRate>0?.21:null;
        const inspired=this.actualFio2??.21,peep=connected?d.basePressure:0;
        // Effective reserve and recruitable shunt; not a CT-derived or pressure-volume recruitment model.
        const targetShunt=clamp(this.baselineShunt*(1-p.recruit*clamp((peep-5)/12,0,1)),.02,.65);
        this.shunt=approach(this.shunt,targetShunt,dt,20);
        const reserve=p.frc*this.weightScale+Math.max(0,peep-5)*d.lung.C/1000*.5;
        this.frc=approach(this.frc,Math.max(.08,reserve),dt,12);
        this.vo2=Math.min(this.vo2Demand,.75*F.oxygenDelivery(this.ca,this.q));
        this.oxygenStore=F.oxygenStep(this.oxygenStore,va,inspired,this.vo2,this.frc,dt);
        v.paco2=F.co2Step(v.paco2,va,this.vco2,this.capacity,dt);
        const mixed=F.shuntMix(this.oxygenStore,this.hb,this.shunt,this.vo2,this.q);
        this.ca=approach(this.ca,mixed.ca,dt,4);
        this.ca=clamp(this.ca,0,F.oxygenContent(F.DRY_PRESSURE,this.hb));
        v.pao2=F.contentToPO2(this.ca,this.hb);
        v.spo2=100*saturation(v.pao2);
        this.cv=Math.max(0,this.ca-this.vo2/(10*this.q));this.svo2=100*saturation(F.contentToPO2(this.cv,this.hb));
        const bt=this.breathTimes,interval=bt.length>1?(bt.at(-1)-bt[0])/(bt.length-1):6;
        const signalAge=Math.max(8,Math.min(65,interval*1.6));
        v.etco2=connected&&this.lastAlveolar!==null&&this.elapsed-this.lastAlveolar<signalAge?this.signal:null;
        const recent=bt.length&&this.elapsed-bt.at(-1)<signalAge;
        v.rr=ventilating?(recent?(bt.length>1?clamp(60/interval,0,200):d.lung.effortRate||d.set.f):0):d.lung.effortRate;
        if(!connected||(!recent&&v.etco2===null))this.waveValue=null;
        const b=d.clinicalCase?.vitals||{hr:82,sbp:122,dbp:76};
        const initial=d.clinicalCase?clamp((94-100*saturation(p.pao2))/35,0,1):0;
        const hypoxia=clamp((94-v.spo2)/35,0,1)-initial;
        v.hr=approach(v.hr,clamp(b.hr+40*hypoxia,40,190),dt,16);
        v.sbp=approach(v.sbp,clamp(b.sbp-28*hypoxia,45,210),dt,25);
        v.dbp=approach(v.dbp,clamp(b.dbp-18*hypoxia,25,130),dt,25);
      }else{v.etco2=null;this.waveValue=null;this.actualFio2=null;}
      this.state=!ventilating?'Аппарат не в режиме вентиляции':disconnected?'Разъединение контура':
        suction?'Санация: контур разъединён':d.faults.kink?'Повышенное сопротивление':
        d.faults.o2Lost?'Проблема подачи кислорода':'Вентиляция выполняется';
      this.waveClock+=dt;
      if(this.waveClock>=.1-1e-9){
        this.waveClock=Math.max(0,this.waveClock-.1);this.capnogram.push({t:this.elapsed,co2:this.waveValue});
        if(this.capnogram.length>201)this.capnogram.shift();
      }
      this.historyClock+=dt;
      if(this.historyClock>=1-1e-9){
        this.historyClock=Math.max(0,this.historyClock-1);this.history.push({t:this.elapsed,spo2:v.spo2,etco2:v.etco2,pao2:v.pao2,paco2:v.paco2});
        if(this.history.length>120)this.history.shift();
      }
    }
    sampleBloodGas(){
      if(!this.active)return null;
      const s=this.snapshot();
      const sample=Object.freeze({time:Math.floor(this.elapsed),caseId:s.caseId,profile:s.profile,mode:this.device.power==='vent'?this.device.mode:'Без аппарата',
        fio2:s.fio2,pao2:s.pao2,paco2:s.paco2,ph:s.ph,hco3:s.hco3,sao2:s.sao2,pf:s.pf,hb:s.hb,cao2:s.cao2});
      this.samples.push(sample);if(this.samples.length>5)this.samples.shift();
      this.device.addLog('sim','Получен учебный анализ газов крови (модель)');
      return sample;
    }
    snapshot(){
      const v=this.vitals,d=this.device,r=(x,n=0)=>Number.isFinite(x)?Number(x.toFixed(n)):null;
      return {spo2:r(v.spo2),hr:r(v.hr),sbp:r(v.sbp),dbp:r(v.dbp),etco2:r(v.etco2),rr:r(v.rr),state:this.state,
        pao2:r(v.pao2),paco2:r(v.paco2),sao2:r(v.spo2,1),ph:r(F.bloodPH(v.paco2,this.hco3),2),hco3:r(this.hco3,1),
        fio2:this.actualFio2===null?null:r(this.actualFio2*100,1),pf:this.actualFio2===null?null:r(v.pao2/this.actualFio2),
        paO2:r(this.oxygenStore),va:r(this.va,1),mv:r(this.mv,1),vd:r(this.vd),vdAnatomic:r(this.vdAnatomic),
        vdAlveolar:r(this.vd-this.vdAnatomic),shunt:r(this.shunt*100),frc:r(this.frc,2),hb:r(this.hb,1),q:r(this.q,2),
        cao2:r(this.ca,1),cvo2:r(this.cv,1),svo2:r(this.svo2),do2:r(F.oxygenDelivery(this.ca,this.q)),vo2:r(this.vo2),
        vco2:r(this.vco2),co2Elim:r(F.co2Elimination(this.va,v.paco2)),active:this.active,
        caseId:d.clinicalCase?.id||null,profile:d.lung.ru,rinsp:r(d.lung.R,1),rexp:r(d.lung.R*(d.lung.RexpFactor||1),1),
        tauIn:r(d.lung.R*d.lung.C/1000,2),tauEx:r(d.lung.R*(d.lung.RexpFactor||1)*d.lung.C/1000,2),dp:r(d.mon.driving,1),peepi:r(d.mon.peepi,1)};
    }
  }
  CV1.PHYSIOLOGY={...F,PROFILES};
  CV1.PatientEngine=PatientEngine;
})(typeof window!=='undefined'?window:globalThis);
