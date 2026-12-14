export type Brief = {
  id:string; account:string; source:string; audience:string; hypothesis:string; language:string;
  strategy:'MANUAL'|'SS_PERFORMANCE'; duration:number; hooks:string[]; start:number; interval:number;
  caption:string; authorized:true; audio:'original'; project:string;
};
export type Observation = {window:number; at:number; age:number; metrics:Record<string,number|null>};
export type Variant = {id:string; state:string; hook:string; layout:string; due:number; receipt?:{container_id:string};
  media?:string; render?:string; observations:Observation[]};
export type Report = {revision:number; brief:Brief; variants:Variant[]; analysis?:{intake?:{
  seconds:number; speech:string; spans:{start:number; end:number; text:string}[]; frames:string[];
}}};
export type Experiment = {brief:Brief; report?:Report; cards:string[]; proposal?:string};
export function validBrief(b:Brief){
  const field=(v:string,n:number)=>typeof v==='string' && !!v.trim() && v.length<=n;
  return !!b && /^[a-f0-9-]{36}$/.test(b.id) && /^[a-f0-9]{64}$/.test(b.source) &&
    typeof b.account==='string' && /^\d{1,32}$/.test(b.account) && b.authorized===true &&
    [b.project,b.language,b.audience,b.hypothesis].every(x=>field(x,300)) &&
    b.audio==='original' && ['MANUAL','SS_PERFORMANCE'].includes(b.strategy) &&
    typeof b.caption==='string' && b.caption.length<=2200 && Array.isArray(b.hooks) &&
    b.hooks.length>0 && b.hooks.length<=6 && new Set(b.hooks).size===b.hooks.length &&
    b.hooks.every(x=>field(x,120)) && Number.isInteger(b.duration) && b.duration>=4 && b.duration<=60 &&
    Number.isSafeInteger(b.start) && b.start>0 && Number.isInteger(b.interval) && b.interval>=1 && b.interval<=10080;
}
export function validReport(r:Report,b:Brief){
  const intake = r?.analysis?.intake;
  return !!r && JSON.stringify(r.brief)===JSON.stringify(b) && Number.isSafeInteger(r.revision) && r.revision>0 &&
    (!intake || (typeof intake.speech==='string' && Number.isFinite(intake.seconds) &&
      Array.isArray(intake.frames) && intake.frames.every(f=>typeof f==='string') &&
      Array.isArray(intake.spans) && intake.spans.every(s=>s && typeof s.text==='string' && Number.isFinite(s.start)))) &&
    Array.isArray(r.variants) && r.variants.length===b.hooks.length*2 && r.variants.every((v,i)=>{
      const layout=i%2?'reaction':'classic', index=Math.floor(i/2);
      return v && v.id===(index+1)+'-'+layout && v.layout===layout && v.hook===b.hooks[index] &&
        typeof v.state==='string' && Number.isFinite(v.due) && (!v.media || typeof v.media==='string') &&
        Array.isArray(v.observations) && v.observations.every(o=>o && [24,72].includes(o.window) &&
          Number.isFinite(o.at) && Number.isFinite(o.age) && Math.floor(o.age/3600)===o.window &&
          o.metrics && Object.values(o.metrics).every(n=>n===null || (Number.isSafeInteger(n)&&n>=0)));
    });
}
export function summary(o:Observation){
  const {reach,shares,views}=o.metrics;
  const ratio=reach!=null && reach>0 && shares!=null ? (shares/reach*100).toFixed(2)+'%' : 'unavailable';
  return o.window+'h · views '+(views??'pending')+' · shares '+(shares??'pending')+
    ' / reach '+(reach??'pending')+' · shares per reach '+ratio;
}
