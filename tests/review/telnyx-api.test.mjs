import test from 'node:test';
import assert from 'node:assert/strict';

process.env.TELNYX_API_KEY='KEYtest_secret';
process.env.KV_REST_API_URL='https://kv.test';
process.env.KV_REST_API_TOKEN='kv-token';
process.env.TELNYX_WEBHOOK_BASE_URL='https://pacifica.test';
delete process.env.TELNYX_PUBLIC_KEY;

const store=new Map();
let telnyxCalls=[];
let telnyxReplies={};
const realFetch=globalThis.fetch;
function redis(command){
  const [name,key,...rest]=command;
  if(name==='GET')return store.has(key)?store.get(key):null;
  if(name==='SET'){if(rest.includes('NX')&&store.has(key))return null;store.set(key,rest[0]);return 'OK'}
  if(name==='DEL'){store.delete(key);return 1}
  if(name==='SADD'){const set=new Set(JSON.parse(store.get(key)||'[]'));set.add(rest[0]);store.set(key,JSON.stringify([...set]));return 1}
  if(name==='SREM'){const set=new Set(JSON.parse(store.get(key)||'[]'));set.delete(rest[0]);store.set(key,JSON.stringify([...set]));return 1}
  if(name==='SMEMBERS')return JSON.parse(store.get(key)||'[]');
  if(name==='SPOP'){const items=JSON.parse(store.get(key)||'[]');const item=items.shift();store.set(key,JSON.stringify(items));return item??null}
  throw new Error(`unexpected redis ${name}`);
}
globalThis.fetch=async(input,init={})=>{
  const url=String(input);
  if(url.startsWith('https://kv.test'))return Response.json({result:redis(JSON.parse(init.body))});
  if(url.startsWith('https://api.telnyx.com/v2')){
    const path=url.slice('https://api.telnyx.com/v2'.length);
    const method=init.method||'GET';
    const body=init.body?JSON.parse(init.body):undefined;
    telnyxCalls.push({method,path,body});
    const key=`${method} ${path.split('?')[0]}`;
    const reply=telnyxReplies[key];
    if(!reply)return Response.json({errors:[{title:`no fake for ${key}`}]},{status:404});
    const value=typeof reply==='function'?reply({method,path,body}):reply;
    if(typeof value==='string')return new Response(value,{status:200,headers:{'Content-Type':'text/plain'}});
    return Response.json(value.body??value,{status:value.status??200});
  }
  return realFetch(input,init);
};

const telnyx=await import('../../app/lib/telnyx.ts');
const numbersRoute=await import('../../app/api/phone/numbers/route.ts');
const messagesRoute=await import('../../app/api/telnyx/messages/route.ts');
const voiceRoute=await import('../../app/api/telnyx/voice/route.ts');
const tokenRoute=await import('../../app/api/phone/token/route.ts');
const callsRoute=await import('../../app/api/telnyx/calls/route.ts');
const recordingsRoute=await import('../../app/api/phone/recordings/route.ts');
const outbound=await import('../../app/lib/outbound-sms.ts');
const assignments=await import('../../app/lib/phone-assignments.ts');

function setupReplies(){
  telnyxReplies={
    'POST /outbound_voice_profiles':{data:{id:'ovp_1'}},
    'POST /texml_applications':{data:{id:'texml_1'}},
    'POST /messaging_profiles':{data:{id:'mp_1'}},
    'GET /available_phone_numbers':{data:[
      {phone_number:'+17475550101',region_information:[{region_type:'rate_center',region_name:'SHERMAN OAKS'},{region_type:'state',region_name:'CA'}],cost_information:{monthly_cost:'1.00',upfront_cost:'1.00',currency:'USD'},features:[{name:'sms'},{name:'voice'}]},
      {phone_number:'+17475550199',region_information:[],cost_information:{monthly_cost:'25.00',upfront_cost:'0',currency:'USD'},features:[{name:'sms'},{name:'voice'}]},
      {phone_number:'+17475550177',region_information:[],cost_information:{monthly_cost:'1.00',upfront_cost:'0',currency:'USD'},features:[{name:'voice'}]},
    ]},
    'POST /number_orders':({body})=>({data:{id:'order_1',status:'success',requirements_met:true,phone_numbers:[{phone_number:body.phone_numbers[0].phone_number,status:'success'}]}}),
  };
}
function reset(){store.clear();telnyxCalls=[];setupReplies();globalThis.testAccess=undefined;globalThis.testSettled=[];globalThis.testWorkspace={profile:{businessName:'Test Agency'},leads:[{id:1,name:'Ana',phone:'+18185550100',communications:[]}]}}
const post=(route,body)=>route.POST(new Request('https://pacifica.test/api/phone/numbers',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}));

test('webhook signatures: valid Ed25519 passes, tampered or stale fails',async()=>{
  const pair=await crypto.subtle.generateKey({name:'Ed25519'},true,['sign','verify']);
  const publicKey=Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64');
  const body='{"data":{"event_type":"message.received"}}';
  const timestamp=String(Math.floor(Date.now()/1000));
  const signature=Buffer.from(await crypto.subtle.sign('Ed25519',pair.privateKey,new TextEncoder().encode(`${timestamp}|${body}`))).toString('base64');
  const headers=new Headers({'telnyx-signature-ed25519':signature,'telnyx-timestamp':timestamp});
  assert.equal(await telnyx.verifyTelnyxSignature(body,headers,publicKey),true);
  assert.equal(await telnyx.verifyTelnyxSignature(body+' ',headers,publicKey),false);
  assert.equal(await telnyx.verifyTelnyxSignature(body,headers,publicKey,Date.now()+10*60_000),false);
  assert.equal(await telnyx.verifyTelnyxSignature(body,headers,''),false);
});

test('self-serve: search hides pricey and text-less numbers; buying needs confirmation and the current price',async()=>{
  reset();
  const status=await (await numbersRoute.GET()).json();
  assert.equal(status.canBuy,true);
  const search=await (await post(numbersRoute,{action:'search',areaCode:'747'})).json();
  assert.deepEqual(search.numbers.map(item=>item.phoneNumber),['+17475550101']);
  assert.equal(search.numbers[0].monthlyCost,'1.00');
  assert.equal((await post(numbersRoute,{action:'buy',phoneNumber:'+17475550101',monthlyCost:'1.00',upfrontCost:'1.00'})).status,400);
  const changed=await post(numbersRoute,{action:'buy',phoneNumber:'+17475550101',monthlyCost:'0.50',upfrontCost:'1.00',confirmed:true});
  assert.equal(changed.status,409);
  assert.equal(telnyxCalls.some(call=>call.path==='/number_orders'),false,'no order when the price changed');
  const pricey=await post(numbersRoute,{action:'buy',phoneNumber:'+17475550199',monthlyCost:'25.00',upfrontCost:'0',confirmed:true});
  assert.equal(pricey.status,409);
  assert.equal(telnyxCalls.some(call=>call.path==='/number_orders'),false,'no order for a premium number');
});

test('self-serve: buying orders once, points the number at Pacifica, and saves it to the workspace',async()=>{
  reset();
  const response=await post(numbersRoute,{action:'buy',phoneNumber:'(747) 555-0101',monthlyCost:'1.00',upfrontCost:'1.00',confirmed:true});
  const body=await response.json();
  assert.equal(response.status,200,body.error);
  assert.equal(body.phoneNumber,'+17475550101');
  const order=telnyxCalls.find(call=>call.path==='/number_orders');
  assert.deepEqual(order.body.phone_numbers,[{phone_number:'+17475550101'}]);
  assert.equal(order.body.connection_id,'texml_1');
  assert.equal(order.body.messaging_profile_id,'mp_1');
  const texml=telnyxCalls.find(call=>call.path==='/texml_applications');
  assert.match(texml.body.voice_url,/^https:\/\/pacifica\.test\/api\/telnyx\/voice\?k=[0-9a-f]{32}$/);
  assert.equal(texml.body.outbound.outbound_voice_profile_id,'ovp_1');
  const profile=telnyxCalls.find(call=>call.path==='/messaging_profiles');
  assert.match(profile.body.webhook_url,/\/api\/telnyx\/messages\?k=/);
  const saved=await assignments.phoneAssignmentForWorkspace('ws_test');
  assert.equal(saved.provider,'telnyx');
  assert.equal(saved.phoneNumber,'+17475550101');
  assert.equal((await assignments.phoneAssignmentForNumber('+17475550101')).workspaceId,'ws_test');
  const again=await post(numbersRoute,{action:'buy',phoneNumber:'+17475550101',monthlyCost:'1.00',upfrontCost:'1.00',confirmed:true});
  assert.equal(again.status,409);
  assert.equal(telnyxCalls.filter(call=>call.path==='/number_orders').length,1);
  assert.equal((await (await numbersRoute.GET()).json()).canBuy,false);
});

test('self-serve: only the workspace owner can buy',async()=>{
  reset();
  globalThis.testAccess={allowed:true,role:'manager',userId:'ws_test',email:'agent@example.com'};
  assert.equal((await post(numbersRoute,{action:'search',areaCode:'747'})).status,403);
  assert.equal((await (await numbersRoute.GET()).json()).canBuy,false);
});

async function connectedWorkspace(smsStatus='registration-required'){
  reset();
  await assignments.savePhoneAssignment({provider:'telnyx',workspaceId:'ws_test',workspaceEmail:'owner@example.com',workspaceName:'Test',phoneNumber:'+17477660422',phoneSid:'num_1',smsStatus,assignedAt:new Date().toISOString(),assignedBy:'test'});
  await assignments.telephonySet('telnyx:setup',JSON.stringify({messagingProfileId:'mp_1',texmlAppId:'texml_1',outboundVoiceProfileId:'ovp_1'}));
}

test('incoming texts need the signature or URL secret, then land on the contact',async()=>{
  await connectedWorkspace();
  const event={data:{event_type:'message.received',payload:{id:'msg_in_1',direction:'inbound',text:'Hi, is my policy active?',from:{phone_number:'+18185550100'},to:[{phone_number:'+17477660422'}]}}};
  const forged=await messagesRoute.POST(new Request('https://pacifica.test/api/telnyx/messages',{method:'POST',body:JSON.stringify(event)}));
  assert.equal(forged.status,403);
  assert.equal(globalThis.testWorkspace.leads[0].communications.length,0);
  const secret=await telnyx.telnyxUrlSecret('messages');
  const accepted=await messagesRoute.POST(new Request(`https://pacifica.test/api/telnyx/messages?k=${secret}`,{method:'POST',body:JSON.stringify(event)}));
  assert.equal(accepted.status,200);
  const saved=globalThis.testWorkspace.leads[0].communications[0];
  assert.equal(saved.provider,'telnyx');
  assert.equal(saved.direction,'inbound');
  assert.equal(saved.body,'Hi, is my policy active?');
  await messagesRoute.POST(new Request(`https://pacifica.test/api/telnyx/messages?k=${secret}`,{method:'POST',body:JSON.stringify(event)}));
  assert.equal(globalThis.testWorkspace.leads[0].communications.length,1,'a repeated webhook is not saved twice');
});

test('texts send through Telnyx from the workspace number and delivery updates the status',async()=>{
  await connectedWorkspace('registered');
  telnyxReplies['POST /messages']={data:{id:'msg_out_1',to:[{status:'queued'}],cost:{amount:'0.0040'}}};
  const result=await outbound.sendOutboundSms({workspaceId:'ws_test',to:'8185550100',body:'Your quote is ready.'});
  assert.equal(result.provider,'telnyx');
  const sent=telnyxCalls.find(call=>call.path==='/messages');
  assert.equal(sent.body.from,'+17477660422');
  assert.equal(sent.body.to,'+18185550100');
  assert.equal(sent.body.text,'Your quote is ready.');
  assert.equal(sent.body.messaging_profile_id,'mp_1');
  assert.match(sent.body.webhook_url,/workspace=ws_test/);
  assert.equal(globalThis.testWorkspace.leads[0].communications[0].providerId,'msg_out_1');
  const secret=await telnyx.telnyxUrlSecret('messages');
  await messagesRoute.POST(new Request(`https://pacifica.test/api/telnyx/messages?k=${secret}&workspace=ws_test`,{method:'POST',body:JSON.stringify({data:{event_type:'message.finalized',payload:{id:'msg_out_1',to:[{status:'delivered'}]}}})}));
  assert.equal(globalThis.testWorkspace.leads[0].communications[0].status,'delivered');
});

test('texting stays off until the number is registered',async()=>{
  await connectedWorkspace();
  await assert.rejects(outbound.sendOutboundSms({workspaceId:'ws_test',to:'8185550100',body:'Hello'}),/registration/i);
  assert.equal(telnyxCalls.some(call=>call.path==='/messages'),false);
});

test('browser login: one credential connection per workspace with caller ID locked to its number',async()=>{
  await connectedWorkspace();
  telnyxReplies['POST /credential_connections']={data:{id:'cc_1'}};
  telnyxReplies['POST /telephony_credentials']={data:{id:'cred_1',sip_username:'gencredABC123'}};
  telnyxReplies['POST /telephony_credentials/cred_1/token']='aaa.bbb.ccc';
  const response=await tokenRoute.GET(new Request('https://pacifica.test/api/phone/token'));
  const body=await response.json();
  assert.equal(response.status,200,body.error);
  assert.equal(body.provider,'telnyx');
  assert.equal(body.token,'aaa.bbb.ccc');
  assert.equal(body.phoneNumber,'+17477660422');
  const connection=telnyxCalls.find(call=>call.path==='/credential_connections');
  assert.equal(connection.body.outbound.ani_override,'+17477660422');
  assert.equal(connection.body.outbound.ani_override_type,'always');
  assert.equal(connection.body.outbound.outbound_voice_profile_id,'ovp_1');
  await tokenRoute.GET(new Request('https://pacifica.test/api/phone/token'));
  assert.equal(telnyxCalls.filter(call=>call.path==='/credential_connections').length,1,'reuses the login');
});

test('incoming calls ring the workspace browser login; unknown numbers get a message',async()=>{
  await connectedWorkspace();
  const secret=await telnyx.telnyxUrlSecret('voice');
  const call=(to,k=secret)=>voiceRoute.POST(new Request(`https://pacifica.test/api/telnyx/voice?k=${k}`,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({CallSid:'v3:abc',From:'+18185550100',To:to,Direction:'inbound'}).toString()}));
  assert.equal((await call('+17477660422','wrong')).status,403);
  let text=await (await call('+17477660422')).text();
  assert.match(text,/<Say>/,'no browser login yet');
  await assignments.telephonySet('telnyx:login:ws_test',JSON.stringify({workspaceId:'ws_test',phoneNumber:'+17477660422',connectionId:'cc_1',credentialId:'cred_1',sipUsername:'gencredABC123'}));
  text=await (await call('+17477660422')).text();
  assert.match(text,/<Dial callerId="\+18185550100"[^>]*><Sip>sip:gencredABC123@sip\.telnyx\.com<\/Sip><\/Dial>/);
});

test('connecting an existing number fixes "Forward Only" and the missing messaging profile',async()=>{
  await connectedWorkspace();
  const number={id:'num_1',phone_number:'+17477660422',connection_id:'fwd_9',connection_name:'Forward Only',messaging_profile_id:null};
  const setup=await telnyx.telnyxSetup();
  assert.deepEqual(telnyx.telnyxNumberProblems(number,setup),['calls go to "Forward Only" instead of Pacifica','no messaging profile, so texts can\'t be sent or received']);
  telnyxReplies['PATCH /phone_numbers/num_1']={data:{}};
  telnyxReplies['PATCH /phone_numbers/num_1/messaging']={data:{}};
  const fixed=await telnyx.attachTelnyxNumber(number,setup);
  assert.deepEqual(telnyx.telnyxNumberProblems(fixed,setup),[]);
  assert.equal(telnyxCalls.find(call=>call.path==='/phone_numbers/num_1').body.connection_id,'texml_1');
  assert.equal(telnyxCalls.find(call=>call.path==='/phone_numbers/num_1/messaging').body.messaging_profile_id,'mp_1');
});

test('recording: only a live call of this workspace records, and the saved recording lands on the call log',async()=>{
  reset();globalThis.testWorkspace.callLogs=[{id:'log1',callSid:'v3:call_abc123456',name:'Ana',phone:'+18185550100',startedAt:new Date().toISOString(),duration:0}];
  const json=body=>new Request('https://pacifica.test/api/phone/recordings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await recordingsRoute.POST(json({action:'start',callSid:'v3:call_abc123456',leadId:1,consentConfirmed:true}))).status,409);
  await telnyx.saveTelnyxLiveCall({callControlId:'v3:call_abc123456',workspaceId:'other_ws',direction:'outgoing',from:'+17477660422',to:'+18185550100',startedAt:new Date().toISOString()});
  assert.equal((await recordingsRoute.POST(json({action:'start',callSid:'v3:call_abc123456',leadId:1,consentConfirmed:true}))).status,403);
  await telnyx.saveTelnyxLiveCall({callControlId:'v3:call_abc123456',workspaceId:'ws_test',direction:'outgoing',from:'+17477660422',to:'+18185550100',startedAt:new Date().toISOString()});
  assert.equal((await recordingsRoute.POST(json({action:'start',callSid:'v3:call_abc123456',leadId:1}))).status,400);
  telnyxReplies['POST /calls/v3%3Acall_abc123456/actions/record_start']={data:{result:'ok'}};
  const started=await recordingsRoute.POST(json({action:'start',callSid:'v3:call_abc123456',leadId:1,consentConfirmed:true}));
  assert.equal(started.status,200);
  const start=telnyxCalls.find(call=>call.path.endsWith('/actions/record_start'));
  assert.equal(start.body.format,'mp3');assert.equal(start.body.play_beep,true);
  const recordingId='3fa85f64-5717-4562-b3fc-2c963f66afa6';
  const event={data:{event_type:'call.recording.saved',payload:{call_control_id:'v3:call_abc123456',recording_id:recordingId,client_state:start.body.client_state}}};
  const forged=await callsRoute.POST(new Request('https://pacifica.test/api/telnyx/calls',{method:'POST',body:JSON.stringify(event)}));
  assert.equal(forged.status,403);
  const secret=await telnyx.telnyxUrlSecret('calls');
  globalThis.testAfterResponseJobs=[];
  assert.equal((await callsRoute.POST(new Request(`https://pacifica.test/api/telnyx/calls?k=${secret}`,{method:'POST',body:JSON.stringify(event)}))).status,200);
  const log=globalThis.testWorkspace.callLogs.find(item=>item.callSid==='v3:call_abc123456');
  assert.equal(log.recordingSid,recordingId);assert.equal(log.recordingStatus,'completed');assert.equal(log.recordingUrl,`/api/phone/recordings?id=${recordingId}`);
});

test('auto: a workspace without a number gets one ordinary local number, assigned at once, never a second',async()=>{
  reset();
  const response=await post(numbersRoute,{action:'auto',areaCode:'747'});
  const body=await response.json();
  assert.equal(response.status,200,body.error);
  assert.equal(body.created,true);
  assert.equal(body.phoneNumber,'+17475550101','skips the $25 number and the one that can\'t text');
  assert.equal((await assignments.phoneAssignmentForWorkspace('ws_test')).phoneNumber,'+17475550101');
  const again=await (await post(numbersRoute,{action:'auto'})).json();
  assert.equal(again.created,false);
  assert.equal(telnyxCalls.filter(call=>call.path==='/number_orders').length,1);
});

test('auto: only the workspace owner gets a number bought',async()=>{
  reset();
  globalThis.testAccess={allowed:true,role:'manager',userId:'ws_test',email:'agent@example.com'};
  assert.equal((await post(numbersRoute,{action:'auto'})).status,403);
  assert.equal(telnyxCalls.some(call=>call.path==='/number_orders'),false);
});

const provisioning=await import('../../app/lib/phone-provisioning.ts');

test('teammates: each gets their own number and calls out on it; the owner keeps the workspace number',async()=>{
  await connectedWorkspace();
  const {assignment,created}=await provisioning.provisionWorkspaceNumber({workspaceId:'ws_test',memberId:'user_agent',email:'agent@example.com',name:'Agent'},{phone:'+17477660422'},'auto:teammate');
  assert.equal(created,true);
  assert.equal(assignment.memberId,'user_agent');
  assert.equal((await assignments.phoneAssignmentForWorkspace('ws_test')).phoneNumber,'+17477660422','owner line untouched');
  assert.equal((await assignments.phoneAssignmentForMember('ws_test','user_agent')).phoneNumber,assignment.phoneNumber);
  assert.equal((await assignments.phoneAssignmentForMember('ws_test','user_nobody')).phoneNumber,'+17477660422','falls back to the workspace number');
  assert.equal((await assignments.phoneAssignmentForNumber(assignment.phoneNumber)).workspaceId,'ws_test','texts and calls to it land in the workspace');
  telnyxReplies['POST /credential_connections']={data:{id:'cc_agent'}};
  telnyxReplies['POST /telephony_credentials']={data:{id:'cred_agent',sip_username:'agentSIP'}};
  telnyxReplies['POST /telephony_credentials/cred_agent/token']='aaa.bbb.ccc';
  globalThis.testAccess={allowed:true,role:'agent',userId:'ws_test',accountUserId:'user_agent',email:'agent@example.com'};
  const body=await (await tokenRoute.GET(new Request('https://pacifica.test/api/phone/token'))).json();
  assert.equal(body.phoneNumber,assignment.phoneNumber);
  assert.equal(telnyxCalls.find(call=>call.path==='/credential_connections').body.outbound.ani_override,assignment.phoneNumber,'caller ID is the teammate\'s own');
  assert.equal(await telnyx.telnyxWorkspaceForConnection('cc_agent'),'ws_test','call events still belong to the workspace');
});

test('teammates: a call to their number rings their own login',async()=>{
  await connectedWorkspace();
  await assignments.savePhoneAssignment({provider:'telnyx',workspaceId:'ws_test',memberId:'user_agent',workspaceEmail:'agent@example.com',workspaceName:'Agent',phoneNumber:'+17475550101',phoneSid:'num_2',smsStatus:'registration-required',assignedAt:'',assignedBy:'test'});
  await assignments.telephonySet('telnyx:login:ws_test',JSON.stringify({workspaceId:'ws_test',phoneNumber:'+17477660422',connectionId:'cc_1',credentialId:'cred_1',sipUsername:'ownerSIP'}));
  const secret=await telnyx.telnyxUrlSecret('voice');
  const call=to=>voiceRoute.POST(new Request(`https://pacifica.test/api/telnyx/voice?k=${secret}`,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({CallSid:'v3:abc',From:'+18185550100',To:to}).toString()}));
  assert.match(await (await call('+17475550101')).text(),/sip:ownerSIP@/,'rings the workspace until the teammate has signed in once');
  await assignments.telephonySet('telnyx:login:ws_test_user_agent',JSON.stringify({workspaceId:'ws_test',phoneNumber:'+17475550101',connectionId:'cc_agent',credentialId:'cred_agent',sipUsername:'agentSIP'}));
  assert.match(await (await call('+17475550101')).text(),/sip:agentSIP@/);
  assert.match(await (await call('+17477660422')).text(),/sip:ownerSIP@/);
});

test('teammates: a removed teammate\'s number is reused for the next one instead of buying another',async()=>{
  await connectedWorkspace();
  const first=(await provisioning.provisionWorkspaceNumber({workspaceId:'ws_test',memberId:'user_a',email:'a@example.com'},{},'auto:teammate')).assignment;
  await assignments.retireMemberLine('ws_test','user_a');
  assert.equal(await assignments.phoneAssignmentForLine('ws_test','user_a'),null);
  const second=await provisioning.provisionWorkspaceNumber({workspaceId:'ws_test',memberId:'user_b',email:'b@example.com'},{},'auto:teammate');
  assert.equal(second.assignment.phoneNumber,first.phoneNumber);
  assert.equal(telnyxCalls.filter(call=>call.path==='/number_orders').length,1,'only one number ever bought');
});

test('teammates: texts they send by hand go out from their own number',async()=>{
  await connectedWorkspace('registered');
  await assignments.savePhoneAssignment({provider:'telnyx',workspaceId:'ws_test',memberId:'user_agent',workspaceEmail:'agent@example.com',workspaceName:'Agent',phoneNumber:'+17475550101',phoneSid:'num_2',smsStatus:'registered',assignedAt:'',assignedBy:'test'});
  assert.equal((await outbound.outboundSmsStatus('ws_test','','user_agent')).from,'+17475550101');
  assert.equal((await outbound.outboundSmsStatus('ws_test')).from,'+17477660422');
});
