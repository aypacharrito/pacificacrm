'use client';
import {useRef,useState} from 'react';
import {flushSync} from 'react-dom';
import CoveMark from './connected/CoveMark';
import type {AssistantActivity} from './connected/AssistantLauncher';
import s from './CoveBubble.module.css';

type Control=HTMLInputElement|HTMLSelectElement;
type Edit={field:Control;label:string;before:string;value:string};
function visible(node:HTMLElement){
 return !node.closest('[hidden],[inert],[aria-hidden=true]')&&(!node.checkVisibility||node.checkVisibility({visibilityProperty:true}));
}
function controls(){
 return Array.from(document.querySelectorAll<Control>('input[data-cove-field],select[data-cove-field]'))
 .filter(f=>visible(f)&&!f.matches(':disabled,[readonly],[type=password]'));
}
const aliases:Record<string,string>={price:'purchase price',rent:'monthly rent',down:'down payment',rate:'annual interest',repairs:'initial repairs',cash:'cash available'};
function plan(text:string,fields:Control[]){
 const edits:Edit[]=[];
 for(const part of text.replace(/(\d),(?=\d{3}\b)/g,'$1').split(/\s*(?:,|;|\band\b)\s*/i)){
  const match=part.trim().match(/^(.+?)(?:\s+(?:to|at|is)\s+|\s*[:=]\s*|\s+(?=\$?\d))(.+)$/i);
  if(!match)return [];
  const key=match[1].trim().toLowerCase().replace(/^the /,'');
  const options=fields.filter(f=>{
   const label=f.dataset.coveField!.toLowerCase().replace(/\s*(?:%|\(\$\))$/,'');
   return label===key||label===aliases[key];
  });
  if(options.length!==1)return [];
  const field=options[0],label=field.dataset.coveField!;
  let value=match[2].trim();
  if(field instanceof HTMLSelectElement){
   value=value.replace(/%$/,'');
   if(!Array.from(field.options).some(o=>o.value===value))return [];
  }else{
   if(['decimal','numeric'].includes(field.inputMode)){
    value=value.replace(/^\$/,'').replace(/%$/,'');
    if(!/^\d+(\.\d+)?$/.test(value))return [];
   }
   if(!value||field.maxLength>=0&&value.length>field.maxLength)return [];
  }
  if(edits.some(x=>x.field===field))return [];
  edits.push({field,label,before:field.value,value});
 }
 return edits;
}
export default function CoveBubble({view,name,activity='idle'}:{view:string;name:string;activity?:AssistantActivity}){
 const [open,toggle]=useState(false),[text,write]=useState(''),[reply,say]=useState(''),[busy,wait]=useState(false);
 const [edits,preview]=useState<Edit[]>([]);
 const button=useRef<HTMLButtonElement>(null);
 function close(){toggle(false);preview([]);say('');button.current?.focus()}
 function apply(){
  const available=controls();
  preview([]);
  if(edits.some(e=>!available.includes(e.field)||e.field.value!==e.before))return say('The form changed. Ask again on the current form.');
  for(const {field,value} of edits){
   const select=field instanceof HTMLSelectElement;
   const setter=Object.getOwnPropertyDescriptor(select?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value')!.set!;
   flushSync(()=>{setter.call(field,value);field.dispatchEvent(new Event(select?'change':'input',{bubbles:true}))});
  }
  say(edits.every(e=>e.field.isConnected&&e.field.value===e.value)?'Fields updated. Review your draft.':'Check the form. Some changes did not apply.');
 }
 async function ask(input:string){
  const q=input.trim();
  if(!q||busy)return;
  preview([]);write('');
  const page=Array.from(document.querySelectorAll<HTMLElement>('[data-cove-page-label]')).find(visible)?.dataset.covePageLabel||view;
  if(/^(?:(?:please|can you)\s+)*(?:fill|set|change|enter|update)\b/i.test(q)){
   const fields=controls(),changes=plan(q.replace(/^.*?\b(?:fill|set|change|enter|update)\b\s*/i,''),fields);
   preview(changes);
   if(changes.length)return say('Review these changes');
   return say(fields.length?'Try “set '+fields[0].dataset.coveField+' to …”. Separate fields with “and”. Available fields include '+fields.map(f=>f.dataset.coveField).join(', ')+'.':'No supported draft fields here. Open a property, calculator or paper trade.');
  }
  if(/\b(where|find|show|open)\b/i.test(q)&&/\b(houses|prospects|calculator|investments)\b/i.test(q))return say('Open Arbitrage → Houses & prospects for the daily list and saved properties. Choose Investment calculator beside it, or calculate from a property to start with its price.');
  wait(true);say('Thinking…');
  try{
   const r=await fetch('/api/ai/studio?area=page',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'ask',prompt:'Page '+page+'\n'+q})});
   const result=await r.json();
   if(!r.ok||!result.answer)throw Error();
   say(result.answer);
  }catch{say('Cove chat is unavailable. You can still type “fill” to see local draft fields.')}
  finally{wait(false)}
 }
 return <div className={s.corner} onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape')close()}}>
 {open&&<form aria-label={'Ask '+name} onSubmit={e=>{e.preventDefault();void ask(text)}}>
 <header><strong>{name} · {view}</strong><button type="button" onClick={close} aria-label="Close assistant">×</button></header>
 <div role="status">{reply||'How can I help on this page?'}</div>
 {edits.map(e=><div key={e.label}>{e.label} → <b>{e.value}</b></div>)}
 {edits.length>0&&<button type="button" onClick={apply}>Apply fields</button>}
 <small>Fill commands stay local. Other questions include the page label and use hosted AI. Omit private details.</small>
 <textarea autoFocus aria-label="Question or fill command" placeholder="Ask a question or type “fill”" value={text} maxLength={3000} onChange={e=>{write(e.target.value);preview([])}} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void ask(text)}}}/>
 <footer><button type="button" disabled={busy} onClick={()=>ask('fill')}>Show fields</button><button disabled={busy||!text.trim()}>Ask {name}</button></footer>
 </form>}
 <button className={s.orb} type="button" ref={button} aria-expanded={open} aria-label={'Ask '+name+' on this page'} onClick={()=>open?close():toggle(true)}><CoveMark size={34} open={open} activity={busy?'working':activity}/></button>
 </div>
}
