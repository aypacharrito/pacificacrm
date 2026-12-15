import {createHash,randomUUID} from 'node:crypto';
import {isSealedWorkspace,openWorkspaceRecord,sealWorkspaceRecord,workspaceEncryptionKey} from './workspace-crypto';
import {caseTypes,stages,checkResults,fileKinds,fileLimit,type CaseBook,type ClientCase,type CaseAction} from './client-cases';

import {taxTypes,taxFiles,taxStages,taxWorksheet,supportedYears} from './tax-preparation';
type Send=(command:(string|number)[])=>Promise<unknown>;
type Contact={id:number;importedAt?:string;deletedAt?:string};
type Command={leadId:number;stamp:string;caseId:string;revision:string;change:CaseAction};
export class CaseError extends Error{
 constructor(message:string,readonly status=400){super(message)}
}
function text(v:unknown,max=120){
 if(typeof v!=='string'||!v.trim()||v.trim().length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v))throw new CaseError('Check the required fields and length.');
 return v.trim();
}
function option<T extends string>(items:readonly T[],value:string):T{
 const match=items.find(item=>item===value);
 if(!match)throw new CaseError('Choose a listed option.');
 return match;
}
function fileType(buf:Buffer){
 if(buf.subarray(0,5).toString()==='%PDF-')return 'application/pdf';
 if(buf.subarray(0,8).toString('hex')==='89504e470d0a1a0a')return 'image/png';
 if(buf.subarray(0,3).toString('hex')==='ffd8ff')return 'image/jpeg';
 throw new CaseError('Choose a PDF, PNG or JPEG scan.');
}
function digest(data:Buffer){return createHash('sha256').update(data).digest('hex')}
const compareAndSet=`
 local current=redis.call('GET',KEYS[1])
 if (current or '')~=ARGV[1] then return 0 end
 if #KEYS==2 then redis.call('SET',KEYS[2],ARGV[3]) end
 redis.call('SET',KEYS[1],ARGV[2])
 return 1`;

// The record and every original are independently sealed. No case content enters
// the general leads array, exports, model context, provider calendar or SMS queue.
export async function caseStore(actor:{workspace:string;member:string;role:string;industry:string},contacts:Contact[],send:Send){
 const {workspace,member,role,industry}=actor;
 if(!workspace||member!==workspace||role!=='owner'||!['legal','tax'].includes(industry))throw new CaseError('Workspace owner access required.',403);
 const encryption=workspaceEncryptionKey();
 if(!encryption)throw new CaseError('Encrypted case storage is not configured.',503);
 const tax=industry==='tax';
 const key=(tax?'pacifica:returns:v1:':'pacifica:cases:v1:')+workspace;
 const live=new Map<number,string>();
 for(const contact of contacts){
  if(!contact||contact.deletedAt||!Number.isSafeInteger(contact.id))continue;
  if(live.has(contact.id))throw new CaseError('Resolve duplicate contact IDs before opening files.',409);
  live.set(contact.id,contact.importedAt||'');
 }
 const raw=await send(['GET',key]);
 if(raw!==null&&(typeof raw!=='string'||!isSealedWorkspace(raw)))throw new CaseError('Case storage needs review.',503);
 const book:CaseBook=typeof raw==='string'?JSON.parse(openWorkspaceRecord(raw,key,encryption)):{revision:'0',cases:[]};
 const visible=(b:CaseBook)=>({revision:b.revision,cases:b.cases.filter(m=>live.get(m.leadId)===m.contactStamp)});
 const fileKey=(m:ClientCase,id:string)=>key+':'+m.leadId+':'+m.id+':'+id;
 return {
  read:()=>visible(book),
  async file(caseId:string,id:string){
   const m=visible(book).cases.find(v=>v.id===caseId);
   const f=m?.files.find(v=>v.id===id);
   if(!m||!f)throw new CaseError('File unavailable.',404);
   const address=fileKey(m,id);
   const source=await send(['GET',address]);
   if(typeof source!=='string'||!isSealedWorkspace(source))throw new CaseError('Original unavailable.',503);
   const content=Buffer.from(openWorkspaceRecord(source,address,encryption),'base64');
   if(digest(content)!==f.sha256)throw new CaseError('File integrity check failed.',503);
   return {content,type:f.type};
  },
  async apply(cmd:Command){
   if(!cmd||!cmd.change||!live.has(cmd.leadId)||live.get(cmd.leadId)!==cmd.stamp)throw new CaseError('Save the client first, then reopen their record.',409);
   if(cmd.revision!==book.revision)throw new CaseError('Another change was saved. Refresh the record before retrying.',409);
   const change=cmd.change,now=new Date().toISOString(),next=structuredClone(book);
   let address='',payload='';
   if(change.action==='create'){
    if(!cmd.stamp)throw new CaseError('This contact has no creation date. Confirm its identity before adding a case.',409);
    if(tax&&!supportedYears.includes(change.year||0))throw new CaseError('Select the tax year.');
    const title=tax?change.year+' · Form 1040':text(change.title);
    if(next.cases.some(m=>m.leadId===cmd.leadId&&m.contactStamp===cmd.stamp&&m.title.toLowerCase()===title.toLowerCase()))throw new CaseError('Choose a distinct case name.');
    next.cases.unshift({id:randomUUID(),leadId:cmd.leadId,contactStamp:cmd.stamp,title,type:option(tax?taxTypes:caseTypes,change.type),...(tax?{year:change.year}:{}),owner:text(change.owner,80),stage:'Intake',created:now,updated:now,files:[],tasks:[],hearings:[],checks:[],notes:[]});
   }else{
    const m=next.cases.find(x=>x.id===cmd.caseId&&x.leadId===cmd.leadId&&x.contactStamp===cmd.stamp);
    if(!m)throw new CaseError('Case unavailable.',404);
    m.updated=now;
    if(tax&&(change.action==='check'||change.action==='hearing'))throw new CaseError('Unavailable for tax returns.');
    switch(change.action){
     case 'tax':{
      const d=change.draft;
      if(!tax||!m.year||m.files.some(f=>f.kind==='1099')||!d||d.confirmed!==true||!taxWorksheet(m.year,d,m.files.filter(f=>f.kind==='W-2').map(f=>f.id)))throw new CaseError('Review the worksheet scope and every W-2. No calculation saved.');
      m.draft={filing:d.filing,confirmed:true,updated:now,w2:d.w2.map(({source,wages,withheld})=>({source,wages,withheld}))};
      m.notes.unshift({text:'Federal wage worksheet saved for review',at:now});
      break;
     }
     case 'stage':{
      const stage=option(tax?taxStages:stages,change.stage);
      if(tax&&stage.endsWith('externally')&&!m.files.some(f=>f.kind==='Filing receipt'))throw new CaseError('Attach the external filing receipt first.');
      if(stage!==m.stage)m.notes.unshift({at:now,text:m.stage+' → '+stage});
      m.stage=stage;break;
     }
     case 'file':{
      if(typeof change.bytes!=='string'||change.bytes.length>Math.ceil(fileLimit/3)*4)throw new CaseError('Each scan must be at most 2 MB.');
      const content=Buffer.from(change.bytes,'base64');
      if(content.length>fileLimit||content.toString('base64')!==change.bytes)throw new CaseError('Check the scan and its size.');
      const sha256=digest(content),type=fileType(content),id=randomUUID();
      if(m.files.some(f=>f.sha256===sha256))throw new CaseError('That exact file is already here.');
      const name=text(change.name,180);
      if(/[\\/\r\n]/.test(name))throw new CaseError('Invalid file name.');
      m.files.unshift({id,name,kind:option(tax?taxFiles:fileKinds,change.kind),size:content.length,type,sha256,added:now});
      if(tax&&m.draft)m.draft.confirmed=false;
      address=fileKey(m,id);payload=sealWorkspaceRecord(change.bytes,address,encryption);break;
     }
     case 'task':{
      const day=change.day;
      if(typeof day!=='string'||(day&&(!/^\d{4}-\d\d-\d\d$/.test(day)||!Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day)))throw new CaseError('Choose a valid task date.');
      m.tasks.unshift({id:randomUUID(),title:text(change.title),day,owner:text(change.owner,80),created:now});break;
     }
     case 'resolve':{
      const task=m.tasks.find(t=>t.id===change.task);
      if(!task||typeof change.done!=='boolean')throw new CaseError('Task unavailable.');
      task.done=change.done?now:undefined;break;
     }
     case 'hearing':{
      const at=text(change.at,40),zone=text(change.zone,80);
      if(!m.files.some(f=>f.id===change.source&&f.kind==='Court notice'))throw new CaseError('Attach the source notice first.');
      if(!Number.isFinite(Date.parse(at))||new Date(at).toISOString()!==at)throw new CaseError('Check the hearing date and time.');
      try{new Intl.DateTimeFormat('en',{timeZone:zone})}catch{throw new CaseError('Choose a time zone.')}
      if(m.hearings.some(h=>h.at===at&&h.source===change.source))throw new CaseError('This hearing is already recorded.');
      m.hearings.push({id:randomUUID(),at,zone,source:change.source,created:now});break;
     }
     case 'check':{
      if(!m.files.some(f=>f.id===change.source))throw new CaseError('Choose the record you reviewed.');
      m.checks.unshift({result:option(checkResults,change.result),source:change.source,at:now});break;
     }
     case 'note':m.notes.unshift({text:text(change.text,2000),at:now});break;
     default:throw new CaseError('Unsupported case action.');
    }
   }
   next.revision=randomUUID();
   const encoded=JSON.stringify(next);
   if(Buffer.byteLength(encoded)>1_500_000)throw new CaseError('The case index needs more storage. No changes were saved.',413);
   const keys=address?[key,address]:[key];
   const saved=await send(['EVAL',compareAndSet,keys.length,...keys,typeof raw==='string'?raw:'',sealWorkspaceRecord(encoded,key,encryption),payload]);
   if(saved!==1)throw new CaseError('Refresh to reconcile the latest saved record.',409);
   return visible(next);
  }
 };
}
