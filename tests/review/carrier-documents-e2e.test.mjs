// End-to-end: a real Chromium carrier page (served offline) -> the desktop carrier reader -> Doxa in the CRM UI ->
// real API route handlers -> PDF, client profile, Bedrock folder and the carrier upload field.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {JSDOM} from 'jsdom';
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
import AiCommandCenter from '../../app/components/AiCommandCenter.tsx';
import {defaultWorkspaceProfile} from '../../app/lib/workspace-profile.ts';
import {createCarrierSession,saveToBedrock,carrierPageFacts} from '../../desktop/carrier-session.mjs';
import * as documentRoute from '../../app/api/crm/documents/route.ts';
import * as polishRoute from '../../app/api/ai/documents/route.ts';

let playwright=null;try{playwright=createRequire(import.meta.url)('playwright')}catch{try{playwright=createRequire('/opt/node-tools/')('playwright')}catch{}}
const PUPPIES='Make a statement for Mercury explaining that the homeowners gave away the additional puppies at a local park because they did not want them euthanized at a shelter. Include my contact information and make it a PDF.';
const ORIGIN='https://agents.mercuryinsurance.com';
const SUMMARY=`<!doctype html><html><head><title>Mercury Agent Portal - Homeowners Application</title></head><body>
<nav><a href="/ho/app/HO-4471209/property">Property details</a> <a href="/ho/app/HO-4471209/submit">Submit application</a> <a href="/logout">Sign out</a> <a href="https://evil.example/steal">Partner offers</a></nav>
<h1>Application Summary</h1><form>
<label for="ni">Named Insured</label><input id="ni" value="Charlotte Reyes" readonly>
<label for="ssn">Social Security Number</label><input id="ssn" value="123-45-6789">
<label for="dob">Date of Birth</label><input id="dob" value="01/02/1980">
<label for="pw">Portal password</label><input id="pw" type="password" value="hunter2">
<label for="lob">Line of Business</label><select id="lob"><option>Auto</option><option selected>Homeowners (HO-3)</option></select>
<input type="hidden" name="csrf" value="secret-token-value"></form>
<table><tr><th>Application Number</th><td>HO-4471209</td></tr><tr><th>Account #</th><td>88120455</td></tr></table>
<section><h3>Underwriting documents</h3><input type="file" id="uw" accept=".pdf" style="display:none"></section>
<p id="submitted">not submitted</p><script>document.querySelector('form').addEventListener('submit',()=>{document.getElementById('submitted').textContent='submitted'})</script>
</body></html>`;
const PROPERTY=`<!doctype html><html><head><title>Mercury Agent Portal - Property</title></head><body><h1>Property details</h1>
<dl><dt>Property Address</dt><dd>1420 Ocean View Dr, Long Beach, CA 90802</dd><dt>Year Built</dt><dd>1962</dd></dl>
<label for="up">Upload underwriting documents</label><input type="file" id="up"></body></html>`;

function contentsFor(page,cdp){
 const listeners=new Map();const emit=name=>(listeners.get(name)||[]).slice().forEach(fn=>fn());
 return {isDestroyed:()=>false,isLoading:()=>false,getURL:()=>page.url(),executeJavaScript:script=>page.evaluate(script),
  async loadURL(url){await page.goto(url);emit('did-stop-loading')},
  on(name,fn){listeners.set(name,[...(listeners.get(name)||[]),fn])},removeListener(name,fn){listeners.set(name,(listeners.get(name)||[]).filter(item=>item!==fn))},
  debugger:{isAttached:()=>false,attach(){},detach(){},sendCommand:(method,params)=>cdp.send(method,params)}};
}
async function pdfText(bytes){const pdf=await getDocument({data:bytes.slice(),isEvalSupported:false,standardFontDataUrl:new URL('../../node_modules/pdfjs-dist/standard_fonts/',import.meta.url).pathname}).promise;let text='';for(let n=1;n<=pdf.numPages;n++)text+=(await (await pdf.getPage(n)).getTextContent()).items.map(item=>item.str).join(' ')+' ';return text.replace(/\s+/g,' ')}
const idle=(ms=30)=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(check,label,ms=8000){const end=Date.now()+ms;while(Date.now()<end){const value=check();if(value)return value;await act(async()=>{await idle(40)})}throw Error('Timed out waiting for '+label)}

test('carrier page script reads labeled facts and never returns credentials, SSN, birth date or hidden tokens',{skip:!playwright&&'Playwright is not installed'},async()=>{
 const browser=await playwright.chromium.launch();
 try{const page=await browser.newPage();await page.setContent(SUMMARY);const result=await page.evaluate(carrierPageFacts);
  const raw=JSON.stringify(result);for(const secret of ['123-45-6789','hunter2','secret-token-value','01/02/1980'])assert.equal(raw.includes(secret),false,secret);
  assert.deepEqual(result.pairs.find(item=>item.label==='Named Insured'),{label:'Named Insured',value:'Charlotte Reyes'});
  assert.equal(result.uploads.length,1);assert.equal(result.uploads[0].label,'Underwriting documents');
 }finally{await browser.close()}
});

test('Mercury puppies statement: read carrier, look up the property page with approval, draft, PDF, save, Bedrock, attach and email',{skip:!playwright&&'Playwright is not installed'},async()=>{
 const browser=await playwright.chromium.launch();const bedrock=fs.mkdtempSync(path.join(os.tmpdir(),'bedrock-'));const temp=fs.mkdtempSync(path.join(os.tmpdir(),'carrier-up-'));
 const dom=new JSDOM('<div id="root"></div>',{url:'https://pacifica.test/dashboard',pretendToBeVisual:true});const {window}=dom;
 const saved=Object.fromEntries(['window','document','HTMLElement','Event','KeyboardEvent','requestAnimationFrame','cancelAnimationFrame','fetch','IS_REACT_ACT_ENVIRONMENT','ResizeObserver','MutationObserver','Blob','File','FormData','URL'].map(key=>[key,globalThis[key]]));
 const navigatorDescriptor=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 let root,objectUrl;
 try{
  const context=await browser.newContext();
  await context.route(ORIGIN+'/**',route=>{const url=new URL(route.request().url());route.fulfill({contentType:'text/html',body:url.pathname.endsWith('/property')?PROPERTY:url.pathname.endsWith('/summary')?SUMMARY:'<title>Not here</title>'})});
  await context.route('https://evil.example/**',route=>route.abort());
  const page=await context.newPage();await page.goto(ORIGIN+'/ho/app/HO-4471209/summary');const cdp=await context.newCDPSession(page);
  const session=createCarrierSession({getContents:()=>contentsFor(page,cdp),tempRoot:temp});
  const reads=[],visits=[],attaches=[];
  // Desktop bridges exactly as preload.cjs exposes them, backed by the real carrier session and Bedrock writer.
  window.pacificaDesktop={isDesktop:true,connectedBrowser:{
   open:async url=>({url,title:'Mercury',loading:false,error:'',canGoBack:false,canGoForward:false}),bounds:async()=>true,action:async()=>({}),capture:async()=>({}),close:async()=>true,onState:()=>()=>{},
   readCarrier:async()=>{reads.push(page.url());return session.read()},visitCarrier:async href=>{visits.push(href);return session.visit(href)},attachToCarrier:async(file,index)=>{attaches.push(index);return session.attach(file,index)}},
   bedrock:{save:async input=>saveToBedrock({root:bedrock,...input,meta:{carrier:input.carrier,kind:input.kind}}),reveal:async()=>true}};
  let blob=null;objectUrl={create:URL.createObjectURL,revoke:URL.revokeObjectURL};URL.createObjectURL=value=>{blob=value;return 'blob:pdf'};URL.revokeObjectURL=()=>{};window.HTMLAnchorElement.prototype.click=function(){this.dataset.clicked=this.download};
  Object.assign(globalThis,{window,document:window.document,HTMLElement:window.HTMLElement,Event:window.Event,KeyboardEvent:window.KeyboardEvent,requestAnimationFrame:window.requestAnimationFrame.bind(window),cancelAnimationFrame:window.cancelAnimationFrame.bind(window),IS_REACT_ACT_ENVIRONMENT:true,MutationObserver:window.MutationObserver,ResizeObserver:class{observe(){}disconnect(){}}});
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:window.navigator});
  // Server state the real routes read and write.
  globalThis.docWorkspaceId='owner-1';globalThis.docKv=new Map();globalThis.docAiCalls=[];
  globalThis.docAiReply='The applicants advised that they gave the additional puppies away at a local park because they did not want them euthanized at a shelter.';
  const leads=[{id:7,name:'Charlotte Reyes',email:'charlotte@example.test',phone:'5625550100',city:'Long Beach',stage:'Quoted',outcome:'',notes:'',followUp:'',lastContact:'',line:'home-auto',doNotCall:false,source:'Referral',product:'Home',leadCost:0,importedAt:'',sourceDisposition:'',emailConsent:true},{id:8,name:'Emily Pinal',phone:'5625550101',city:'',stage:'New',outcome:'',notes:'',followUp:'',lastContact:'',line:'home-auto',doNotCall:false,source:'',product:'Auto',leadCost:0,importedAt:'',sourceDisposition:''}];
  globalThis.docWorkspace={leads:structuredClone(leads),profile:{}};
  const calls=[];
  globalThis.fetch=async(input,options={})=>{
   const url=new URL(String(input),'https://pacifica.test');calls.push({path:url.pathname,method:options.method||'GET',body:options.body});
   const request=()=>new Request(url,{method:options.method,headers:{...(options.headers||{}),origin:'https://pacifica.test'},body:options.body});
   if(url.pathname==='/api/ai/documents')return polishRoute.POST(request());
   if(url.pathname==='/api/crm/documents')return documentRoute[options.method==='POST'?'POST':'GET'](request());
   if(url.pathname==='/api/message-media')return Response.json({ok:true,attachment:{url:'https://pacifica.test/api/message-media/'+'a'.repeat(64),name:'Underwriting.pdf',type:'application/pdf'}});
   if(url.pathname==='/api/email/messages'&&options.method==='POST')return Response.json({ok:true,message:{id:'m1'}});
   return Response.json({});
  };
  const profile={...defaultWorkspaceProfile,mode:'insurance',agentName:'David Pacheco',businessName:'Pacifica Legal Insurance',businessAddress:'100 Example Ave, Los Angeles, CA 90012',callbackNumber:'(213) 555-0148',replyToEmail:'agent@example.test'};
  const opened=[];
  root=createRoot(document.getElementById('root'));
  await act(async()=>root.render(React.createElement(AiCommandCenter,{workspaceId:'w1',activeLine:'home-auto',leads,recentCalls:[],profile,visible:true,onActivity(){},onApply(){},onCreateLead(){},onCall(){},onOpen:id=>opened.push(id)})));
  const button=name=>[...document.querySelectorAll('button')].find(item=>item.textContent.trim()===name||item.getAttribute('aria-label')===name);
  const click=async name=>{const target=await until(()=>{const item=button(name);return item&&!item.disabled?item:null},`button ${name}`);await act(async()=>{target.click();await idle()})};
  const type=async(element,value)=>{const setter=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element),'value').set;await act(async()=>{setter.call(element,value);element.dispatchEvent(new window.Event('input',{bubbles:true}))})};
  const text=()=>document.body.textContent;

  // 1. Open the carrier in Pages, then ask Doxa in plain English.
  await act(async()=>{document.getElementById('ai-pages-toggle').click();await idle()});assert.ok(document.querySelector('[aria-label="Connected pages"]'));
  await type(document.querySelector('textarea[aria-label^="Message"]'),PUPPIES);
  await click('Send to Doxa');
  await until(()=>document.querySelector('[aria-label="Carrier document"]'),'document studio');
  assert.equal(calls.filter(call=>call.path==='/api/ai/crm'&&call.method==='POST').length,0,'no general chat call');

  // 2. Doxa read the authenticated carrier page and matched the CRM client.
  await until(()=>reads.length&&/Charlotte Reyes/.test(document.querySelector('[aria-label="What Doxa found"]')?.textContent||''),'carrier facts');
  const found=document.querySelector('[aria-label="What Doxa found"]').textContent;
  for(const expected of ['Mercury Insurance','Charlotte Reyes','HO-4471209','88120455','Homeowners'])assert.ok(found.includes(expected),expected);
  assert.ok(found.includes('Property address')&&found.includes('Not found'),'property address missing on the summary page');
  assert.equal(document.querySelector('[aria-label="What Doxa found"] select').value,'7');
  assert.equal(button('Download PDF').disabled,true,'PDF blocked while a detail is missing');
  assert.match(text(),/fill in or remove Property address/);

  // 3. Looking on another carrier page needs approval; actions such as Submit are never offered.
  assert.ok(button('Look on “Property details”'));assert.equal([...document.querySelectorAll('[aria-label="Carrier document"] button')].some(item=>/Submit application|Sign out|Partner/.test(item.textContent)),false);
  await click('Look on “Property details”');assert.equal(visits.length,0,'nothing opened before approval');
  assert.match(document.querySelector('[role="alertdialog"]').textContent,/unsaved changes/);
  await click('Open and read');
  await until(()=>/1420 Ocean View Dr/.test(document.querySelector('[aria-label="What Doxa found"]').textContent),'property address');
  assert.deepEqual(visits,[ORIGIN+'/ho/app/HO-4471209/property']);
  assert.equal(page.url(),ORIGIN+'/ho/app/HO-4471209/property');

  // 4. Editable preview, polished without new facts; the model only saw the explanation.
  await until(()=>/Wording polished/.test(text()),'polish');
  const explanation=document.querySelector('textarea[aria-label="Explanation"]');assert.match(explanation.value,/^The applicants advised that they gave the additional puppies away/);
  const sent=JSON.stringify(globalThis.docAiCalls);for(const secret of ['Charlotte','Reyes','HO-4471209','88120455','Ocean View'])assert.equal(sent.includes(secret),false,'model never sees '+secret);
  await type(explanation,explanation.value+' The applicants kept one puppy.');
  assert.equal(button('Download PDF').disabled,false,text());

  // 5. Instant PDF with agency contact information and the edit.
  await click('Download PDF');
  const bytes=new Uint8Array(await blob.arrayBuffer());assert.equal(new TextDecoder().decode(bytes.slice(0,5)),'%PDF-');
  const pdf=await pdfText(bytes);
  for(const expected of ['UNDERWRITING STATEMENT','Mercury Insurance Underwriting Department','Charlotte Reyes','1420 Ocean View Dr, Long Beach, CA 90802','HO-4471209','88120455','gave the additional puppies away at a local park','kept one puppy','David Pacheco','Pacifica Legal Insurance','Phone: (213) 555-0148','Email: agent@example.test'])assert.ok(pdf.includes(expected),expected);
  const fileName=document.querySelector('a[data-clicked]')?.dataset.clicked||/Downloaded (.+\.pdf)/.exec(text())[1];
  assert.match(fileName,/^Underwriting Statement - Charlotte Reyes - Mercury Insurance - \d{4}-\d{2}-\d{2}\.pdf$/);

  // 6. Save to the client's CRM profile through the real route, then read it back.
  await click('Save to Charlotte’s profile');await until(()=>/Saved to Charlotte Reyes’s profile/.test(text()),'client save');
  const document_=globalThis.docWorkspace.leads.find(lead=>lead.id===7).documents[0];assert.equal(document_.name,fileName);assert.equal(document_.carrier,'Mercury Insurance');
  assert.equal(globalThis.docWorkspace.leads.find(lead=>lead.id===8).documents,undefined);
  const back=await documentRoute.GET(new Request('https://pacifica.test'+document_.url));assert.equal(back.headers.get('content-type'),'application/pdf');assert.deepEqual(new Uint8Array(await back.arrayBuffer()),bytes);
  globalThis.docAccess={allowed:true,userId:'someone-else'};assert.equal((await documentRoute.GET(new Request('https://pacifica.test'+document_.url))).status,404,'other workspaces cannot read it');delete globalThis.docAccess;

  // 7. Save privately to Bedrock on this PC.
  await click('Save to Bedrock');await until(()=>/Saved to Bedrock/.test(text()),'bedrock');
  const bedrockFile=path.join(bedrock,'Documents','Pacifica','Charlotte Reyes',fileName);assert.deepEqual(new Uint8Array(fs.readFileSync(bedrockFile)),bytes);
  assert.match(fs.readFileSync(path.join(bedrock,'Documents','Pacifica','index.jsonl'),'utf8'),/"carrier":"Mercury Insurance"/);

  // 8. Attach to the carrier upload field only after approval. Doxa never submits.
  const attachButton=[...document.querySelectorAll('button')].find(item=>/^Attach to “/.test(item.textContent));assert.ok(attachButton,'upload field found');
  await act(async()=>{attachButton.click();await idle()});assert.equal(attaches.length,0,'nothing attached before approval');
  assert.match(document.querySelector('[role="alertdialog"]').textContent,/doesn’t press submit/);
  await click('Attach to agents.mercuryinsurance.com');await until(()=>/Review it and submit on the carrier page/.test(text()),'attached');
  const onPage=await page.evaluate(()=>{const input=document.getElementById('up');return {name:input.files[0]?.name,size:input.files[0]?.size}});
  assert.deepEqual(onPage,{name:fileName,size:bytes.length});

  // 9. Email sends only after the explicit Send email press, to the client's saved address.
  await click('Email…');assert.equal(calls.filter(call=>call.path==='/api/email/messages'&&call.method==='POST').length,0);
  assert.match(text(),/Nothing sends until you press Send email/);
  await click('Send email');await until(()=>/Emailed to charlotte@example.test/.test(text()),'email');
  const email=JSON.parse(calls.find(call=>call.path==='/api/email/messages'&&call.method==='POST').body);
  assert.equal(email.to,'charlotte@example.test');assert.equal(email.leadId,7);assert.equal(email.attachments[0].filename,fileName);
 }finally{
  URL.createObjectURL=objectUrl?.create??URL.createObjectURL;URL.revokeObjectURL=objectUrl?.revoke??URL.revokeObjectURL;
  if(root)await act(async()=>root.unmount());dom.window.close();await browser.close();
  Object.assign(globalThis,saved);Object.defineProperty(globalThis,'navigator',navigatorDescriptor);
  fs.rmSync(bedrock,{recursive:true,force:true});fs.rmSync(temp,{recursive:true,force:true});
 }
});

test('polish keeps the owner’s wording when the model adds details',async()=>{
 globalThis.docAiReply='The applicants gave the four puppies to Jennifer Smith on March 3.';globalThis.docAiCalls=[];
 const response=await polishRoute.POST(new Request('https://pacifica.test/api/ai/documents',{method:'POST',headers:{origin:'https://pacifica.test'},body:JSON.stringify({explanation:'the homeowners gave away the additional puppies at a local park; call me at 213-555-0148',carrier:'Mercury Insurance'})}));
 const data=await response.json();assert.equal(data.mode,'plain');assert.match(data.notice,/added details/);assert.match(data.paragraph,/^The applicant has advised our agency that the homeowners gave away/);
 assert.equal(JSON.stringify(globalThis.docAiCalls).includes('213-555-0148'),false,'phone numbers are masked before the model');
});

test('client document route rejects non-PDFs, unknown clients and other origins',async()=>{
 globalThis.docWorkspaceId='owner-1';globalThis.docKv=new Map();globalThis.docWorkspace={leads:[{id:1,name:'A'}],profile:{}};
 const post=(body,origin='https://pacifica.test')=>documentRoute.POST(new Request('https://pacifica.test/api/crm/documents',{method:'POST',headers:{origin},body:JSON.stringify(body)}));
 assert.equal((await post({leadId:1,name:'x.pdf',base64:Buffer.from('<html>').toString('base64')})).status,400);
 assert.equal((await post({leadId:99,name:'x.pdf',base64:Buffer.from('%PDF-1.4 test').toString('base64')})).status,404);
 assert.equal(globalThis.docKv.size,0,'nothing left behind for an unknown client');
 assert.equal((await post({leadId:1,name:'x.pdf',base64:Buffer.from('%PDF-1.4 test').toString('base64')},'https://evil.example')).status,403);
 const ok=await post({leadId:1,name:'../x.pdf',base64:Buffer.from('%PDF-1.4 test').toString('base64')});assert.equal(ok.status,200);assert.equal((await ok.json()).document.name,'x.pdf');
});
