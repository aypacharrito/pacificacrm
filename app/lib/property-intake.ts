import {residence,type Feed,type Notice} from './property-desk';
import type {Inputs} from './cove-paper';
const url='/api/crm/properties/feed';
async function inspect(n:Notice,signal:AbortSignal){
 const response=await fetch(url+'?file='+encodeURIComponent(n.file),{signal});
 if(!response.ok)throw Error();
 const pdf=await import('pdfjs-dist');
 pdf.GlobalWorkerOptions.workerSrc='/scanner/pdf.worker.min.mjs';
 const task=pdf.getDocument({data:new Uint8Array(await response.arrayBuffer()),isEvalSupported:false,disableFontFace:true});
 const stop=()=>{void task.destroy()};
 signal.addEventListener('abort',stop,{once:true});
 try{
  const page=await (await task.promise).getPage(1);
  const text=(await page.getTextContent()).items.map(x=>'str' in x?x.str:'').join(' ');
  return residence(text,n);
 }finally{signal.removeEventListener('abort',stop);await task.destroy()}
}
export type Intake=Feed&{unread:number;complete:boolean};
export async function intake(signal:AbortSignal,update:(state:Intake)=>void){
 const r=await fetch(url,{cache:'no-store',signal});
 if(!r.ok)throw Error();
 const feed:Feed=await r.json();
 if(!Array.isArray(feed.notices)||!Array.isArray(feed.homes))throw Error();
 let unread=0;
 const homes:Inputs[]=[...feed.homes];
 const send=(complete:boolean)=>{if(!signal.aborted)update({...feed,homes:[...homes],unread,complete})};
 send(false);
 // Read limited batches in this browser. No document contents go to AI or into member history.
 for(let i=0;i<feed.notices.length;i+=2){
  if(signal.aborted)return;
  const results=await Promise.allSettled(feed.notices.slice(i,i+2).map(n=>inspect(n,signal)));
  for(const result of results){
   if(result.status==='rejected')unread++;
   else if(result.value)homes.push(result.value);
  }
 }
 for(const home of feed.backup||[]){
  if(feed.courtOk&&!feed.notices.some(n=>n.file===home.origin))continue;
  if(!homes.some(h=>h.origin===home.origin))homes.push(home);
 }
 send(true);
}
