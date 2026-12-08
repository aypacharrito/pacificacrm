// Run with: node --import tsx --import ./tests/review/access-policy-loader.mjs --test tests/review/crm-lockdown.test.mjs
// The CRM and its APIs must stay closed unless the person is signed in AND their workspace has a paid plan,
// a valid trial or a permanent grant from Pacifica.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.PACIFICA_ADMIN_EMAILS='admin-owner@example.test';
const {getPacificaAccess,hasPacificaWorkspaceApiAccess,isPacificaOwnerApi}=await import('../../app/lib/clerk-access.ts');
const {GET:diagnostics}=await import('../../app/api/twilio/diagnostics/route.ts');
const {GET:quoteStatus}=await import('../../app/api/quotes/status/route.ts');

const person=(id,email,metadata={})=>({id,primaryEmailAddress:{emailAddress:email},emailAddresses:[],privateMetadata:metadata});
const owner=metadata=>person('owner-id','owner@example.test',metadata);
const agent=(role='agent')=>person('agent-id','agent@example.test',{pacificaRole:role,pacificaWorkspaceId:'owner-id'});
const reset=()=>{globalThis.paid=false;globalThis.identity=undefined;globalThis.workspaceOwner=undefined;};

test('signed-out visitors get nothing',async()=>{
  reset();
  const access=await getPacificaAccess();
  assert.equal(access.allowed,false);assert.equal(access.role,'signed-out');
  assert.equal(await hasPacificaWorkspaceApiAccess(),false);
  assert.equal((await quoteStatus()).status,403);
  assert.equal((await diagnostics()).status,403);
});

test('a signed-in account without a plan or trial is turned away',async()=>{
  reset();globalThis.identity=owner();globalThis.workspaceOwner=globalThis.identity;
  const access=await getPacificaAccess();
  assert.equal(access.allowed,false);assert.equal(access.role,'subscription-required');
  assert.equal(await isPacificaOwnerApi(),false);
  assert.equal((await quoteStatus()).status,403);
  globalThis.paid=true;
  assert.equal((await getPacificaAccess()).allowed,true);
  assert.equal((await quoteStatus()).status,200);
});

test('an expired trial closes the CRM until the plan is paid',async()=>{
  reset();globalThis.identity=owner({pacificaManaged:true,pacificaTrialEndsAt:'2000-01-01'});globalThis.workspaceOwner=globalThis.identity;
  assert.equal((await getPacificaAccess()).role,'trial-expired');
  assert.equal((await quoteStatus()).status,403);
  globalThis.identity.privateMetadata.pacificaTrialEndsAt='2099-01-01';
  assert.equal((await getPacificaAccess()).allowed,true);
});

test('team members of an unpaid workspace are locked out too',async()=>{
  reset();globalThis.workspaceOwner=owner();
  for(const role of ['agent','manager']){
    globalThis.identity=agent(role);
    const access=await getPacificaAccess();
    assert.equal(access.allowed,false,role+' must not get in while the owner has no plan');
    assert.equal(access.role,'subscription-required');
    assert.equal(await hasPacificaWorkspaceApiAccess(),false);
  }
  globalThis.paid=true;
  globalThis.identity=agent('agent');
  assert.equal((await getPacificaAccess()).allowed,true);
  assert.equal((await getPacificaAccess()).role,'agent');
});

test('team members of a Pacifica admin workspace keep access without Stripe',async()=>{
  reset();globalThis.workspaceOwner=person('owner-id','admin-owner@example.test');globalThis.identity=agent('manager');
  const access=await getPacificaAccess();
  assert.equal(access.allowed,true);assert.equal(access.role,'manager');
});

test('Twilio diagnostics are for the platform owner only, even for paying customers',async()=>{
  reset();globalThis.paid=true;globalThis.identity=owner();globalThis.workspaceOwner=globalThis.identity;
  assert.equal((await getPacificaAccess()).allowed,true);
  const response=await diagnostics();
  assert.equal(response.status,403);
  assert.equal(JSON.stringify(await response.json()).includes('phoneNumber'),false);
});

test('Life rate lookup requires access, guards cross-origin writes and returns no price for an absent table',async()=>{
 reset();const {POST}=await import('../../app/api/quotes/status/route.ts');
 const url='https://example.test/api/quotes/status',request=(body,origin='https://example.test')=>new Request(url,{method:'POST',headers:{origin,'Content-Type':'application/json'},body});
 assert.equal((await POST(request('{}'))).status,403);
 globalThis.identity=owner();globalThis.workspaceOwner=globalThis.identity;globalThis.paid=true;
 assert.equal((await POST(request('{}','https://other.example.test'))).status,403);
 assert.equal((await POST(request('{oops'))).status,400);
 const old=process.env.PACIFICA_LIFE_RATES_JSON;
 try{
   delete process.env.PACIFICA_LIFE_RATES_JSON;
   const response=await POST(request(JSON.stringify({life:{product:'Final expense',state:'CA',birthDate:'1970-09-09',sex:'Male',nicotine:'No',tier:'Standard',benefit:'Level',amountBasis:'Face amount',faceAmount:'10000'}})));
   const result=await response.json();assert.equal(response.status,200);assert.equal(result.status,'no-match');assert.deepEqual(result.results,[]);
 }finally{if(old===undefined)delete process.env.PACIFICA_LIFE_RATES_JSON;else process.env.PACIFICA_LIFE_RATES_JSON=old;}
});
