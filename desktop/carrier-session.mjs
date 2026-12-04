import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';

// Fixed, read-only script for carrier pages. The renderer cannot supply code. It returns visible text,
// labeled values (never password, hidden, SSN, birth date, license, card or bank fields), same-site links
// and the upload fields on the page. Cookies, storage and credentials are never read.
export const carrierPageFacts=`(()=>{
const SENSITIVE=/ssn|social security|tax ?id|\\btin\\b|\\bein\\b|\\bdob\\b|birth|licen[cs]e|password|passcode|\\bpin\\b|card|cvv|cvc|routing|bank|iban|security question|maiden/i;
const visible=el=>{if(!el||!el.getClientRects().length)return false;const style=getComputedStyle(el);return style.visibility!=='hidden'&&style.display!=='none'};
const clean=value=>String(value||'').replace(/\\s+/g,' ').trim();
const all=[document];for(let i=0;i<all.length&&all.length<20;i++)for(const frame of all[i].querySelectorAll('iframe,frame')){try{if(frame.contentDocument)all.push(frame.contentDocument)}catch{}}
const docs=all.filter(doc=>doc===document||visible(doc.defaultView?.frameElement));
const parts=[],pairs=[],links=[],uploads=[];let total=0;
const pair=(label,value)=>{label=clean(label).replace(/[:*]+$/,'').trim();value=clean(value);if(label&&value&&label.length<=60&&value.length<=200&&!SENSITIVE.test(label)&&pairs.length<200)pairs.push({label,value})};
for(const doc of docs){
 const walker=doc.createTreeWalker(doc.body||doc.documentElement,NodeFilter.SHOW_TEXT);let node;
 while((node=walker.nextNode())&&total<24000){const el=node.parentElement;if(!el||el.closest('script,style,noscript,input,textarea,select,[contenteditable],[aria-hidden="true"]')||!visible(el))continue;const text=node.textContent.trim();if(text){parts.push(text);total+=text.length}}
 for(const label of doc.querySelectorAll('label')){const control=label.control||(label.htmlFor&&doc.getElementById(label.htmlFor));if(!control||!visible(control))continue;const type=(control.type||'').toLowerCase();if(['password','hidden','file'].includes(type)||control.autocomplete?.includes('cc-')||SENSITIVE.test(control.name+' '+control.id))continue;
  const value=control.tagName==='SELECT'?control.selectedOptions?.[0]?.textContent:control.value;pair(label.textContent,value)}
 for(const dt of doc.querySelectorAll('dt')){const dd=dt.nextElementSibling;if(dd?.tagName==='DD'&&visible(dd))pair(dt.textContent,dd.textContent)}
 for(const row of doc.querySelectorAll('tr')){const cells=[...row.children].filter(visible);if(cells.length===2)pair(cells[0].textContent,cells[1].textContent)}
 for(const link of doc.querySelectorAll('a[href]')){if(links.length>=60||!visible(link))continue;try{const url=new URL(link.href,doc.baseURI);if(url.protocol==='https:'&&url.origin===location.origin)links.push({text:clean(link.textContent).slice(0,80),href:url.href})}catch{}}
 }
for(const doc of all){
 for(const input of doc.querySelectorAll('input[type="file"]')){const label=clean((input.labels&&input.labels[0]?.textContent)||input.getAttribute('aria-label')||input.name||input.closest('section,fieldset,form,div')?.querySelector('h1,h2,h3,h4,legend,label')?.textContent||'Upload');uploads.push({index:uploads.length,label:label.slice(0,80),accepts:String(input.accept||'').slice(0,80),disabled:input.disabled})}
}
return {title:document.title.slice(0,180),text:parts.join('\\n').slice(0,24000),url:location.href,pairs,links,uploads}})()`;

const UPLOAD_TTL=30*60*1000;
/** File inputs per document (main page first, then same-site frames), numbered like the page script. */
export function fileInputs(root){
 const found=[],frames=[];
 const walk=node=>{if(!node)return;
  if(node.nodeName==='INPUT'){const attributes=node.attributes||[];for(let index=0;index<attributes.length;index+=2)if(attributes[index].toLowerCase()==='type'&&String(attributes[index+1]).toLowerCase()==='file')found.push(node)}
  if(node.contentDocument)frames.push(node.contentDocument);for(const child of node.children||[])walk(child)};
 walk(root);while(frames.length)walk(frames.shift());return found;
}
export function createCarrierSession({getContents,tempRoot=path.join(os.tmpdir(),'pacifica-carrier-uploads'),now=Date.now}){
 const files=new Set();
 const cleanup=(all=false)=>{for(const item of [...files]){if(all||now()-item.at>UPLOAD_TTL){try{fs.rmSync(item.dir,{recursive:true,force:true})}catch{}files.delete(item)}}};
 async function read(){
  const contents=getContents();if(!contents||contents.isDestroyed())throw Error('Open the carrier in a carrier tab or in Pages first.');
  if(contents.isLoading())throw Error('Wait for the carrier page to finish loading.');
  const before=contents.getURL();if(/(?:\/|\.)(?:login|signin|sign-in|oauth|authorize)(?:[./?]|$)/i.test(before))throw Error('Finish signing in to the carrier first.');
  const result=await contents.executeJavaScript(carrierPageFacts);
  if(contents.getURL()!==before)throw Error('The carrier page changed. Try again.');
  const url=new URL(before);url.search='';url.hash='';
  return {...result,url:url.href,text:String(result.text||'').slice(0,24000)};
 }
 async function visit(href){
  const contents=getContents();if(!contents||contents.isDestroyed())throw Error('Open the carrier in a carrier tab or in Pages first.');
  const current=new URL(contents.getURL());let target;try{target=new URL(String(href))}catch{throw Error('That link is not valid.')}
  if(target.origin!==current.origin||target.protocol!=='https:')throw Error('Doxa only opens pages on the same carrier site.');
  if(/logout|sign.?out|delete|cancel|submit|bind|purchase|pay/i.test(target.pathname))throw Error('Doxa does not open pages that change the application.');
  await new Promise((resolve,reject)=>{let done=false;const finish=error=>{if(done)return;done=true;clearTimeout(timer);contents.removeListener('did-stop-loading',ok);if(error)reject(error);else resolve()};const ok=()=>finish();const timer=setTimeout(()=>finish(Error('The carrier page took too long to load.')),20000);contents.on('did-stop-loading',ok);contents.loadURL(target.href).catch(error=>finish(error))});
  return read();
 }
 async function attach(file,index){
  const contents=getContents();if(!contents||contents.isDestroyed())throw Error('Open the carrier in a carrier tab or in Pages first.');
  const bytes=Buffer.from(String(file?.base64||''),'base64');
  if(!bytes.length||bytes.length>8_000_000||bytes.subarray(0,5).toString('latin1')!=='%PDF-')throw Error('Only a PDF under 8 MB can be attached.');
  const name=String(file?.name||'Document.pdf').replace(/[^\w &.,()-]+/g,' ').replace(/\s+/g,' ').trim().slice(0,110).replace(/\.pdf$/i,'')+'.pdf';
  cleanup();const dir=path.join(tempRoot,randomUUID());fs.mkdirSync(dir,{recursive:true});const target=path.join(dir,name);fs.writeFileSync(target,bytes);files.add({dir,at:now()});
  const debug=contents.debugger;const attached=debug.isAttached();if(!attached)debug.attach('1.3');
  try{
   const {root}=await debug.sendCommand('DOM.getDocument',{depth:-1,pierce:true});
   const inputs=fileInputs(root);
   const chosen=inputs[Number.isInteger(index)?index:0];if(!chosen)throw Error('No upload field is on this carrier page. Open the carrier’s upload page, then try again.');
   await debug.sendCommand('DOM.setFileInputFiles',{files:[target],backendNodeId:chosen.backendNodeId});
  }finally{if(!attached)try{debug.detach()}catch{}}
  return {attached:true,name};
 }
 return {read,visit,attach,cleanup};
}

// ---- Bedrock: the owner's private storage on this PC ----
export function bedrockRoot({env=process.env,home=os.homedir(),exists=fs.existsSync}={}){
 const local=env.LOCALAPPDATA||path.join(home,'AppData','Local');
 const candidates=[env.BEDROCK_HOME,path.join(local,'Bedrock'),path.join(home,'.bedrock')].filter(Boolean);
 return candidates.find(item=>exists(item))||(process.platform==='win32'?path.join(local,'Bedrock'):path.join(home,'.bedrock'));
}
const safePart=value=>String(value||'').normalize('NFKD').replace(/[^\w &.,()-]+/g,' ').replace(/\s+/g,' ').trim().replace(/^\.+/,'').slice(0,80);
export function saveToBedrock({root=bedrockRoot(),customer,name,base64,meta={}}){
 const bytes=Buffer.from(String(base64||''),'base64');
 if(!bytes.length||bytes.length>8_000_000||bytes.subarray(0,5).toString('latin1')!=='%PDF-')throw Error('Only a PDF under 8 MB can be saved to Bedrock.');
 const folder=path.join(root,'Documents','Pacifica',safePart(customer)||'Unassigned');
 if(!path.resolve(folder).startsWith(path.resolve(root)+path.sep))throw Error('Bedrock folder is not valid.');
 fs.mkdirSync(folder,{recursive:true});
 const base=(safePart(String(name||'Document').replace(/\.pdf$/i,''))||'Document');
 let file=path.join(folder,base+'.pdf');for(let copy=2;fs.existsSync(file)&&copy<1000;copy++)file=path.join(folder,`${base} (${copy}).pdf`);
 fs.writeFileSync(file,bytes,{flag:'wx'});
 const entry={file:path.relative(root,file),savedAt:new Date().toISOString(),source:'pacifica-doxa',customer:safePart(customer),carrier:safePart(meta.carrier),kind:safePart(meta.kind)};
 fs.appendFileSync(path.join(root,'Documents','Pacifica','index.jsonl'),JSON.stringify(entry)+'\n');
 return {path:file,folder};
}
