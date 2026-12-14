import {csvRows} from './miner-leads';

export const parser='pacifica-contacts-v1';
export const seeds=[
  {
    "project": "Pacifica UI",
    "source": "Design Preferences.md · Overall feel",
    "creator": "David",
    "notes": "Color and typography unspecified. Align labels and controls precisely. Use clean Mercury-style side panels and native iPhone-style menus. Avoid box outlines, underlined searches and disclosure arrows. Motion and pacing unspecified.",
    "id": "807316d8bbb640efa5ad5035d1f819ee"
  },
  {
    "project": "Pacifica UI",
    "source": "Design Preferences.md · Today tab",
    "creator": "David",
    "notes": "Follow-ups left. Lead sources, new lead and import right. Priority queue below. Avoid small chips. Color, typography, motion, tone and pacing unspecified.",
    "id": "73edf3fc77ea42b1a64a5ff3079a80a8"
  }
];
export function preview(text:string){
 if(!text||text.length>250000) throw Error('Choose a Pacifica contacts CSV up to 250 KB.');
 const rows=csvRows(text.replace(/^\uFEFF/,''));
 const head=rows.next().value as string[]|undefined;
 if(!head||!['CRM ID','Full name','Notes','Received'].every(k=>head.includes(k))||new Set(head).size!==head.length||head.length>120)throw Error('Expected a Pacifica contacts export.');
 const items=[], seen=new Map<string,string>();let unsupported=0,duplicates=0,line=1;
 for(const row of rows){
  if(++line>501)throw Error('Select up to 500 rows per import.');
  const id=row[head.indexOf('CRM ID')],note=row[head.indexOf('Notes')];
  if(!/^\d{1,16}$/.test(id)||row.length!==head.length||!note?.trim()||note.length>5000){unsupported++;continue}
  if(seen.has(id)){if(seen.get(id)!==JSON.stringify(row))throw Error('Conflicting rows for CRM ID '+id);duplicates++;continue}
  seen.set(id,JSON.stringify(row));
  items.push({id,line,note,event:row[head.indexOf('Received')],original:Object.fromEntries(head.map((k,i)=>[k,row[i]]))});
 }
 return {items,unsupported,duplicates};
}
type Revision={notes:string,at:string};
export type Memory=ReturnType<typeof preview>['items'][number]&{hash:string,file:string,exported:string,purpose:string,at:string,edits:Revision[],rejected:boolean,prior:Memory[]};
type Reference={id:string,project:string,source:string,creator:string,notes:string,edits:Revision[],at:string};
export type Ledger={version:number,history:Record<string,Memory>,forgotten:string[],links:Record<string,string>,refs:Reference[],receipts:Record<string,{hash:string,result:string}>};
export function empty():Ledger{return {version:0,history:{},forgotten:[],links:{},refs:seeds.map(r=>({...r,at:'2026-12-14',edits:[]})),receipts:{}}}
export const current=(r:{edits:Revision[]},fallback:string)=>r.edits.at(-1)?.notes??fallback;
export function findNotes(db:Ledger,query:string){
 const match=query.trim().match(/^(?:what (?:was|is) (?:the )?(note|decision|idea|discussion) (?:for|on) )?(?:client|crm)\s*#?\s*(\d+)\??$/i);
 if(match){
  const r=db.history[match[2]],kind=match[1]?.toLowerCase();
  return r&&!r.rejected&&(!kind||kind==='note'||current(r,r.note).toLowerCase().includes(kind))?[r]:[];
 }
 const words=query.toLowerCase().trim().split(/\s+/).filter(Boolean);
 return Object.values(db.history).filter(r=>!r.rejected&&words.length&&words.every(w=>r.id===w||current(r,r.note).toLowerCase().includes(w)));
}
export function direction(db:Ledger,project:string){
 return db.refs.filter(r=>r.project===project).map(r=>({source:r.source,id:r.id,revision:r.edits.length,notes:current(r,r.notes)}));
}
export function apply(db:Ledger,op:Record<string,string>,hash:string,allowed:Set<string>,digest:(s:string)=>string){
 const {request,id,action}=op;
 if(typeof request!=='string'||!/^[a-f0-9-]{36}$/.test(request))throw Error('Invalid request');
 const old=db.receipts[request];
 if(old){if(old.hash!==hash)throw Error('Request identity conflict');return old.result}
 if(Number(op.version)!==db.version)throw Error('Review changed. Reload before saving.');
 const at=new Date().toISOString(), notes=String(op.notes||'').trim().slice(0,1200);
 let result='Saved';
 if(action==='import'){
  if(!op.purpose?.trim()||!op.file)throw Error('Name the purpose and file.');
  const {items}=preview(op.csv);let saved=0,skipped=0;
  for(const item of items){
   const previous=db.history[item.id], fingerprint=digest(JSON.stringify([parser,item.original]));
   if(!allowed.has(item.id)||db.forgotten.includes(fingerprint)||previous?.hash===fingerprint||previous?.prior.some(p=>p.hash===fingerprint)){skipped++;continue}
   if(previous&&op.replace!=='yes')throw Error('Changed record '+item.id+'. Confirm supersession.');
   db.history[item.id]={...item,file:op.file.slice(0,150),exported:op.exported||'unknown',purpose:op.purpose.slice(0,180),at,hash:fingerprint,edits:[],rejected:false,prior:previous?[...previous.prior,{...previous,prior:[]}]:[]};saved++;
  }
  result=saved+' imported · '+skipped+' unchanged, forgotten or outside workspace';
 }else if(action==='reference'){
  if(!notes)throw Error('Supply creative direction.');
  const ref=db.refs.find(r=>r.id===id);
  if(ref)ref.edits.push({notes,at});
  else if(!id&&op.project?.trim()&&op.source?.trim()&&db.refs.length<30)db.refs.push({id:request,project:op.project.trim().slice(0,80),source:op.source.slice(0,180),creator:op.creator?.slice(0,80)||'Unknown',notes,at,edits:[]});
  else throw Error('Select a reference or supply project and source.');
 }else{
  if(!allowed.has(id))throw Error('Client unavailable.');
  if(action==='link'){
   if(!allowed.has(op.other)||id===op.other)throw Error('Choose another client.');
   const key=[id,op.other].sort().join('/');
   if(op.remove==='yes')delete db.links[key];
   else if(notes)db.links[key]=notes;else throw Error('Supply evidence for the household link.');
  }else{
   const row=db.history[id];if(!row)throw Error('No source.');
   if(action==='correct'&&notes){row.edits.push({notes,at});row.rejected=false}
   else if(action==='reject')row.rejected=true;
   else if(action==='forget'){db.forgotten.push(row.hash,...row.prior.map(p=>p.hash));delete db.history[id]}
   else throw Error('Invalid action or empty correction.');
  }
 }
 db.version++;db.receipts[request]={hash,result};
 return result;
}
