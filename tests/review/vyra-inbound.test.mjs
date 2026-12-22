import assert from 'node:assert/strict';
import test from 'node:test';
import {GET,POST} from '../../app/api/vyra/inbound/route.ts';
import {POST as authorize} from '../../app/api/google-ads/connect/route.ts';
import {googleAdsCallback} from '../../app/lib/google-ads.ts';
import {approvalText, descriptions, finishDate, headlines, issue} from '../../app/lib/inbound-ad.ts';
import {googleAdsEmail, insuranceBusinessEmail} from '../../app/lib/clerk-access.ts';
import {summarizeCalls} from '../../app/lib/vyra-line.ts';

const origin='https://example.test', customer='1234567890';
const plan={agency:'Test Insurance',phone:'+18005550101',license:'1234567',customer,start:'2098-12-29',market:'Los Angeles',days:['Monday','Wednesday'],
  from:'09:15',until:'17:45',amount:'125.45',bid:'2.05',identity:true,tested:true};
test('Inbound plans require explicit geography, spend, staffed schedule, identity and phone verification',()=>{
 assert.equal(issue(plan),'');
 assert.equal(finishDate(plan.start),'2099-01-04');
 assert.ok(headlines.every(h=>h.length<=30));
 assert.ok(descriptions(plan).every(d=>d.length<=90));
 for(const changes of [{license:''},{market:'Anywhere'},{days:[]},{days:['Sunday','Sunday']},{from:'18:00'},{from:'09:11'},
  {amount:''},{amount:'1e4'},{bid:'-1'},{amount:5},{amount:'0.99'},{identity:false},{tested:'yes'},{start:'2000-01-01'},{start:'2098-02-31'}])
  assert.ok(issue({...plan,...changes}),JSON.stringify(changes));
 const row={direction:'inbound',to:'8005550101',status:'completed',durationSeconds:12,from:'private'};
 assert.deepEqual(summarizeCalls('+18005550101',[row,{...row,status:'busy'},{...row,durationSeconds:0},{...row,direction:'outbound-dial'},{...row,to:'other'}]),{answered:1,missed:2});
});

test('First campaign requires fresh opt-in, validation and separate exact approval, with a durable one-shot receipt',async t=>{
 const settings={PACIFICA_CONNECTED_ORIGIN:origin,PACIFICA_CONNECTED_GOOGLE_CLIENT_ID:'fixture',PACIFICA_CONNECTED_GOOGLE_CLIENT_SECRET:'fake',
  PACIFICA_CONNECTED_ENCRYPTION_KEY:'a'.repeat(64),KV_REST_API_TOKEN:'fixture',KV_REST_API_URL:'https://fixture.invalid'};
 const before={...process.env};
 Object.assign(process.env,settings);
 const owner={id:'owner',sessionId:'session1',primaryEmailAddress:{emailAddress:insuranceBusinessEmail},emailAddresses:[],
   privateMetadata:{pacificaManaged:true,pacificaPermanentAccess:true}};
 t.after(()=>{
  delete globalThis.identity;delete globalThis.workspaceOwner;
  for(const key of Object.keys(settings)){if(key in before)process.env[key]=before[key];else delete process.env[key]}
 });
 globalThis.identity=owner;globalThis.workspaceOwner=owner;
 const db=new Map(),mutations=[];
 let uncertain=false,wrongCurrency=false,invalid=false;
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  const json=n=>Response.json({result:n});
  if(url==='https://fixture.invalid'){
   const [cmd,k,n,...a]=JSON.parse(init.body);
   if(cmd==='GET')return json(db.get(k)??null);
   if(cmd==='SET'){db.set(k,n);return json('OK')}
   assert.equal(cmd,'EVAL');
   if(db.get(a[0])!==a[n]||(k.includes("EXISTS")&&db.has(a[1])))return json(0);
   if(n===2)db.delete(a[0]);
   db.set(a[n-1],a[n+1]);return json(1);
  }
  assert.equal(init.redirect,'manual');
  if(url==='https://davidsinsurance.org/contact')return new Response('<a href="tel:+18005550101">Call</a><script>other</script>',{headers:{'content-type':'text/html'}});
  if(url==='https://oauth2.googleapis.com/token')return Response.json({access_token:'fixture-private',refresh_token:'fixture-refresh',expires_in:3600,scope:'https://www.googleapis.com/auth/adwords'});
  if(url==='https://openidconnect.googleapis.com/v1/userinfo')return Response.json({email:googleAdsEmail,email_verified:true,sub:'id'});
  if(url.endsWith('/customers:listAccessibleCustomers'))return Response.json({resourceNames:['customers/'+customer]});
  assert.equal(new Headers(init.headers).get('Authorization'),'Bearer fixture-private');
  const body=JSON.parse(init.body);
  if(url.endsWith('/googleAds:search')){
   if(body.query.includes('FROM customer'))return Response.json({results:[{customer:{id:customer,status:'ENABLED',currencyCode:wrongCurrency?'CAD':'USD',timeZone:'America/Los_Angeles'}}]});
   return Response.json({results:[{geoTargetConstant:{resourceName:'geoTargetConstants/123',canonicalName:'Los Angeles, California, United States',countryCode:'US',targetType:'City',status:'ENABLED',name:'Los Angeles'}}]});
  }
  assert.equal(url,'https://googleads.googleapis.com/v25/customers/'+customer+'/googleAds:mutate');
  mutations.push(body);
  if(body.validateOnly)return invalid?Response.json({error:{message:'private'}},{status:400}):Response.json({});
  if(uncertain)throw Error('lost response');
  return Response.json({mutateOperationResponses:body.mutateOperations.map(x=>x.campaignOperation?{campaignResult:{resourceName:'customers/'+customer+'/campaigns/90210'}}:{})});
 });
 const start=async(campaigns,email=googleAdsEmail)=>{
  const res=await authorize(new Request(origin+'/api/google-ads/connect?authorize=1',{method:'POST',headers:{origin},
    body:new URLSearchParams({email,...(campaigns?{campaigns:'reviewed'}:{})})}));
  const location=res.headers.get('location');
  if(location.startsWith('/'))return location;
  const state=new URL(location).searchParams.get('state');
  return (await googleAdsCallback(new URL(origin+'/api/connected/oauth/google?code=fixture&state='+state))).headers.get('location');
 };
 const post=(value,source=origin)=>POST(new Request(origin+'/api/vyra/inbound',{method:'POST',headers:{origin:source,'content-type':'application/json'},body:JSON.stringify(value)}));
 const check=()=>post({action:'validate',plan});
 const approve=review=>({ticket:review.ticket,action:'launch',confirmPaidLaunch:true,confirmation:approvalText(plan)});
 assert.equal((await post({action:'validate',plan},'https://wrong.test')).status,403);
 globalThis.identity={...owner,id:'member',privateMetadata:{pacificaWorkspaceId:'owner',pacificaRole:'agent'}};
 assert.equal((await check()).status,403);
 assert.equal((await GET()).status,403);
 globalThis.identity=owner;
 assert.equal((await (await GET()).json()).line.route,'outside');
 assert.match(await start(false),/authorized/);
 assert.equal((await check()).status,403);
 assert.match(await start(true,'other@example.test'),/wrong-account/);
 assert.match(await start(true,insuranceBusinessEmail),/wrong-account/);
 assert.match(await start(true),/authorized/);
 assert.equal((await post({action:'validate',plan:{...plan,phone:'+18005550102'}})).status,409);
 wrongCurrency=true;assert.equal((await check()).status,503);wrongCurrency=false;
 assert.equal(mutations.length,0);
 invalid=true;assert.doesNotMatch(await (await check()).text(),/private/);invalid=false;
 const first=await (await check()).json();
 assert.ok(first.ticket,JSON.stringify(first));
 const firstLaunch=approve(first);
 assert.equal((await post({...firstLaunch,confirmPaidLaunch:false})).status,400);
 assert.equal((await post({...firstLaunch,plan})).status,400);
 assert.equal((await post({...firstLaunch,confirmation:'yes'})).status,409);
 globalThis.identity={...owner,sessionId:'other'};
 assert.equal((await post(firstLaunch)).status,409);
 globalThis.identity=owner;
 await start(true);assert.equal((await post(firstLaunch)).status,409);
 const current=await (await check()).json();
 assert.equal((await post(firstLaunch)).status,409);
 assert.ok(mutations.every(r=>r.validateOnly===true));
 const validated=mutations.at(-1).mutateOperations;
 const budget=validated[0].campaignBudgetOperation.create;
 assert.equal(budget.totalAmountMicros,'125450000');
 assert.equal(budget.period,'CUSTOM_PERIOD');
 assert.equal(budget.explicitlyShared,false);
 assert.equal(validated[1].campaignOperation.create.endDateTime,'2099-01-04 23:59:59');
 assert.equal(validated[1].campaignOperation.create.geoTargetTypeSetting.positiveGeoTargetType,'PRESENCE');
 assert.equal(validated.filter(o=>o.campaignCriterionOperation?.create.adSchedule).length,2);
 assert.equal(validated.find(o=>o.adGroupOperation).adGroupOperation.create.cpcBidMicros,'2050000');
 assert.equal(validated.find(o=>o.assetOperation).assetOperation.create.callAsset.adScheduleTargets[1].endMinute,'FORTY_FIVE');
 assert.doesNotMatch(JSON.stringify([...db.values()]),/fixture-private|Test Insurance|1234567890/);
 const results=await Promise.all([post(approve(current)),post(approve(current))]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 assert.equal(mutations.filter(b=>b.validateOnly===false).length,1);
 assert.deepEqual(mutations.at(-1).mutateOperations,validated);
 assert.equal(mutations.at(-1).partialFailure,false);
 const receipt=(await (await GET()).json()).receipt;
 assert.equal(receipt.stage,'submitted');assert.equal(receipt.id,'90210');
 assert.equal((await check()).status,409);
 db.clear();await start(true);uncertain=true;
 const last=approve(await (await check()).json());
 assert.match(await (await post(last)).text(),/uncertain/);
 assert.equal((await post(last)).status,409);
 assert.equal((await (await GET()).json()).receipt.stage,'pending');
});
