import test from 'node:test';import assert from 'node:assert/strict';
import {POST} from '../../app/api/ai/voice-call/route.ts';
import {POST as callEvents} from '../../app/api/telnyx/calls/route.ts';
import {telnyxUrlSecret} from '../../app/lib/telnyx.ts';
import {defaultWorkspaceProfile} from '../../app/lib/workspace-profile.ts';
process.env.OPENAI_API_KEY='test';process.env.TELNYX_API_KEY='test-telnyx-key';
const now=Date.parse('2026-10-05T19:00:00Z'),originalNow=Date.now;Date.now=()=>now;
const request=body=>new Request('https://pacificacrm.com/api/ai/voice-call',{method:'POST',headers:{origin:'https://pacificacrm.com','Content-Type':'application/json'},body:JSON.stringify(body)});
const start={action:'start',leadId:1,timezone:'America/Los_Angeles',sdp:'v=0\r\n',requestId:'11111111-1111-4111-8111-111111111111'};
function setup(){globalThis.voiceHarness={access:{allowed:true,role:'owner',userId:'test',accountUserId:'owner',email:'owner@example.test'},workspace:{leads:[{id:1,name:'Customer',phone:'8185550101',stage:'Follow-up',notes:'Asked to compare two vehicles.'}],callLogs:[],profile:{...defaultWorkspaceProfile,mode:'insurance',businessName:'Agency'}}};}
test('voice pilot rejects unauthorized owners, invalid calling hours and duplicate blocked phones before provider billing',async()=>{
 setup();let count=0;globalThis.fetch=async()=>{count++;throw Error('No provider call expected')};
 voiceHarness.access.role='agent';assert.equal((await POST(request(start))).status,403);voiceHarness.access.role='owner';
 assert.equal((await POST(request({...start,timezone:'Invalid/Zone'}))).status,400);
 voiceHarness.workspace.leads.push({id:2,phone:'8185550101',doNotCall:true});assert.equal((await POST(request(start))).status,409);assert.equal(count,0);
});
test('one session binds one destination; retry and stale tokens cannot dial, and notes never rewrite leads',async()=>{
 setup();const leads=structuredClone(voiceHarness.workspace.leads);let count=0;
 globalThis.fetch=async(_url,options)=>{count++;const config=JSON.parse(options.body);assert.equal(config.session.model,'gpt-live-1');assert.equal(config.session.store,false);assert.deepEqual(config.session.delegation.responses.tools.map(t=>t.name),['handoff_to_agent','finish_call']);assert.equal(config.session.delegation.responses.parallel_tool_calls,false);return Response.json({session:{id:'live_test'},transport:{sdp:'v=0\r\nanswer'}})};
 const response=await POST(request(start));assert.equal(response.status,200);const result=await response.json();assert.equal(result.phone,'+18185550101');assert.equal('permissionEvidence' in voiceHarness.workspace.voicePilot,false);assert.equal((await POST(request(start))).status,409);assert.equal(count,1);
 await POST(request({action:'end',runId:result.runId,block:true,transcript:'Caller: Please do not call me again.'}));
 assert.deepEqual(voiceHarness.workspace.leads,leads);assert.equal(voiceHarness.workspace.documentInsights.length,1);assert.deepEqual(voiceHarness.workspace.voicePilotBlocked,[result.phone]);
 assert.equal((await POST(request(start))).status,409);
});
test('provider failure releases the reservation before any phone call',async()=>{
 setup();globalThis.fetch=async()=>Response.json({error:{code:'insufficient_quota'}},{status:429});
 const response=await POST(request(start));assert.equal(response.status,409);assert.match((await response.json()).error,/credits/);assert.equal(voiceHarness.workspace.voicePilot.state,'ended');assert.equal(voiceHarness.workspace.leads[0].notes,'Asked to compare two vehicles.');
});
test.after(()=>{Date.now=originalNow});
const callId=n=>'v3:call-control-'+String(n).repeat(12);
const clientState=runId=>btoa(JSON.stringify({p:'ai-call',r:runId}));
async function event(type,payload){const k=await telnyxUrlSecret('calls');return callEvents(new Request('https://pacificacrm.com/api/telnyx/calls?k='+k,{method:'POST',body:JSON.stringify({data:{event_type:type,occurred_at:new Date(now).toISOString(),payload}})}))}
async function placed(n,runId,to='+18185550101'){globalThis.voiceTelephony.set('telnyx:connection:conn-test','test');assert.equal((await event('call.initiated',{call_control_id:callId(n),connection_id:'conn-test',direction:'outgoing',from:'+18185550999',to,start_time:new Date(now).toISOString(),client_state:clientState(runId)})).status,200)}

test('queue preview and server start enforce the same no-repeat window',async()=>{
 setup();voiceHarness.workspace.voicePilotHistory=[{id:'old',leadId:1,phone:'+18185550101',startedAt:now-1000,outcome:'no-answer',summary:''}];
 const response=await POST(request({action:'queue',kind:'all'}));assert.equal(response.status,200);assert.deepEqual((await response.json()).queue,[]);
 globalThis.fetch=async()=>assert.fail('No provider charge for a repeated queue contact');
 const repeated=await POST(request({...start,queue:true}));assert.equal(repeated.status,409);assert.match((await repeated.json()).error,/24 hours/);
});
test('Telnyx call events add AI call history without changing existing lead fields, and unsigned events are refused',async()=>{
 setup();const leads=structuredClone(voiceHarness.workspace.leads);globalThis.voiceTelephony=new Map();
 const refused=await callEvents(new Request('https://pacificacrm.com/api/telnyx/calls?k=wrong',{method:'POST',body:'{}'}));assert.equal(refused.status,403);
 await placed(3,start.requestId);assert.equal((await event('call.hangup',{call_control_id:callId(3),hangup_cause:'timeout',client_state:clientState(start.requestId)})).status,200);
 assert.deepEqual(voiceHarness.workspace.leads,leads);assert.equal(voiceHarness.workspace.callLogs.length,1);assert.equal(voiceHarness.workspace.callLogs[0].detectionStatus,'no-answer');
});
test('no-answer call events and AI end requests agree regardless of arrival order',async()=>{
 for(const callbackFirst of [true,false]){
  setup();globalThis.voiceTelephony=new Map();const leads=structuredClone(voiceHarness.workspace.leads),run={id:start.requestId,leadId:1,phone:'+18185550101',ownerId:'owner',state:'ready',startedAt:now,expiresAt:now+300000,timezone:start.timezone};
  voiceHarness.workspace.voicePilot=run;voiceHarness.workspace.voicePilotHistory=[{id:run.id,leadId:1,phone:run.phone,startedAt:now,outcome:'started',summary:''}];
  await placed(4,run.id);assert.equal(voiceHarness.workspace.voicePilot.callSid,callId(4));
  const hook=()=>event('call.hangup',{call_control_id:callId(4),hangup_cause:'timeout',client_state:clientState(run.id)});
  if(callbackFirst)await hook();const ended=await POST(request({action:'end',runId:run.id,outcome:'completed',transcript:''}));if(callbackFirst)assert.equal((await ended.json()).outcome,'no-answer');else await hook();
  assert.equal(voiceHarness.workspace.voicePilotHistory[0].outcome,'no-answer');assert.equal(voiceHarness.workspace.callLogs.length,1);assert.equal(voiceHarness.workspace.callLogs[0].outcome,'No answer');assert.deepEqual(voiceHarness.workspace.leads,leads);
 }
});
test('Ava voicemail classification is visible in Reports and survives a later answered hang-up',async()=>{
 setup();globalThis.voiceTelephony=new Map();const run={id:start.requestId,leadId:1,phone:'+18185550101',ownerId:'owner',state:'ready',startedAt:now,expiresAt:now+300000,timezone:start.timezone};
 voiceHarness.workspace.voicePilot=run;voiceHarness.workspace.voicePilotHistory=[{id:run.id,leadId:1,phone:run.phone,startedAt:now,outcome:'started',summary:''}];
 await placed(6,run.id);
 await POST(request({action:'end',runId:run.id,outcome:'voicemail',summary:'Voicemail greeting heard.',transcript:'Caller: Please leave your message after the tone.'}));assert.equal(voiceHarness.workspace.callLogs[0].duration,0);
 await event('call.answered',{call_control_id:callId(6)});Date.now=()=>now;
 const later=new Date(now+12000).toISOString();await callEvents(new Request('https://pacificacrm.com/api/telnyx/calls?k='+await telnyxUrlSecret('calls'),{method:'POST',body:JSON.stringify({data:{event_type:'call.hangup',occurred_at:later,payload:{call_control_id:callId(6),hangup_cause:'normal_clearing',client_state:clientState(run.id)}}})}));
 assert.equal(voiceHarness.workspace.callLogs[0].duration,12);assert.equal(voiceHarness.workspace.callLogs[0].outcome,'Voicemail');assert.equal(voiceHarness.workspace.callLogs[0].detectedResult,'Voicemail');assert.equal(voiceHarness.workspace.voicePilotHistory[0].outcome,'voicemail');assert.equal(voiceHarness.workspace.leads[0].stage,'Follow-up');
});
