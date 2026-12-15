'use client';
import {useState,useEffect,type FormEvent} from 'react';
import {cents,money,totals,reminder,type Statement,type BillingAction} from '../lib/client-balances';
import type {ClientRecord} from '../lib/client-portfolio';
import type {WorkspaceProfile} from '../lib/workspace-profile';
type Person=ClientRecord & {importedAt?:string;emailOptOut?:boolean;doNotCall?:boolean};
type Action='fee'|'payment'|'plan'|'branding'|'Letter'|'Email'|'Text'|'void';
const date=(s:string)=>new Date(s.length===10?s+'T12:00:00':s).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});

export function printPage(title:string,body:string,logo=''){
 const page=window.open('','_blank');
 if(!page)return false;
 page.opener=null;
 const doc=page.document;
 doc.title=title;
 doc.body.style.cssText='margin:12mm auto;padding:0 9mm;max-width:175mm;color:#111;white-space:pre-wrap;overflow-wrap:anywhere;font:12pt/1.55 Arial';
 if(logo){
  const img=doc.createElement('img');img.src=logo;img.style.cssText='display:block;max-height:23mm;max-width:54mm;margin-bottom:8mm';doc.body.append(img);
 }
 doc.body.append(doc.createTextNode(body));
 void Promise.all(Array.from(doc.images).map(img=>img.decode().catch(()=>{}))).then(()=>{page.focus();page.print()});
 return true;
}
async function logo(file:File):Promise<string>{
 if(file.size>98000||!['image/png','image/jpeg'].includes(file.type))throw Error('Choose a PNG or JPEG up to 98 KB.');
 return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result));r.onerror=()=>reject(Error('Unable to read logo.'));r.readAsDataURL(file)});
}
export function useStatement(workspace:string|undefined,lead:Person){
 const [state,set]=useState<Statement>(),[error,fail]=useState(''),[busy,wait]=useState(false);
 const id=lead.id,stamp=lead.importedAt||'';
 const url='/api/crm/balances?client='+id;
 useEffect(()=>{
  if(!workspace)return;
  const abort=new AbortController();
  void fetch(url,{cache:'no-store',signal:abort.signal,headers:{'x-pacifica-workspace':workspace,'x-contact-stamp':encodeURIComponent(stamp)}})
   .then(async r=>{const data=await r.json();if(!abort.signal.aborted){if(!r.ok||!data.ledger)fail(data.error||'Balance unavailable.');else set(data)}})
   .catch(()=>{if(!abort.signal.aborted)fail('Balance unavailable. Reopen this client to retry.')});
  return ()=>abort.abort();
 },[workspace,url,stamp]);
 async function save(change:BillingAction){
  if(!workspace||!state||busy)return false;
  wait(true);fail('');
  try{
   const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json','x-pacifica-workspace':workspace,'x-contact-stamp':encodeURIComponent(stamp)},body:JSON.stringify({change,revision:state.revision})});
   const data=await r.json();
   if(!r.ok||!data.ledger){if(r.status!==400)set(undefined);fail(data.error||'Reopen the record to check the balance.');return false}
   set(data);return true;
  }catch{set(undefined);fail('Save unconfirmed. Reopen the record to check the balance.');return false}
  finally{wait(false)}
 }
 return {state,busy,error,save};
}
export function ClientBalance({model,lead,profile}:{model:ReturnType<typeof useStatement>;lead:Person;profile:WorkspaceProfile}){
 const {state,error,save,busy}=model;
 const [action,edit]=useState<Action>(),[draft,write]=useState(''),[issue,warn]=useState(''),[target,pick]=useState('');
 if(!state)return <div className="case-record" role="status">{error||'Loading balance…'}</div>;
 const {ledger,branding}=state;
 const {fees,paid,balance,next}=totals(ledger);
 const office=profile.businessName||'our office';
 function start(a?:Action){
  warn('');edit(a);
  if(state&&a&&['Letter','Email','Text'].includes(a)){
   const head=a==='Letter'?[[profile.businessName,profile.businessAddress,profile.callbackNumber].filter(Boolean).join('\n'),date(new Date().toISOString()),lead.name].filter(Boolean).join('\n\n')+'\n\n':'';
   write(head+reminder(lead.name,office,state,a!=='Text'));
  }
 }
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();warn('');
  const form=new FormData(e.currentTarget),get=(k:string)=>String(form.get(k)||'').trim();
  try{
   let change:BillingAction;
   if(action==='branding'){
    const file=form.get('logo');
    change={action,branding:{recipient:get('recipient'),link:get('link'),logo:file instanceof File&&file.size?await logo(file):get('remove')?'':branding.logo}};
   }else if(action==='plan')change={action,monthly:cents(get('amount')),first:get('first')};
   else if(action==='void')change={action,id:target};
   else if(action==='fee'||action==='payment')change={action:'entry',kind:action,amount:cents(get('amount')),description:get('description')};
   else return;
   if(await save(change))start();
  }catch(e){warn(e instanceof Error?e.message:'Check this entry.')}
 }
 const draftMode=action==='Letter'||action==='Email'||action==='Text';
 const entry=ledger.entries.find(e=>e.id===target);
 const email=lead.email&&!lead.emailOptOut&&/^[^\s@?,;]+@[^\s@?,;]+$/.test(lead.email);
 const phone=lead.phone?.replace(/[^0-9+]/g,'');
 const text=phone&&lead.smsConsent===true&&!lead.doNotCall&&!lead.smsOptOut;
 return <div className="case-record balance-record">
  <div className="case-group">
   <div className="case-line"><span><small>Office fees outstanding</small><strong>{money(balance)}</strong></span><button disabled={busy} onClick={()=>start('branding')}>Payment details</button></div>
   <div className="case-line"><span>Fees {money(fees)}</span><span>Paid {money(paid)}</span></div>
   {next&&<div className="case-line"><b>Next · {date(next.day)}</b><b>{money(next.amount)}</b></div>}
   {!action&&<div className="case-line fee-actions"><button onClick={()=>start('fee')}>Add fee</button>{balance>0&&<><button onClick={()=>start('payment')}>Record payment</button><button onClick={()=>start('plan')}>{ledger.plan?'Edit plan':'Monthly plan'}</button></>}</div>}
  </div>
  {(error||issue)&&<p role="alert">{issue||error}</p>}
  {action&&!draftMode&&<form className="case-editor" key={action} onSubmit={submit}>
   <b>{{fee:'Add office fee',payment:'Record payment received',plan:'Monthly installments',branding:'Office payment details',void:'Void entry'}[action]}</b>
   {action==='branding'?<>
    <label>Zelle recipient or instructions<input name="recipient" maxLength={140} defaultValue={branding.recipient}/></label>
    <label>Zelle link (optional)<input type="url" name="link" defaultValue={branding.link}/></label>
    <label>Office logo for letters · PNG or JPEG, up to 98 KB<input name="logo" type="file" accept="image/jpeg,image/png"/></label>
    {branding.logo&&<label><input name="remove" type="checkbox"/> Remove saved logo</label>}
    <small>Applies to all clients in this workspace. Verify the recipient with your bank before sharing.</small>
   </>:action==='void'?<p>Void {entry?.description} · {money(entry?.amount||0)}? The original stays in the history.</p>:<>
    <label>{action==='plan'?'Monthly amount':'Amount'} ($)<input name="amount" type="number" min="0.01" step="0.01" required/></label>
    {action==='plan'?<><label>First unpaid due date<input name="first" type="date" required/></label><small>Starts from today’s remaining balance. No automatic debits or messages.</small>
     {ledger.plan&&<button type="button" disabled={busy} onClick={async()=>{if(await save({action:'end'}))start()}}>End plan</button>}</>:
     <label>{action==='fee'?'Service':'Payment method or reference'}<input name="description" required maxLength={100}/></label>}
    {action==='payment'&&<label><input type="checkbox" required/> I verified receipt of this payment.</label>}
   </>}
   <div className="case-line"><button type="button" disabled={busy} onClick={()=>start()}>Cancel</button><button className="case-save" disabled={busy}>{busy?'Saving…':action==='void'?'Confirm void':'Save'}</button></div>
  </form>}
  {balance>0&&(!action||draftMode)&&<div className="case-group">
   <b>Payment reminder</b>
   <div className="case-line">{(['Text','Email','Letter'] as const).map(a=><button key={a} onClick={()=>start(a)}>{a} draft</button>)}</div>
   {draftMode&&<><textarea aria-label="Reminder draft" rows={9} value={draft} onChange={e=>write(e.target.value)}/>
    <div className="case-line fee-actions"><button onClick={()=>start()}>Close</button>
    {action==='Letter'?<button onClick={()=>{if(!printPage('Office statement',draft,branding.logo))warn('Allow the print window and try again.')}}>Print letter</button>:
     action==='Text'?text?<a href={'sms:'+phone+'?body='+encodeURIComponent(draft)}>Open texting app</a>:<small>Check phone and SMS consent.</small>:
     email?<a href={'mailto:'+encodeURIComponent(lead.email||'').replace('%40','@')+'?subject=Office%20statement&body='+encodeURIComponent(draft)}>Open email app</a>:<small>Check email and contact preferences.</small>}</div>
   </>}
  </div>}
  <div className="case-group"><b>History</b>{!ledger.entries.length&&<small>Add a fee to start tracking this account.</small>}
   {ledger.entries.map(e=><div className="case-row" key={e.id}><span><b>{e.description}</b><small>{date(e.at)} · {e.kind}{e.voided?' · voided':''}</small></span>
    <b>{e.kind==='payment'?'−':''}{money(e.amount)}</b>{!e.voided&&!action&&<button disabled={busy} onClick={()=>{pick(e.id);start('void')}}>Void</button>}</div>)}
  </div>
 </div>
}
