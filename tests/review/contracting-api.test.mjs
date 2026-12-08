// Contracting API: server-resolved identity, tenant isolation, role filtering, origin checks and the audit chain.
// Storage is an in-memory fake of the Redis REST API; all people and records are fictional.
import test from 'node:test';
import assert from 'node:assert/strict';
import {GET,POST} from '../../app/api/contracting/route.ts';
import {verifyChain} from '../../app/lib/contracting/audit.ts';
import {auditKey,contractingKey} from '../../app/lib/contracting/store.ts';

const store=new Map(),lists=new Map();
let failNextSave=0;
function setup(){
  store.clear();lists.clear();failNextSave=0;globalThis.contractingEnabled=true;
  process.env.KV_REST_API_URL='https://kv.example.test';process.env.KV_REST_API_TOKEN='test-only';
  globalThis.fetch=async(url,init)=>{
    assert.equal(url,'https://kv.example.test');
    const c=JSON.parse(init.body);
    if(c[0]==='GET')return Response.json({result:store.get(c[1])??null});
    if(c[0]==='LRANGE'){const l=lists.get(c[1])??[];return Response.json({result:l.slice(Math.max(0,l.length+Number(c[2])))})}
    if(c[0]==='EVAL'){
      const [, , , stateKey, listKey, before, after, mode, ...events]=c;
      if(failNextSave>0){failNextSave--;store.set(stateKey,JSON.stringify({...JSON.parse(store.get(stateKey)||after),bumped:true}));return Response.json({result:0})}
      if((mode==='create'&&!store.has(stateKey))||store.get(stateKey)===before){store.set(stateKey,after);lists.set(listKey,[...(lists.get(listKey)??[]),...events]);return Response.json({result:1})}
      return Response.json({result:0});
    }
    throw Error('Unexpected storage command '+c[0]);
  };
}
const as=(accountUserId,workspace='ws-a',role='owner')=>{globalThis.contractingAccess={allowed:true,userId:workspace,accountUserId,email:accountUserId+'@example.test',displayName:accountUserId,role}};
const post=(body,origin='https://crm.example.test')=>POST(new Request('https://crm.example.test/api/contracting',{method:'POST',headers:{'Content-Type':'application/json',origin},body:JSON.stringify(body)}));
const get=async()=>{const r=await GET();return {status:r.status,body:await r.json()}};
const answers={legalName:'Pat Fictional',email:'pat@example.test',phone:'555-0100',residentState:'CA',npn:'1234567',requestedLines:['life'],requestedStates:['CA'],
  hasEntity:'no',disclosureRegulatory:'yes',disclosureCriminal:'no',disclosureDebt:'no',disclosureDetail:'Fictional restricted explanation',attestTrue:true,attestNoAuthority:true};

test('is off unless the platform switch is on, and needs a signed-in session',async()=>{
  setup();globalThis.contractingEnabled=false;as('ws-a');
  assert.equal((await get()).status,404);
  globalThis.contractingEnabled=true;globalThis.contractingAccess={allowed:false,role:'signed-out',userId:'',accountUserId:''};
  assert.equal((await get()).status,401);
  assert.equal((await post({type:'producer.start'})).status,401);
});

test('rejects cross-origin posts, non-JSON, and unknown actions',async()=>{
  setup();as('ws-a');
  assert.equal((await post({type:'producer.start'},'https://evil.example')).status,403);
  const r=await POST(new Request('https://crm.example.test/api/contracting',{method:'POST',headers:{'Content-Type':'text/plain'},body:'x'}));
  assert.equal(r.status,415);
  assert.equal((await post({type:'nope'})).status,403);
  assert.equal(store.size,0,'nothing was written');
});

test('A01/A02: applicants see only themselves; other tenants and other producers are invisible',async()=>{
  setup();
  as('pat','ws-a','agent');
  assert.equal((await post({type:'producer.start'})).status,200);
  assert.equal((await post({type:'application.submit',answers})).status,200);
  as('sam','ws-a','agent');
  await post({type:'producer.start'});
  const sam=(await get()).body;
  assert.deepEqual(sam.roles,['applicant']);
  assert.equal(sam.producers.length,1);
  assert.equal(sam.producers[0].userId,'sam');
  assert.equal(sam.applications.length,1);
  assert.deepEqual(sam.audit,[],'applicants get no audit log');
  const denied=await post({type:'application.review',applicationId:'anything',to:'approved',reason:'x',expectedVersion:1});
  assert.equal(denied.status,403);
  as('ws-b','ws-b','owner');
  const other=(await get()).body;
  assert.equal(other.producers.length,0,'workspace b sees nothing from workspace a');
  const cross=await post({type:'application.review',applicationId:(JSON.parse(store.get(contractingKey('ws-a')))).applications[0].id,to:'approved',reason:'x',expectedVersion:2});
  assert.equal(cross.status,404,'ids from another tenant do not resolve');
  assert.equal(JSON.parse(store.get(contractingKey('ws-a'))).applications[0].status,'submitted');
});

test('restricted disclosure answers are hidden from staff without compliance access',async()=>{
  setup();
  as('pat','ws-a','agent');await post({type:'producer.start'});await post({type:'application.submit',answers});
  as('ws-a','ws-a','owner');
  await post({type:'role.grant',userId:'lee',role:'licensing_specialist',reason:'Licensing lead'});
  const ownerView=(await get()).body;
  assert.equal(ownerView.applications[0].snapshots[0].answers.disclosureDetail,'Fictional restricted explanation');
  as('lee','ws-a','agent');
  const lee=(await get()).body;
  assert.deepEqual(lee.roles,['licensing_specialist']);
  assert.equal(lee.applications[0].snapshots[0].answers.disclosureDetail,'[restricted]');
  assert.deepEqual(lee.decisions,[],'owner decisions are owner-only');
  as('pat','ws-a','agent');
  assert.equal((await get()).body.applications[0].snapshots[0].answers.disclosureDetail,'Fictional restricted explanation','the applicant sees their own answer');
});

test('every change lands in a verifiable audit chain, written atomically with the state',async()=>{
  setup();as('ws-a');
  await post({type:'settings.update',verificationFreshnessDays:30});
  await post({type:'entity.save',legalName:'Fictional Agency LLC',entityType:'LLC',residentState:'CA',status:'draft'});
  const bad=await post({type:'entity.save',legalName:'',entityType:'LLC',residentState:'CA'});
  assert.equal(bad.status,400);
  const events=lists.get(auditKey('ws-a')).map(e=>JSON.parse(e));
  assert.equal(events.length,2,'a rejected change writes no audit entry');
  assert.equal(await verifyChain(events),null);
  const view=(await get()).body;
  assert.equal(view.audit[0].action,'entity.save','newest first');
  assert.equal(JSON.parse(store.get(contractingKey('ws-a'))).auditHead.count,2);
});

test('a concurrent change makes the save retry on fresh data instead of overwriting it',async()=>{
  setup();as('ws-a');
  await post({type:'settings.update',verificationFreshnessDays:30});
  failNextSave=1;
  const r=await post({type:'settings.update',verificationFreshnessDays:45});
  assert.equal(r.status,200);
  const saved=JSON.parse(store.get(contractingKey('ws-a')));
  assert.equal(saved.settings.verificationFreshnessDays,45);
  assert.equal(saved.bumped,true,'the other writer’s change was kept');
});

test('demonstration data is fictional, owner-only, and never authorizes activity',async()=>{
  setup();
  as('pat','ws-a','agent');
  assert.equal((await post({type:'demo.load'})).status,403);
  as('ws-a');
  assert.equal((await post({type:'demo.load'})).status,200);
  const view=(await get()).body;
  assert.ok(view.producers.every(p=>p.synthetic&&/fictional/.test(p.legalName)));
  assert.equal(Object.values(view.producerReadiness).reduce((n,r)=>n+r.allowed,0),0,'nothing is allowed from fictional records');
  process.env.CONTRACTING_ALLOW_DEMO='false';
  setup();as('ws-a');
  assert.equal((await post({type:'demo.load'})).status,403);
  delete process.env.CONTRACTING_ALLOW_DEMO;
});
