import {useEffect,useState} from 'react';

export default function DailyResearch({brief,automatic,save,disabled}:{brief:string;automatic:boolean;save:(next:boolean)=>void;disabled:boolean}){
 const [answer,set]=useState(''),[phase,status]=useState<'idle'|'busy'|'error'|'done'>('idle');
 const [run,request]=useState(automatic?1:0);
 useEffect(()=>{
  if(!run)return;
  const controller=new AbortController();
  async function review(){
   status('busy');
   try{
    const reply=await fetch('/api/ai/studio?area=properties',{method:'POST',headers:{'Content-Type':'application/json'},
     body:JSON.stringify({action:'ask',prompt:brief}),signal:AbortSignal.any([controller.signal,AbortSignal.timeout(45000)])});
    const data=await reply.json();
    if(!reply.ok||!data.answer)throw Error();
    if(!controller.signal.aborted){set(data.answer);status('done')}
   }catch{if(!controller.signal.aborted)status('error')}
  }
  const timer=setTimeout(()=>void review(),100);
  return ()=>{clearTimeout(timer);controller.abort()};
 },[brief,run]);
 return <div>
  {phase!=='done'&&<button disabled={disabled||phase==='busy'} onClick={()=>request(n=>n+1)}>{phase==='busy'?'Reviewing…':phase==='error'?'Retry Cove review':'Prioritize with Cove'}</button>}
  <details>
   <summary>Daily AI review{automatic?' · On':''}</summary>
   <small>Uses your configured AI account when this list opens or changes. Only property type, timing, price availability and investor counts are shared. Usage charges may apply.</small>
   <label><input type="checkbox" disabled={disabled} checked={automatic} onChange={e=>save(e.target.checked)}/>Review new lists automatically</label>
  </details>
  {phase==='error'&&<small role="status">Cove couldn’t rank this list. The source records are still available.</small>}
  {answer&&<div role="status"><h3>Research order · Cove</h3><p style={{whiteSpace:'pre-wrap'}}>{answer}</p></div>}
 </div>;
}