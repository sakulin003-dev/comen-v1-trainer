/* Virtual Patient Engine 1.8 — educational, unvalidated one-compartment model.
   Physiological calculations are separate from device measurements. */
(function (G) {
  'use strict';
  const CV1 = G.CV1 = G.CV1 || {};
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const approach = (v, target, dt, tau) => v + (target - v) * (1 - Math.exp(-dt / tau));
  // These profiles and dynamic coefficients are illustrative assumptions, not clinical reference ranges.
  const PROFILES = Object.freeze({
    normal: { deadSpace: 2.0, shunt: .035, recruit: .1, gap: 3, metabolism: 1, pao2: 90, paco2: 40 },
    awake:  { deadSpace: 2.0, shunt: .035, recruit: .1, gap: 3, metabolism: 1, pao2: 90, paco2: 40 },
    ards:   { deadSpace: 3.2, shunt: .32, recruit: .55, gap: 9, metabolism: 1.15, pao2: 58, paco2: 44 },
    copd:   { deadSpace: 3.0, shunt: .12, recruit: .15, gap: 8, metabolism: 1.05, pao2: 70, paco2: 48 },
    asthma: { deadSpace: 2.6, shunt: .1, recruit: .1, gap: 6, metabolism: 1.1, pao2: 76, paco2: 42 },
    child:  { deadSpace: 2.5, shunt: .035, recruit: .1, gap: 3, metabolism: 1, pao2: 90, paco2: 40 },
    infant: { deadSpace: 3.0, shunt: .045, recruit: .1, gap: 3, metabolism: 1, pao2: 85, paco2: 40 }
  });
  const saturation = p => { const x = Math.pow(Math.max(0,p),2.7); return x / (x + Math.pow(26.8,2.7)); };
  const tension = s => 26.8 * Math.pow(clamp(s,.001,.999)/(1-clamp(s,.001,.999)),1/2.7);
  const alveolarVentilation = (vt, vd, rate) => Math.max(0,vt-vd)*Math.max(0,rate)/1000;
  const co2Equilibrium = (vco2, va) => va > 0 ? .863*vco2/va : Infinity;
  const alveolarOxygen = (fio2, paco2) => Math.max(0,713*clamp(fio2,.21,1)-paco2/.8);
  class PatientEngine {
    constructor(device) {
      this.device = device;
      this.reset();
      device.on('reset', () => this.reset());
      device.on('newpatient', () => this.reset());
      device.on('profile', () => { if (!this.active) this.reset(); else this.clearFlow(); });
      device.on('startvent', () => { this.active = true; this.clearFlow(); });
      // One clock: scenario setup, normal playback and tests all advance the patient.
      device.on('phys-step', dt => this.step(dt));
    }
    get profile() { return PROFILES[this.device.lungPreset] || PROFILES.normal; }
    get vd() { return this.profile.deadSpace * this.device.patient.ibw; }
    get vco2() { return 200 * Math.pow(this.device.patient.ibw/70,.75) * this.profile.metabolism; }
    clearFlow() {
      this.bins = []; this.bin = { t: this.elapsed, va: 0, mv: 0 };
      this.expired = 0; this.expiring = false; this.lastAlveolar = null;
      this.breathTimes = []; this.flowSince = this.elapsed; this.signal = null;
    }
    reset() {
      this.elapsed = 0; this.active = this.device.power === 'vent'; this.history = [];
      this.historyClock = 0; this.clearFlow(); this.prevConnected = null;
      const p = this.profile;
      this.vitals = { spo2: 100*saturation(p.pao2), hr: 82, sbp: 122, dbp: 76,
        etco2: null, rr: 0, pao2:p.pao2, paco2:p.paco2 };
      this.oxygenStore = p.pao2 + 10;
      this.va = 0; this.mv = 0; this.shunt = p.shunt; this.state = 'Ожидание вентиляции';
    }
    collectFlow(flow, dt, connected) {
      const t = this.elapsed;
      // Use actual patient airflow, not the ventilator flow-sensor signal or set TV.
      const threshold = .003;
      if (flow > threshold && this.expiring) {
        this.expired = 0; this.expiring = false;
      }
      if (flow < -threshold) {
        if (!this.expiring) { this.expired = 0; this.expiring = true; }
        const before = this.expired;
        this.expired += -flow*dt*1000;
        this.bin.mv += this.expired-before;
        this.bin.va += Math.max(0,this.expired-this.vd)-Math.max(0,before-this.vd);
        if (before < Math.max(5,this.vd*.15) && this.expired >= Math.max(5,this.vd*.15)) {
          this.breathTimes.push(t); this.breathTimes = this.breathTimes.slice(-5);
        }
        if (connected && this.expired > this.vd) {
          this.lastAlveolar = t;
          this.signal = Math.max(0,this.vitals.paco2-this.profile.gap);
        }
      }
      if (t-this.bin.t >= 1) {
        this.bins.push(this.bin); this.bin = {t,va:0,mv:0};
      }
      this.bins = this.bins.filter(b => b.t > t-12);
      const span = Math.max(4,Math.min(12,t-this.flowSince));
      this.va = 60/1000*(this.bins.reduce((a,b)=>a+b.va,0)+this.bin.va)/span;
      this.mv = 60/1000*(this.bins.reduce((a,b)=>a+b.mv,0)+this.bin.mv)/span;
    }
    step(dt) {
      if (!(dt>0) || !Number.isFinite(dt)) return;
      dt = Math.min(dt,.25);
      const d = this.device, v = this.vitals, p = this.profile;
      this.elapsed += dt;
      const ventilating = d.power === 'vent', disconnected=!!d.faults.disc;
      const suction=!!(d.suction && d.suction.stage==='disc'), connected=ventilating&&!disconnected&&!suction;
      if (connected !== this.prevConnected) {
        this.clearFlow(); this.prevConnected=connected;
      }
      if (ventilating) this.active = true;
      if (this.active) {
        if (ventilating) this.collectFlow(d.flow,dt,connected);
        else {
          // The device does not integrate a free-breathing patient when powered off.
          // Approximate free spontaneous respiration only if the preset has respiratory effort.
          const rate = d.lung.effortRate;
          const vt = Math.max(0,d.lung.C*d.lung.drive*.65);
          this.va = alveolarVentilation(vt,this.vd,rate);
          this.mv = vt*rate/1000;
        }
        const demand = this.vco2*.863/40;
        const va = Math.max(0,this.va);
        const ratio = clamp(va/Math.max(.05,demand),0,1);
        // PaCO2 mass-balance steady state plus bounded lag (NOT a validated transient model).
        const co2Target=clamp(co2Equilibrium(this.vco2,va),15,150);
        const change=(co2Target-v.paco2)*(1-Math.exp(-dt/45));
        v.paco2 = clamp(v.paco2+clamp(change,-.65*dt,.28*dt),15,150);
        // Educational dynamic oxygen reserve and PEEP-recruitability approximation.
        const inspired=connected?d.fio2/100:.21;
        const peep=connected?d.basePressure:0;
        this.shunt=clamp(p.shunt*(1-p.recruit*clamp((peep-5)/12,0,1)),.02,.65);
        const pao2Eq=alveolarOxygen(inspired,v.paco2)*Math.pow(ratio,.75);
        this.oxygenStore=approach(this.oxygenStore,pao2Eq,dt,pao2Eq<this.oxygenStore?18:12);
        const endcap=saturation(this.oxygenStore);
        // Approximate saturation mixing: fixed Hb, simplified venous oxygen extraction.
        const venous=clamp(v.spo2/100-.25,.02,.75);
        const arterial=clamp((1-this.shunt)*endcap+this.shunt*venous,.005,.998);
        v.pao2=approach(v.pao2,tension(arterial),dt,5);
        v.spo2=100*saturation(v.pao2);
        // Never synthesize CO2 at a sensor with no sampled alveolar exhalation.
        const bt=this.breathTimes;
        const interval=bt.length>1?(bt.at(-1)-bt[0])/(bt.length-1):6;
        const signalAge=Math.max(8,Math.min(65,interval*1.6));
        v.etco2=connected&&this.lastAlveolar!==null&&this.elapsed-this.lastAlveolar<signalAge?this.signal:null;
        const recent=bt.length&&this.elapsed-bt.at(-1)<signalAge;
        v.rr=ventilating?(recent?(bt.length>1?clamp(60/interval,0,200):d.lung.effortRate||d.set.f):0):d.lung.effortRate;
        // Very simple illustrative hemodynamics, no cardiac output or acid-base prediction.
        const hypoxia=clamp((94-v.spo2)/35,0,1);
        v.hr=approach(v.hr,82+40*hypoxia,dt,16);
        v.sbp=approach(v.sbp,122-28*hypoxia,dt,25);
        v.dbp=approach(v.dbp,76-18*hypoxia,dt,25);
      } else v.etco2=null;
      this.state=!ventilating?'Аппарат не в режиме вентиляции':disconnected?'Разъединение контура':
        suction?'Санация: контур разъединён':d.faults.kink?'Повышенное сопротивление':
        d.faults.o2Lost?'Проблема подачи кислорода':'Вентиляция выполняется';
      this.historyClock+=dt;
      if (this.historyClock>=1) {
        this.historyClock%=1;this.history.push({t:this.elapsed,spo2:v.spo2,etco2:v.etco2,pao2:v.pao2,paco2:v.paco2});
        if(this.history.length>120)this.history.shift();
      }
    }
    snapshot() {
      const v=this.vitals,d=this.device,r=(x,n=0)=>Number.isFinite(x)?Number(x.toFixed(n)):null;
      return {spo2:r(v.spo2),hr:r(v.hr),sbp:r(v.sbp),dbp:r(v.dbp),etco2:r(v.etco2),rr:r(v.rr),state:this.state,
        pao2:r(v.pao2),paco2:r(v.paco2),va:r(this.va,1),mv:r(this.mv,1),vd:r(this.vd),shunt:r(this.shunt*100),
        profile:d.lung.ru,rinsp:r(d.lung.R,1),rexp:r(d.lung.R*(d.lung.RexpFactor||1),1),
        tauIn:r(d.lung.R*d.lung.C/1000,2),tauEx:r(d.lung.R*(d.lung.RexpFactor||1)*d.lung.C/1000,2),
        dp:r(d.mon.driving,1),
        peepi:r(d.mon.peepi,1)};
    }
  }
  CV1.PHYSIOLOGY = { PROFILES, alveolarVentilation, co2Equilibrium, alveolarOxygen, saturation, tension };
  CV1.PatientEngine = PatientEngine;
})(typeof window !== 'undefined' ? window : globalThis);
