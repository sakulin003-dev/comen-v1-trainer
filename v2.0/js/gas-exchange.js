/* VPE 1.9: pure physiology relations + explicitly educational dynamic approximations.
   Units: pressure mmHg, gas flow L/min BTPS, metabolic rate mL/min STPD,
   blood oxygen content mL/dL, Hb g/dL, cardiac output L/min. */
(function(G){
  'use strict';
  const CV1=G.CV1=G.CV1||{};
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const approach=(v,target,dt,tau)=>v+(target-v)*(-Math.expm1(-dt/tau));
  const K=.863, DRY_PRESSURE=713, RQ=.8, P50=26.8, HILL=2.7;
  const saturation=p=>{const x=Math.pow(Math.max(0,p),HILL);return x/(x+Math.pow(P50,HILL));};
  const tension=s=>P50*Math.pow(clamp(s,.001,.999)/(1-clamp(s,.001,.999)),1/HILL);
  const alveolarVentilation=(vt,vd,rate)=>Math.max(0,vt-vd)*Math.max(0,rate)/1000;
  const co2Equilibrium=(vco2,va)=>va>0?K*vco2/va:Infinity;
  const alveolarOxygen=(fio2,paco2)=>Math.max(0,DRY_PRESSURE*clamp(fio2,.21,1)-paco2/RQ);
  const oxygenContent=(po2,hb)=>1.34*hb*saturation(po2)+.003*Math.max(0,po2);
  // Monotonic inverse of O2 content, including dissolved O2 (unlike saturation inversion).
  function contentToPO2(content,hb){
    let lo=0,hi=DRY_PRESSURE;
    for(let i=0;i<24;i++){let mid=(lo+hi)/2;if(oxygenContent(mid,hb)<content)lo=mid;else hi=mid;}
    return (lo+hi)/2;
  }
  function shuntMix(pao2,hb,shunt,vo2,q){
    const cc=oxygenContent(pao2,hb),s=clamp(shunt,0,.8);
    const extraction=Math.max(0,vo2)/Math.max(.1,10*q);
    // Ca=(1-s)Cc+sCv and Cv=max(0,Ca-extraction).
    const ca=Math.max((1-s)*cc,cc-s/(1-s)*extraction);
    const cv=Math.max(0,ca-extraction);
    return {cc,ca,cv,pao2:contentToPO2(ca,hb),svo2:100*saturation(contentToPO2(cv,hb))};
  }
  const co2Elimination=(va,pco2)=>Math.max(0,va)*Math.max(0,pco2)/K;
  // Effective short-term blood/tissue CO2 store; no validated multicompartment kinetics.
  function co2Step(pco2,va,production,capacity,dt){
    const cap=Math.max(1,capacity),v=Math.max(0,va);
    if(v<1e-8)return clamp(pco2+production*dt/(60*cap),10,180);
    const k=v/(K*cap*60);
    return clamp(approach(pco2,K*production/v,dt,1/k),10,180);
  }
  // Effective alveolar gas store; exact update for constant VA/VO2 over this step.
  // Steady state approximates the simplified alveolar gas equation, neglecting RQ correction at high FiO2.
  function oxygenStep(pao2,va,fio2,consumption,frc,dt){
    const vol=Math.max(.08,frc),v=Math.max(0,va),pIn=DRY_PRESSURE*clamp(fio2,.21,1);
    if(v<1e-8)return clamp(pao2-K*consumption*dt/(60*vol),0,DRY_PRESSURE);
    return clamp(approach(pao2,pIn-K*consumption/v,dt,60*vol/v),0,DRY_PRESSURE);
  }
  const bloodPH=(pco2,hco3)=>6.1+Math.log10(Math.max(.01,hco3)/(.03*Math.max(1,pco2)));
  const oxygenDelivery=(ca,q)=>10*Math.max(0,q)*Math.max(0,ca);
  // Exhaled-volume based capnogram, not an instrument transfer function.
  function capnoShape(expired,anatomicVD,plateau,transition){
    const vd=Math.max(1,anatomicVD),width=vd*Math.max(.1,transition);
    const x=clamp((expired-vd*.9)/width,0,1);
    return Math.max(0,plateau)*x*x*(3-2*x);
  }
  CV1.GAS={K,DRY_PRESSURE,RQ,clamp,approach,saturation,tension,alveolarVentilation,co2Equilibrium,alveolarOxygen,
    oxygenContent,contentToPO2,shuntMix,co2Elimination,co2Step,oxygenStep,bloodPH,oxygenDelivery,capnoShape};
})(typeof window!=='undefined'?window:globalThis);
