'use client';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import styles from './CarrierDocumentStudio.module.css';
import {FACT_LABELS,MISSING,agencyMissing,combineFacts,documentFileName,draftStatement,helpfulLinks,matchLead,missingFacts,renderStatementPdf,unresolved,type CarrierPage,type CrmLead,type DocumentRequest,type FactKey,type Facts,type StatementDocument} from '../lib/carrier-documents';
import type {WorkspaceProfile} from '../lib/workspace-profile';

type Upload={index:number;label:string;accepts?:string;disabled?:boolean};
type LivePage=CarrierPage;
type CarrierBridge={readCarrier?:()=>Promise<LivePage>;visitCarrier?:(href:string)=>Promise<LivePage>;attachToCarrier?:(file:{name:string;base64:string},index:number)=>Promise<{attached:boolean;name:string}>};
type BedrockBridge={save:(input:{customer:string;name:string;base64:string;carrier:string;kind:string})=>Promise<{path:string;folder:string}>;reveal:(file:string)=>Promise<unknown>};
export type StudioLead=CrmLead&{email?:string;emailConsent?:boolean;emailOptOut?:boolean};
type Confirm={kind:'visit';href:string;text:string}|{kind:'attach';upload:Upload}|null;

function desktop(){if(typeof window==='undefined')return {};const value=(window as unknown as {pacificaDesktop?:{connectedBrowser?:CarrierBridge;bedrock?:BedrockBridge}}).pacificaDesktop;return {carrier:value?.connectedBrowser,bedrock:value?.bedrock}}
function base64(bytes:Uint8Array){let text='';for(let index=0;index<bytes.length;index+=0x8000)text+=String.fromCharCode(...bytes.subarray(index,index+0x8000));return btoa(text)}
const sourceLabel={'carrier-page':'Carrier page',crm:'Pacifica client',request:'Your request',owner:'You',missing:'Not found'} as const;
const host=(value:string)=>{try{return new URL(value).hostname.replace(/^www\./,'')}catch{return ''}};

export default function CarrierDocumentStudio({request,leads,profile,pageContexts,pagesOpen,onOpenPages,onClose,onOpenLead}:{request:DocumentRequest;leads:StudioLead[];profile:WorkspaceProfile;pageContexts:CarrierPage[];pagesOpen:boolean;onOpenPages?:()=>void;onClose:()=>void;onOpenLead?:(id:number)=>void}){
 const bridges=useMemo(()=>desktop(),[]);
 const alive=useRef(true);
 const [carrierPages,setCarrierPages]=useState<LivePage[]>([]),[reading,setReading]=useState(false),[readNote,setReadNote]=useState('');
 const [chosenLead,setChosenLead]=useState<number|null>(null);
 const [doc,setDoc]=useState<StatementDocument|null>(null),[polish,setPolish]=useState<'idle'|'working'|'done'|'kept'>('idle'),[polishNote,setPolishNote]=useState('');
 const [busy,setBusy]=useState(''),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const [confirm,setConfirm]=useState<Confirm>(null);
 const [saved,setSaved]=useState<{client?:string;bedrock?:string;carrier?:string;email?:string}>({});
 const [emailOpen,setEmailOpen]=useState(false),[emailSubject,setEmailSubject]=useState(''),[emailText,setEmailText]=useState('');
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);

 // Reads the active carrier tab (Quoter) or, if none, the site open in Pages. Read-only, on this PC.
 const read=useCallback(async()=>{
  if(!bridges.carrier?.readCarrier){setReadNote(pageContexts.length?'Using the carrier page you added.':'Open the carrier in the Pacifica desktop app to read it automatically.');return}
  setReading(true);setReadNote('');
  try{const page=await bridges.carrier.readCarrier();if(alive.current){setCarrierPages(list=>[...list.filter(item=>item.url!==page.url),page].slice(-6));setReadNote(`Read ${host(page.url)||'the carrier page'}.`)}}
  catch(problem){if(alive.current)setReadNote(problem instanceof Error?problem.message:'The carrier page could not be read.')}
  finally{if(alive.current)setReading(false)}
 // pagesOpen: opening Pages makes a new page available, so read again.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[bridges,pagesOpen,pageContexts.length]);
 useEffect(()=>{void read()},[read]);

 // Every carrier page read in this document counts; the most recent page wins when two disagree.
 const live=carrierPages.at(-1)||null;
 const pages=useMemo(()=>[...pageContexts,...carrierPages],[pageContexts,carrierPages]);
 const pageOnly=useMemo(()=>combineFacts({pages,request}),[pages,request]);
 const autoLead=useMemo(()=>matchLead(pageOnly,leads),[pageOnly,leads]);
 const lead=leads.find(item=>item.id===(chosenLead??autoLead?.id))||null;
 const facts:Facts=useMemo(()=>combineFacts({pages,request,lead}),[pages,request,lead]);
 const missing=missingFacts(facts,request);
 const agencyGaps=request.includeContact?agencyMissing(profile):[];
 const links=helpfulLinks(live,missing);

 // Rebuild from the latest facts. The owner's edits and removals always win over new carrier details.
 const edits=useRef({paragraphs:new Set<number>(),removed:new Set<string>(),recipient:false,signer:false});
 useEffect(()=>{setDoc(previous=>{
  const next=draftStatement({request,facts,profile});if(!previous)return next;const mine=edits.current;
  return {...next,recipient:mine.recipient?previous.recipient:next.recipient,signer:mine.signer?previous.signer:next.signer,
   paragraphs:next.paragraphs.map((item,index)=>mine.paragraphs.has(index)||index===1?previous.paragraphs[index]??item:item),
   references:next.references.filter(item=>!mine.removed.has(item.key)).map(item=>{const old=previous.references.find(entry=>entry.key===item.key);return old?.source==='owner'?old:item})};
 })},[request,facts,profile]);
 useEffect(()=>{
  if(!request.explanation)return;let cancelled=false;setPolish('working');
  void fetch('/api/ai/documents',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({explanation:request.explanation,carrier:facts.carrier?.value||request.carrierHint,policyType:facts.policyType?.value||request.policyTypeHint,kind:request.kind})})
   .then(async response=>{const data=await response.json().catch(()=>({})) as {paragraph?:string;mode?:string;notice?:string};if(cancelled||!alive.current)return;
    if(response.ok&&data.paragraph&&data.mode==='ai'){setDoc(previous=>previous&&!edits.current.paragraphs.has(1)?{...previous,paragraphs:previous.paragraphs.map((item,index)=>index===1?data.paragraph!:item)}:previous);setPolish('done')}
    else{setPolish('kept');setPolishNote(data.notice||'')}})
   .catch(()=>{if(!cancelled&&alive.current)setPolish('kept')});
  return()=>{cancelled=true};
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[request]);

 const open=doc?unresolved(doc):[];
 const fileName=doc?documentFileName(doc):'';
 const pdf=useCallback(()=>{if(!doc)throw Error('Draft not ready.');return renderStatementPdf(doc,{name:profile.businessName||''})},[doc,profile.businessName]);
 async function work(name:string,task:()=>Promise<void>){if(busy)return;setBusy(name);setError('');setNotice('');try{await task()}catch(problem){if(alive.current)setError(problem instanceof Error?problem.message:'That did not finish. Try again.')}finally{if(alive.current)setBusy('')}}
 function download(){void work('download',async()=>{const bytes=pdf();const blob=new Blob([bytes as BlobPart],{type:'application/pdf'});const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download=fileName;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);setNotice(`Downloaded ${fileName}.`)})}
 function saveClient(){if(!lead)return;void work('client',async()=>{const response=await fetch('/api/crm/documents',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({leadId:lead.id,name:fileName,base64:base64(pdf()),carrier:facts.carrier?.value||'',kind:request.kind})});const data=await response.json().catch(()=>({})) as {error?:string};if(!response.ok)throw Error(data.error||'The document could not be saved to the client.');setSaved(value=>({...value,client:lead.name}));setNotice(`Saved to ${lead.name}’s profile.`)})}
 function saveBedrock(){if(!bridges.bedrock||!doc)return;void work('bedrock',async()=>{const result=await bridges.bedrock!.save({customer:facts.customerName?.value||'Unassigned',name:fileName,base64:base64(pdf()),carrier:facts.carrier?.value||'',kind:request.kind});setSaved(value=>({...value,bedrock:result.path}));setNotice('Saved to Bedrock on this PC.')})}
 function attach(upload:Upload){if(!bridges.carrier?.attachToCarrier)return;void work('attach',async()=>{const result=await bridges.carrier!.attachToCarrier!({name:fileName,base64:base64(pdf())},upload.index);setConfirm(null);setSaved(value=>({...value,carrier:host(live?.url||'')}));setNotice(`${result.name} is in the “${upload.label}” upload field. Review it and submit on the carrier page.`)})}
 function visit(href:string){if(!bridges.carrier?.visitCarrier)return;void work('visit',async()=>{const page=await bridges.carrier!.visitCarrier!(href);setConfirm(null);setCarrierPages(list=>[...list.filter(item=>item.url!==page.url),page].slice(-6));setReadNote(`Read ${host(page.url)}.`)})}
 function sendEmail(){if(!lead?.email)return;void work('email',async()=>{
  const form=new FormData();form.append('channel','email');form.append('file',new File([pdf() as BlobPart],fileName,{type:'application/pdf'}));
  const upload=await fetch('/api/message-media',{method:'POST',credentials:'same-origin',body:form});const media=await upload.json().catch(()=>({})) as {attachment?:{url:string;name:string;type:string};error?:string};if(!upload.ok||!media.attachment)throw Error(media.error||'The PDF could not be attached.');
  const response=await fetch('/api/email/messages',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({to:lead.email,subject:emailSubject,text:emailText,leadId:lead.id,sendMode:'manual',idempotencyKey:`doxa-document-${lead.id}-${fileName}`.slice(0,190),attachments:[{path:media.attachment.url,filename:fileName,contentType:'application/pdf'}]})});
  const data=await response.json().catch(()=>({})) as {error?:string};if(!response.ok)throw Error(data.error||'The email was not sent.');setSaved(value=>({...value,email:lead.email}));setEmailOpen(false);setNotice(`Emailed to ${lead.email}.`)})}

 function setReference(index:number,value:string){setDoc(previous=>previous?{...previous,references:previous.references.map((item,i)=>i===index?{...item,value,source:'owner'}:item)}:previous)}
 function removeReference(index:number){setDoc(previous=>{if(!previous)return previous;const key=previous.references[index]?.key;if(key)edits.current.removed.add(key);return {...previous,references:previous.references.filter((_,i)=>i!==index)}})}
 function setParagraph(index:number,value:string){edits.current.paragraphs.add(index);setDoc(previous=>previous?{...previous,paragraphs:previous.paragraphs.map((item,i)=>i===index?value:item)}:previous)}
 function setSigner(value:string){edits.current.signer=true;setDoc(previous=>previous?{...previous,signer:value.split('\n')}:previous)}

 if(!doc)return null;
 const blocked=open.length>0;
 const carrierHost=host(live?.url||'');
 const factRows=(['carrier','customerName','propertyAddress','applicationNumber','policyNumber','accountNumber','policyType'] as FactKey[]).filter(key=>facts[key]||missing.includes(key));
 return <section className={styles.studio} aria-label="Carrier document">
  <header className={styles.head}><div><span>Doxa document</span><h2>{doc.title}</h2></div><button type="button" className={styles.close} aria-label="Close document" onClick={onClose}>×</button></header>

  <div className={styles.context} aria-label="What Doxa found">
   <dl>{factRows.map(key=><div key={key} data-state={facts[key]?'found':'missing'}><dt>{FACT_LABELS[key]}</dt><dd>{facts[key]?.value||'Not found'}<small>{facts[key]?sourceLabel[facts[key]!.source]:'Fill it in below'}</small></dd></div>)}</dl>
   <p className={styles.note} role="status">{reading?'Reading the carrier page…':readNote}</p>
   <div className={styles.row}>
    {bridges.carrier?.readCarrier&&<button type="button" disabled={reading||Boolean(busy)} onClick={()=>void read()}>Read carrier page</button>}{bridges.carrier?.readCarrier&&!carrierPages.length&&!pagesOpen&&onOpenPages&&<button type="button" onClick={onOpenPages}>Open a site in Pages</button>}
    {links.map(link=><button type="button" key={link.href} disabled={Boolean(busy)} onClick={()=>setConfirm({kind:'visit',href:link.href,text:link.text})}>Look on “{link.text}”</button>)}
    <label className={styles.client}>Client<select value={lead?.id??''} onChange={event=>setChosenLead(event.target.value?Number(event.target.value):null)}><option value="">{autoLead?'None':'Choose a client'}</option>{leads.filter(item=>!item.deletedAt).slice(0,500).map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    {lead&&onOpenLead&&<button type="button" onClick={()=>onOpenLead(lead.id)}>Open {lead.name.split(' ')[0]}</button>}
   </div>
   {agencyGaps.length>0&&<p className={styles.warn}>Your Pacifica profile is missing {agencyGaps.map(key=>({agentName:'your name',businessName:'agency name',callbackNumber:'phone number',replyToEmail:'reply email'})[key]).join(', ')}. Add it in Settings or type it in the signature below.</p>}
  </div>

  {confirm&&<div className={styles.confirm} role="alertdialog" aria-label="Confirm carrier action">
   {confirm.kind==='visit'?<><p>Open “{confirm.text}” on {carrierHost} and read it? If the current carrier page has unsaved changes, they may be lost.</p><div className={styles.row}><button type="button" className={styles.primary} disabled={Boolean(busy)} onClick={()=>visit(confirm.href)}>Open and read</button><button type="button" onClick={()=>setConfirm(null)}>Cancel</button></div></>
   :<><p>Put <b>{fileName}</b> into the “{confirm.upload.label}” upload field on {carrierHost}? Doxa doesn’t press submit. You review and submit it on the carrier page.</p><div className={styles.row}><button type="button" className={styles.primary} disabled={Boolean(busy)} onClick={()=>attach(confirm.upload)}>Attach to {carrierHost}</button><button type="button" onClick={()=>setConfirm(null)}>Cancel</button></div></>}
  </div>}

  <article className={styles.paper} aria-label="Editable preview">
   <p className={styles.date}>{doc.date}</p>
   <input className={styles.recipient} aria-label="Recipient" value={doc.recipient} onChange={event=>{edits.current.recipient=true;setDoc({...doc,recipient:event.target.value})}}/>
   <h3>{doc.title}</h3>
   <div className={styles.refs}>{doc.references.map((item,index)=><div key={item.key+index} data-missing={/\[Missing:/.test(item.value)||undefined}><span>{item.label}</span><input aria-label={item.label} value={item.value} onFocus={event=>{if(event.target.value===MISSING(item.label))event.target.select()}} onChange={event=>setReference(index,event.target.value)}/><button type="button" aria-label={`Remove ${item.label}`} onClick={()=>removeReference(index)}>×</button></div>)}</div>
   {doc.paragraphs.map((paragraph,index)=><textarea key={index} aria-label={index===1?'Explanation':`Paragraph ${index+1}`} data-missing={/\[Missing:/.test(paragraph)||undefined} value={paragraph} rows={Math.max(2,Math.ceil(paragraph.length/86))} onChange={event=>setParagraph(index,event.target.value)}/>)}
   <p>{doc.closing}</p>
   <textarea aria-label="Signature" className={styles.signer} value={doc.signer.join('\n')} rows={Math.max(2,doc.signer.length)} onChange={event=>setSigner(event.target.value)}/>
  </article>
  <p className={styles.note}>{polish==='working'?'Polishing your wording…':polish==='done'?'Wording polished. Only the facts you gave were kept.':polishNote}</p>

  {blocked&&<p className={styles.warn} role="status">Before the PDF: fill in or remove {open.join(', ')}. Doxa doesn’t guess these.</p>}
  {(notice||error)&&<p className={error?styles.error:styles.done} role={error?'alert':'status'}>{error||notice}</p>}
  <footer className={styles.actions}>
   <button type="button" className={styles.primary} disabled={blocked||Boolean(busy)} onClick={download}>{busy==='download'?'Making PDF…':'Download PDF'}</button>
   <button type="button" disabled={blocked||!lead||Boolean(busy)||Boolean(saved.client)} title={lead?undefined:'Choose the client first'} onClick={saveClient}>{saved.client?'Saved to client':busy==='client'?'Saving…':lead?`Save to ${lead.name.split(' ')[0]}’s profile`:'Save to client'}</button>
   {bridges.bedrock&&<button type="button" disabled={blocked||Boolean(busy)||Boolean(saved.bedrock)} onClick={saveBedrock}>{saved.bedrock?'Saved to Bedrock':busy==='bedrock'?'Saving…':'Save to Bedrock'}</button>}
   {saved.bedrock&&bridges.bedrock&&<button type="button" onClick={()=>void bridges.bedrock!.reveal(saved.bedrock!)}>Show in folder</button>}
   {bridges.carrier?.attachToCarrier&&(live?.uploads||[]).filter(item=>!item.disabled).slice(0,3).map(upload=><button type="button" key={upload.index} disabled={blocked||Boolean(busy)} onClick={()=>setConfirm({kind:'attach',upload})}>Attach to “{upload.label}”…</button>)}
   {lead?.email&&<button type="button" disabled={blocked||Boolean(busy)} aria-expanded={emailOpen} onClick={()=>{setEmailOpen(value=>!value);setEmailSubject(value=>value||`${doc.title} - ${facts.carrier?.value||''}`.replace(/ - $/,''));setEmailText(value=>value||`Hi ${lead.name.split(' ')[0]},\n\nAttached is the ${doc.title.toLowerCase()} for ${facts.carrier?.value||'your carrier'}. Please review it and let me know if anything should change.\n\n${profile.agentName||''}`.trim())}}>Email…</button>}
  </footer>
  {emailOpen&&lead?.email&&<div className={styles.email} aria-label="Email the document">
   <p>To <b>{lead.email}</b> with {fileName} attached. Nothing sends until you press Send email.</p>
   <input aria-label="Email subject" value={emailSubject} onChange={event=>setEmailSubject(event.target.value)}/>
   <textarea aria-label="Email message" rows={5} value={emailText} onChange={event=>setEmailText(event.target.value)}/>
   <div className={styles.row}><button type="button" className={styles.primary} disabled={!emailSubject.trim()||!emailText.trim()||Boolean(busy)} onClick={sendEmail}>{busy==='email'?'Sending…':'Send email'}</button><button type="button" onClick={()=>setEmailOpen(false)}>Cancel</button></div>
  </div>}
 </section>;
}
