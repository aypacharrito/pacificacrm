import test from 'node:test';
import assert from 'node:assert/strict';
import {sendOutboundSms} from '../../app/lib/outbound-sms.ts';
import {POST as sms} from '../../app/api/phone/messages/route.ts';
import {POST as disposition} from '../../app/api/integrations/dispositions/route.ts';
process.env.TELNYX_API_KEY='test-only';
const req=body=>new Request('http://localhost/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
const failedRecently={leads:[{id:1,phone:'8185550100',smsConsent:true,communications:[{channel:'sms',direction:'outbound',to:'+18185550100',status:'failed',errorCode:'40001',sentAt:new Date(Date.now()-3600000).toISOString()}]}],profile:{}};
test('API returns CRM preflight error and does not send a text after a recent invalid-number failure',async()=>{
 const methods=[];globalThis.fetch=async(url,init)=>{methods.push(init?.method||'GET');return Response.json({data:{id:'msg-1'}})};
 globalThis.preflightWorkspace=failedRecently;
 const response=await sms(req({to:'8185550100',body:'Personal reply'}));
 globalThis.preflightWorkspace=undefined;
 assert.equal(response.status,422);assert.equal((await response.json()).submitted,false);assert.deepEqual(methods,[]);
});
test('a clean history sends an automated text through Telnyx with STOP and HELP',async()=>{
 const sent=[];globalThis.fetch=async(url,init)=>{if(init?.method==='POST'){sent.push(JSON.parse(init.body));return Response.json({data:{id:'msg-test',to:[{status:'queued'}]}})}return Response.json({data:[]})};
 await sendOutboundSms({workspaceId:'test',to:'8185550100',body:'Hello',automated:true});
 assert.equal(sent.length,1);assert.match(sent[0].text,/Reply STOP.*Reply HELP/);assert.equal(sent[0].to,'+18185550100');
});
test('SmartFinancial receives only provider ID and Attempted Contact after a call',async()=>{
 process.env.SMARTFINANCIAL_STATUS_URL='https://example.test/status';process.env.SMARTFINANCIAL_API_KEY='test-only';
 const payloads=[];globalThis.fetch=async(url,init)=>{payloads.push(JSON.parse(init.body));return Response.json({ok:true})};
 const base={source:'Smart Financial · Home',vendorId:'sf-123',disposition:'Contacted',notes:'Private CRM notes',crmStage:'Follow-up'};
 assert.equal((await disposition(req({...base,event:'contact-saved'}))).status,200);assert.equal(payloads.length,0);
 const response=await disposition(req({...base,event:'call-ended'}));assert.equal((await response.json()).synced,true);
 assert.deepEqual(payloads,[{lead_id:'sf-123',disposition:'Attempted Contact'}]);
 delete process.env.SMARTFINANCIAL_STATUS_URL;delete process.env.SMARTFINANCIAL_API_KEY;
});
test('a customer workspace never drives the platform owner’s lead-source account',async()=>{
 process.env.SMARTFINANCIAL_STATUS_URL='https://example.test/status';process.env.SMARTFINANCIAL_API_KEY='test-only';
 globalThis.platformOwnerWorkspaces=['someone-else'];
 globalThis.fetch=async()=>{throw Error('Unexpected external request')};
 try{
  const response=await disposition(req({source:'SmartFinancial',vendorId:'sf-1',event:'call-ended',disposition:'Attempted Contact'}));
  assert.equal((await response.json()).synced,false);
 }finally{delete globalThis.platformOwnerWorkspaces;delete process.env.SMARTFINANCIAL_STATUS_URL;delete process.env.SMARTFINANCIAL_API_KEY;}
});
test('missing SmartFinancial connector is reported as not connected without external requests',async()=>{
 globalThis.fetch=async()=>{throw Error('Unexpected external request')};
 const response=await disposition(req({source:'SmartFinancial',vendorId:'sf-1',event:'call-ended',disposition:'Attempted Contact'}));assert.equal((await response.json()).synced,false);
});

test('provider rejection uses Pacifica guidance and keeps the failure truthful',async()=>{
 globalThis.fetch=async(url,init)=>init?.method==='POST'?Response.json({errors:[{code:'40300',title:'Blocked due to STOP message',detail:'Recipient opted out'}]},{status:400}):Response.json({data:[]});
 const response=await sms(req({to:'8185550100',body:'Personal reply'}));
 assert.ok(response.status>=400);
 const data=await response.json();assert.match(data.error,/opted out|STOP/i);assert.equal(data.message,undefined);
});
