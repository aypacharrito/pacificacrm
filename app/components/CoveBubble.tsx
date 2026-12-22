'use client';
import Icon from './Icon';
import useCovePosition from './useCovePosition';
import VoiceDictation from './VoiceDictation';
import type {Conversation} from '../lib/cove-conversation';
import {useEffect,useRef,useState} from 'react';
import {flushSync} from 'react-dom';
import CoveMark,{setCoveLevel} from './connected/CoveMark';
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
const aliases:Record<string,string>={buyer:'estimated buyer total',seller:'negotiated seller contract price',costs:'direct assignment costs',target:'net target',price:'purchase price',rent:'monthly rent',down:'down payment',rate:'annual interest',repairs:'initial repairs',cash:'cash available'};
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
type Props={view:string;name:string;scope:string;synced:boolean;activity?:AssistantActivity;
 /** Requests Pacifica does itself (sidebar changes, opening a tab). Null sends the question to the page chat. */
 onRequest?:(request:string)=>{text:string;undo?:()=>void}|null};
const api='/api/ai/studio?area=page';
export default function CoveBubble({view,name,scope,synced,activity,onRequest}:Props){
 const [open,toggle]=useState(false),[text,write]=useState(''),[message,say]=useState('');
 const [busy,wait]=useState(false),[recording,listen]=useState(false),[offline,warn]=useState(false);
 const [chat,update]=useState<Conversation>({turns:[],generation:''});
 const [edits,preview]=useState<Edit[]>([]),[menu,options]=useState<'info'|'fields'>();
 const [fields,list]=useState<string[]>([]);
 const [undo,keepUndo]=useState<(()=>void)|null>(null);
 const button=useRef<HTMLButtonElement>(null),input=useRef<HTMLTextAreaElement>(null),history=useRef<HTMLDivElement>(null);
 const position=useCovePosition(scope);
 const last=chat.turns.at(-1)?.id;
 const receipt=useRef<{id:string;question:string} | null>(null);
 useEffect(()=>{
  if(!open)return;
  const refresh=()=>{
   const labels=controls().map(f=>f.dataset.coveField!);
   list(prev=>JSON.stringify(prev)===JSON.stringify(labels)?prev:labels);
  };
  refresh();
  const observer=new MutationObserver(refresh);
  observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['data-cove-field','hidden','disabled']});
  return ()=>observer.disconnect();
 },[open,view]);
 useEffect(()=>{
  if(!open||!synced||busy)return;
  let disposed=false,pending=false;
  const controller=new AbortController();
  async function sync(){
   if(document.hidden||pending)return;
   pending=true;
   try{
    const res=await fetch(api,{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(12000)])});
    const data=await res.json();
    if(!res.ok||!Array.isArray(data.turns))throw Error();
    if(!disposed){update(data);warn(false)}
   }catch{if(!disposed)warn(true)}
   finally{pending=false}
  }
  void sync();
  const timer=window.setInterval(sync,15000);
  window.addEventListener('focus',sync);
  document.addEventListener('visibilitychange',sync);
  return ()=>{
   disposed=true;controller.abort();window.clearInterval(timer);
   window.removeEventListener('focus',sync);
   document.removeEventListener('visibilitychange',sync);
  };
 },[open,busy,synced]);
 useEffect(()=>{
  const log=history.current;
  if(log)log.scrollTop=menu?0:log.scrollHeight;
 },[last,message,open,menu,busy]);
 function close(){
  toggle(false);preview([]);options(undefined);say('');keepUndo(null);listen(false);
  button.current?.focus({preventScroll:true});
 }
 function apply(){
  const available=controls();
  preview([]);
  if(edits.some(e=>!available.includes(e.field)||e.field.value!==e.before))return say('The form changed. Check it and try again.');
  for(const {field,value} of edits){
   const select=field instanceof HTMLSelectElement;
   const setter=Object.getOwnPropertyDescriptor(select?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value')!.set!;
   flushSync(()=>{setter.call(field,value);field.dispatchEvent(new Event(select?'change':'input',{bubbles:true}))});
  }
  say(edits.every(e=>e.field.isConnected&&e.field.value===e.value)?'Draft updated. Review it before saving.':'Check the form. Some changes did not apply.');
 }
 async function ask(clear=false){
  const q=text.trim();
  if((!clear&&!q)||busy||recording)return;
  preview([]);options(undefined);say('');keepUndo(null);
  const page=Array.from(document.querySelectorAll<HTMLElement>('[data-cove-page-label]')).find(visible)?.dataset.covePageLabel||view;
  if(!clear&&/^(?:(?:please|can you)\s+)*(?:fill|set|change|enter|update)\b/i.test(q)){
   const fields=controls(),changes=plan(q.replace(/^.*?\b(?:fill|set|change|enter|update)\b\s*/i,''),fields);
   preview(changes);
   if(changes.length){write('');return say('Review changes')}
   if(fields.length)options('fields');
   return say(fields.length?'Pick a field and enter a value.':'Open a property, calculator or paper trade to fill a draft.');
  }
  if(!clear&&/\b(where|find|show|open)\b/i.test(q)&&/\b(houses|prospects|calculator|investments)\b/i.test(q)){
   write('');return say('Open Arbitrage → Houses & prospects. Choose Calculate assignment on a home to compare the buyer total with your seller contract and costs.');
  }
  const done=clear?null:onRequest?.(q);
  if(done){write('');keepUndo(()=>done.undo??null);return say(done.text)}
  wait(true);
  try{
   if(!clear&&receipt.current?.question!==q)receipt.current={id:crypto.randomUUID(),question:q};
   const op=clear?{action:'clear'}:{action:'ask',prompt:q,page,id:receipt.current?.id};
   const res=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...op,generation:chat.generation}),signal:AbortSignal.timeout(90000)});
   const result=await res.json();
   if(res.status===409)return say('The conversation changed or a reply is pending. Try again in a moment.');
   if(!res.ok||!Array.isArray(result.turns))throw Error();
   update(result);warn(false);receipt.current=null;
   if(!clear)write('');
  }catch{say(clear?'Couldn’t clear the conversation.':'Couldn’t get a reply. Your draft is here to retry.')}
  finally{wait(false)}
 }
 function draft(value:string){write(value);preview([]);say('');keepUndo(null)}
 return <div className={s.corner} onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape'){if(menu)options(undefined);else close()}}}>
 <button className={s.icon} style={position.icon} type="button" ref={button} aria-expanded={open} aria-label={'Ask '+name+' on this page'}
  title={'Open '+name+' · Drag or use arrow keys to move'} {...position.events}
  onClick={e=>{if(e.detail&&position.moved.current)return;if(open)close();else toggle(true)}}><CoveMark size={44} open={open} activity={busy?'working':recording?'listening':activity}/></button>
 {open&&<form style={position.panel} aria-label={'Ask '+name} onSubmit={e=>{e.preventDefault();void ask()}}>
 <header><strong>{name}</strong>
 <button type="button" aria-label="Conversation and privacy" aria-expanded={menu==='info'} onClick={()=>options(menu==='info'?undefined:'info')}><Icon name="more"/></button>
 <button type="button" onClick={close} aria-label="Close assistant"><Icon name="close" size={18}/></button></header>
 <div className={s.history} ref={history} role="log">
 {menu==='info'?<>
  <small>Voice uses online transcription. Review your words before sending. Questions include the page name and recent chat. Keep private details out. Typed field edits stay on this device.</small>
  {synced&&<small>Your last 12 exchanges sync across your devices for up to 7 days.</small>}
  {!!chat.turns.length&&<button type="button" disabled={busy||recording} onClick={()=>{if(window.confirm('Clear this conversation on all your devices?'))void ask(true)}}>Clear conversation</button>}
 </>:menu==='fields'?<><small>Fill a draft</small>
  {fields.map(label=><button key={label} type="button" onClick={()=>{draft('Set '+label.replace(/\s*(?:%|\(\$\))$/,'')+' to ');options(undefined);input.current?.focus()}}>{label}</button>)}
 </>:chat.turns.map(turn=><div key={turn.id}><p className={s.mine}>{turn.question}</p><p>{turn.answer}</p></div>)}
 {offline&&<small>Conversation sync paused. Retrying…</small>}
 {busy&&<small>Working…</small>}
 {message&&<div>{message}</div>}
 {undo&&<button type="button" onClick={()=>{undo();keepUndo(null);say('Put back.')}}>Undo</button>}
 {edits.map(e=><div key={e.label}>{e.label} → <b>{e.value}</b></div>)}
 {edits.length>0&&<button type="button" onClick={apply}>Apply fields</button>}
 </div>
 <div className={s.composer}>
 <textarea autoFocus ref={input} rows={2} readOnly={busy} spellCheck={false} aria-label="Message" placeholder={'Ask '+name} value={text} maxLength={3000}
  onChange={e=>draft(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void ask()}}}/>
 <footer>
 {!!fields.length&&!recording&&<button type="button" title="Fill a draft" aria-label="Fill a draft" aria-expanded={menu==='fields'} disabled={busy} onClick={()=>options(menu==='fields'?undefined:'fields')}><Icon name="plus"/></button>}
 <VoiceDictation compact onLevel={setCoveLevel} disabled={busy||text.length>=3000} onActiveChange={listen} onText={words=>{
   const next=[text.trimEnd(),words].filter(Boolean).join(' ');
   draft(next.slice(0,3000));if(next.length>3000)say('Message trimmed to 3,000 characters. Review before sending.');
   input.current?.focus();
 }}/>
 <button type="submit" aria-label="Send" disabled={busy||recording||!text.trim()}><Icon name="sendUp"/></button>
 </footer>
 </div>
 </form>}
 </div>
}
