import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
// Fake Upstash: plain GET, and the "unless unchanged" script (returns [sha] when the caller's hash still matches).
function redisReply(body,raw,calls){const command=JSON.parse(body);calls?.push(command[0]);if(command[0]==='GET')return Response.json({result:raw});
 assert.equal(command[0],'EVAL');if(raw===null)return Response.json({result:null});const sha=createHash('sha1').update(raw).digest('hex');
 return Response.json({result:command[4]===sha?[sha]:[sha,raw]});}
import {GET,PUT} from '../../app/api/crm/workspace/route.ts';

function setup(t,values={}){
 const names=['KV_REST_API_URL','KV_REST_API_TOKEN','UPSTASH_REDIS_REST_URL','UPSTASH_REDIS_REST_TOKEN','PACIFICA_HOSTING'];
 const previous=Object.fromEntries(names.map(name=>[name,process.env[name]]));
 for(const name of names){if(values[name]===undefined)delete process.env[name];else process.env[name]=values[name];}
 globalThis.workspaceAccess={allowed:true,userId:'tenant',email:'owner@example.test',role:'owner'};
 globalThis.workspaceAuthError=false;
 const logs=[];t.mock.method(console,'error',(...values)=>logs.push(values));
 t.after(()=>{for(const name of names){if(previous[name]===undefined)delete process.env[name];else process.env[name]=previous[name];}delete globalThis.workspaceAccess;delete globalThis.workspaceAuthError;});
 return logs;
}
const request=()=>new Request('https://example.test/api/crm/workspace');
test('missing production storage returns a actionable code and reference, never found:false',async t=>{
 const logs=setup(t,{PACIFICA_HOSTING:'1'});const response=await GET(request()),data=await response.json();
 assert.equal(response.status,503);assert.equal(data.code,'STORAGE_NOT_CONFIGURED');assert.equal(data.found,undefined);
 assert.match(data.requestId,/^[a-f0-9-]{36}$/);assert.equal(logs[0][1].requestId,data.requestId);
 assert.equal(response.headers.get('cache-control'),'no-store');
});
test('signed-out and access-paused responses are distinct and cannot read or write storage',async t=>{
 setup(t);t.mock.method(globalThis,'fetch',()=>assert.fail('No storage request allowed'));
 for(const [role,status,code] of [['signed-out',401,'SIGN_IN_REQUIRED'],['access-paused',403,'ACCESS_REQUIRED']]){
  globalThis.workspaceAccess={allowed:false,role};
  const response=await GET(request());assert.equal(response.status,status);assert.equal((await response.json()).code,code);
  assert.equal((await PUT(new Request(request(),{method:'PUT',body:'{}'}))).status,status);
 }
});
test('unexpected identity exceptions are handled without returning or logging private provider text',async t=>{
 const logs=setup(t);globalThis.workspaceAuthError=true;
 const response=await GET(request());assert.equal(response.status,500);
 assert.equal((await response.json()).code,'WORKSPACE_UNAVAILABLE');assert.doesNotMatch(JSON.stringify(logs),/Private provider/);
});
test('valid tenant reads keep conditional caching and missing records stay explicitly empty',async t=>{
 setup(t,{KV_REST_API_URL:'https://storage.example.test',KV_REST_API_TOKEN:'test'});
 let raw=JSON.stringify({leads:[{id:1,name:'Keep me'}],callLogs:[],profile:{}});
 const calls=[];t.mock.method(globalThis,'fetch',async(_url,options)=>{assert.equal(JSON.parse(options.body).includes('pacifica:v2:workspace:tenant'),true);return redisReply(options.body,raw,calls)});
 const response=await GET(request()),etag=response.headers.get('etag');assert.ok(etag);
 assert.equal((await response.json()).leads[0].name,'Keep me');
 const unchanged=await GET(new Request(request(),{headers:{'If-None-Match':etag}}));assert.equal(unchanged.status,304);assert.equal(await unchanged.text(),'');
 assert.deepEqual(calls,['GET','EVAL']);assert.equal(unchanged.headers.get('etag'),etag); // the unchanged poll never pulled the workspace out of storage
 raw=null;const missing=await GET(request());assert.equal(missing.status,200);assert.equal((await missing.json()).found,false);
 raw='{broken';const invalid=await GET(request());assert.equal(invalid.status,500);assert.equal((await invalid.json()).code,'WORKSPACE_DATA_INVALID');
});
test('reads leave out server-only data, keep phone calendar items, and ignore server-only changes for caching',async t=>{
 setup(t,{KV_REST_API_URL:'https://storage.example.test',KV_REST_API_TOKEN:'test'});
 const base={leads:[{id:1,name:'Keep me'}],callLogs:[],profile:{},officeItems:[{id:'c1',leadId:0,kind:'appointment',title:'Renewal call',dueAt:'2026-11-10T17:00:00.000Z',amount:0,status:'open',reminderAt:'',reminderState:'off'}]};
 let stored={...base,voicePilotHistory:[{id:'v1'}],minerState:{searches:[]},quoteIntake:{links:[],submissions:[]},
  documentInsights:[{id:'d1'}],aiControl:{},conversationCalendar:{},noteReminders:[],smsLedger:{}};
 t.mock.method(globalThis,'fetch',async(_url,options)=>redisReply(options.body,JSON.stringify(stored)));
 const response=await GET(request()),data=await response.json(),etag=response.headers.get('etag');
 assert.equal(data.leads[0].name,'Keep me');
 assert.equal(data.officeItems[0].title,'Renewal call');
 for(const key of ['voicePilotHistory','minerState','quoteIntake','documentInsights','aiControl','conversationCalendar','noteReminders','smsLedger'])
  assert.equal(key in data,false,key);
 // A background job changing server-only data does not force clients to download the workspace again.
 stored={...stored,voicePilotHistory:[{id:'v1'},{id:'v2'}],quoteIntake:{links:[],submissions:[{id:'q1',details:{}}]}};
 const again=await GET(new Request('https://example.test/api/crm/workspace',{headers:{'If-None-Match':etag}}));
 assert.equal(again.status,304);
 // That 304 carries a fresh ETag, so the next poll is answered inside storage again.
 const fresh=again.headers.get('etag');assert.notEqual(fresh,etag);
 assert.equal((await GET(new Request('https://example.test/api/crm/workspace',{headers:{'If-None-Match':fresh}}))).status,304);
 stored={...stored,leads:[{id:1,name:'Changed'}]};
 assert.equal((await GET(new Request('https://example.test/api/crm/workspace',{headers:{'If-None-Match':etag}}))).status,200);
});
test('a storage that cannot run scripts falls back to a plain read instead of failing the load',async t=>{
 setup(t,{KV_REST_API_URL:'https://storage.example.test',KV_REST_API_TOKEN:'test'});
 const raw=JSON.stringify({leads:[{id:1,name:'Keep me'}],callLogs:[],profile:{}});
 t.mock.method(globalThis,'fetch',async(_url,options)=>JSON.parse(options.body)[0]==='EVAL'?Response.json({error:'ERR unknown command'},{status:400}):Response.json({result:raw}));
 const etag=(await GET(request())).headers.get('etag');
 assert.equal((await GET(new Request(request(),{headers:{'If-None-Match':etag}}))).status,304);
});

test('encrypted client balances require the owner and active contact, isolate clients and reject stale receipts', async t=>{
 setup(t,{KV_REST_API_URL:'https://fake.invalid',KV_REST_API_TOKEN:'fixture'});
 const key=process.env.WORKSPACE_ENCRYPTION_KEY;
 t.after(()=>{if(key===undefined)delete process.env.WORKSPACE_ENCRYPTION_KEY;else process.env.WORKSPACE_ENCRYPTION_KEY=key});
 process.env.WORKSPACE_ENCRYPTION_KEY='ce'.repeat(32);
 const api=await import('../../app/api/crm/balances/route.ts');
 const rows=new Map(),people=[{id:1,importedAt:'start'},{id:2,importedAt:'start'}];
 t.mock.method(globalThis,'fetch',async(url,{body})=>{
  assert.equal(url,'https://fake.invalid');
  const [op,...a]=JSON.parse(body);
  if(op==='GET')return Response.json({result:a[0].includes(':workspace:')?JSON.stringify({leads:people,callLogs:[]}):rows.get(a[0])??null});
  assert.equal(op,'EVAL');
  const [,count,client,office,c1,c2,slot,value]=a;
  assert.equal(count,2);
  if(c1!==(rows.get(client)||'')||c2!==(rows.get(office)||''))return Response.json({result:0});
  rows.set(slot===1?client:office,value);return Response.json({result:1});
 });
 const call=(id=1,body)=>api[body?'POST':'GET'](new Request('https://example.invalid/api/crm/balances?client='+id,{method:body?'POST':'GET',headers:{'content-type':'application/json','x-pacifica-workspace':'tenant','x-contact-stamp':'start'},body:body&&JSON.stringify(body)}));
 globalThis.workspaceAccess.accountUserId='other';
 assert.equal((await call()).status,403);
 globalThis.workspaceAccess.accountUserId='tenant';
 const first=await call();assert.match(first.headers.get('cache-control'),/no-store/);
 const charge={revision:(await first.json()).revision,change:{action:'entry',kind:'fee',amount:1234,description:'Sensitive detail'}};
 const updated=await (await call(1,charge)).json();
 assert.equal(updated.ledger.entries[0].amount,1234);
 assert.equal((await call(1,charge)).status,409);
 assert.equal((await (await call(2)).json()).ledger.entries.length,0);
 const style={action:'branding',branding:{recipient:'Test name',link:'',logo:''}};
 assert.equal((await call(1,{revision:updated.revision,change:style})).status,200);
 assert.equal((await (await call(2)).json()).branding.recipient,'Test name');
 assert.ok([...rows.values()].every(r=>r.startsWith('pfenc:v1:')&&!r.includes('Sensitive detail')&&!r.includes('Test name')));
 people[0].deletedAt='2026-12-10';assert.equal((await call()).status,409);
 delete process.env.WORKSPACE_ENCRYPTION_KEY;assert.equal((await call()).status,503);
});
test('an open window refills an empty database with its contacts, opt-outs and settings, even after another device opened first',async t=>{
 const {openDatabase}=await import('../database-helper.mjs');const {cleanWorkspaceProfile}=await import('../../app/lib/workspace-profile.ts');
 setup(t,{UPSTASH_REDIS_REST_URL:'https://redis.example.test',UPSTASH_REDIS_REST_TOKEN:'fake'});
 const database=openDatabase();t.mock.method(globalThis,'fetch',async(_url,init)=>Response.json({result:database.run(JSON.parse(init.body))}));
 const save=async body=>assert.equal((await PUT(new Request(request(),{method:'PUT',body:JSON.stringify(body)}))).status,200);
 const load=async()=>(await GET(request())).json();
 assert.equal((await load()).found,false);
 const empty=cleanWorkspaceProfile({});await save({leads:[],callLogs:[],profile:empty,profileBase:empty});
 // The window that was open all along: its settings are unchanged since its last load, so base and profile are equal.
 const mine=cleanWorkspaceProfile({...empty,agencyName:'Sample Agency',onboardingCompleted:true,callRecordingEnabled:!empty.callRecordingEnabled});
 const leads=[{id:1,name:'Ana Ejemplo',phone:'8185550100',email:'ana@example.test',smsOptOut:true,doNotCall:true,policyNumber:'P-1'},{id:2,name:'Luis Ejemplo',phone:'8185550101',email:'',notes:'Call Monday'}];
 await save({leads,callLogs:[{id:'c1'}],profile:mine,profileBase:mine});
 let now=await load();
 assert.equal(now.leads.length,2);assert.equal(now.leads.find(l=>l.id===1).smsOptOut,true);assert.equal(now.leads.find(l=>l.id===1).doNotCall,true);assert.equal(now.leads.find(l=>l.id===1).policyNumber,'P-1');
 assert.equal(now.profile.onboardingCompleted,true);assert.equal(now.profile.callRecordingEnabled,mine.callRecordingEnabled);assert.equal(now.callLogs.length,1);
 // The empty device saving again must not take anything away.
 await save({leads:[],callLogs:[],profile:empty,profileBase:empty});
 now=await load();assert.equal(now.leads.length,2);assert.equal(now.profile.onboardingCompleted,true);assert.equal(now.profile.callRecordingEnabled,mine.callRecordingEnabled);
});
