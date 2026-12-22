import test from 'node:test';
import assert from 'node:assert/strict';
import {GET as connect,POST as disconnect} from '../../app/api/instagram/connect/route.ts';
import {GET as callback} from '../../app/api/instagram/callback/route.ts';
import {instagramAccount,instagramOwner} from '../../app/lib/instagram-account.ts';
import {GET as facebook,POST as forget} from '../../app/api/facebook/connect/route.ts';
import {GET as facebookCallback} from '../../app/api/facebook/callback/route.ts';
import {GET as adsStatus,POST as adsAction} from '../../app/api/google-ads/connect/route.ts';
import {googleAdsCallback} from '../../app/lib/google-ads.ts';

test('Google Ads isolates consent by login, member and session, and can only list accounts',async t=>{
 const db=new Map(),origin='https://example.test',url=origin+'/api/google-ads/connect';
 const email='ads@example.test',scope='https://www.googleapis.com/auth/adwords';
 const owner={id:'owner',sessionId:'first',primaryEmailAddress:{emailAddress:'test@example.com'},emailAddresses:[],
  privateMetadata:{pacificaManaged:true,pacificaPermanentAccess:true}};
 const check=async()=> (await adsStatus(new Request(url))).json();
 const post=(start=true,from=origin)=>adsAction(new Request(url+(start?'?authorize=1':''),{
  method:'POST',headers:{origin:from},body:new URLSearchParams({email})}));
 const end=async state=>(await googleAdsCallback(new URL(origin+'/api/connected/oauth/google?code=fixture&state='+state))).headers.get('location');
 async function start(){
  const res=await post();
  assert.equal(res.status,303);
  const login=new URL(res.headers.get('location'));
  assert.equal(login.origin,'https://accounts.google.com');
  assert.equal(login.searchParams.get('scope'),'openid email '+scope);
  assert.equal(login.searchParams.get('redirect_uri'),origin+'/api/connected/oauth/google');
  assert.equal(login.searchParams.get('login_hint'),email);
  assert.equal(login.searchParams.get('code_challenge_method'),'S256');
  assert.doesNotMatch(login.href,/fixture-secret|code_verifier|gmail.readonly|calendar.readonly/);
  return login.searchParams.get('state');
 }
 const config={PACIFICA_CONNECTED_ORIGIN:origin,PACIFICA_CONNECTED_GOOGLE_CLIENT_ID:'test-client',PACIFICA_CONNECTED_GOOGLE_CLIENT_SECRET:'fixture-secret',
  PACIFICA_CONNECTED_ENCRYPTION_KEY:'a'.repeat(64),KV_REST_API_TOKEN:'fixture',KV_REST_API_URL:'https://fixture.invalid'};
 const before={...process.env};
 t.after(()=>{
  for(const k of Object.keys(config)){if(k in before)process.env[k]=before[k];else delete process.env[k]}
  delete globalThis.identity;delete globalThis.workspaceOwner;
 });
 Object.assign(process.env,config);
 globalThis.workspaceOwner=owner;globalThis.identity=undefined;
 assert.equal((await post()).status,403);
 globalThis.identity=owner;
 assert.equal((await post(true,'https://wrong.invalid')).status,403);
 let actual=email,permissions=scope,expire=false,interrupt=false,refreshes=0,reads=0,reply=()=>Response.json({});
 t.mock.method(globalThis,'fetch',async(u,init)=>{
  if(u==='https://fixture.invalid'){
   const result=n=>Response.json({result:n});
   const [cmd,key,n,...args]=JSON.parse(init.body);
   if(cmd==='GET')return result(db.get(key)??null);
   if(cmd==='DEL')return result(Number(db.delete(key))+Number(db.delete(n)));
   if(cmd==='SET'){db.set(key,n);return result('OK')}
   assert.equal(cmd,'EVAL');
   if(db.get(args[0])!==args[n])return result(0);
   if(n===2)db.delete(args[0]);
   db.set(args[n-1],args[n+1]);return result(1);
  }
  assert.equal(init.redirect,'manual');
  if(u==='https://oauth2.googleapis.com/token'){
   if(init.body.get('grant_type')==='refresh_token')refreshes++;
   else assert.ok(init.body.get('code_verifier'));
   return Response.json({access_token:'fixture-private',refresh_token:'fixture-refresh',expires_in:expire?1:3600,scope:permissions});
  }
  assert.equal(init.method??'GET','GET');
  assert.equal(new Headers(init.headers).get('Authorization'),'Bearer fixture-private');
  if(u==='https://openidconnect.googleapis.com/v1/userinfo'){
   if(interrupt)await post(false);
   return Response.json({email:actual,email_verified:true,sub:'id'});
  }
  assert.equal(u,'https://googleads.googleapis.com/v25/customers:listAccessibleCustomers');
  reads++;return reply();
 });
 assert.deepEqual(await check(),{ready:true,saved:false});
 const state=await start();
 globalThis.identity={...owner,sessionId:'different'};
 assert.match(await end(state),/failed/);
 globalThis.identity=owner;actual='other@example.test';
 assert.match(await end(state),/wrong-account/);
 actual=email;
 assert.match(await end(state),/failed/);
 permissions='email';
 assert.match(await end(await start()),/declined/);
 assert.equal(reads,0);
 permissions=scope;expire=true;
 assert.match(await end(await start()),/authorized/);
 expire=false;
 assert.deepEqual((await check()).endings,[]);
 assert.equal(refreshes,1);
 reply=()=>Response.json({resourceNames:['customers/1234567890']});
 assert.deepEqual(await check(),{ready:true,saved:true,email,endings:['7890']});
 assert.equal(refreshes,1);
 assert.doesNotMatch([...db.values()].join(''),/fixture|example\.test/);
 reply=()=>Response.json({error:'CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION'},{status:403});
 assert.equal((await check()).issue,'test-only');
 reply=()=>new Response(null,{status:302,headers:{location:'https://wrong.invalid'}});
 assert.equal((await check()).issue,'unavailable');
 assert.equal((await post(false)).status,200);
 interrupt=true;
 assert.match(await end(await start()),/failed/);
 assert.equal((await check()).saved,false);
});

test('Facebook requires a scoped login and distinguishes empty portfolios from failed checks',async t=>{
 const db=new Map(),origin='https://example.test',url=origin+'/api/facebook/connect';
 const start=()=>facebook(new Request(url+'?authorize=1',{headers:{'sec-fetch-site':'same-origin'}}));
 const end=state=>facebookCallback(new Request(origin+'/api/facebook/callback?code=demo&state='+state));
 const check=async()=> (await facebook(new Request(url))).json();
 const owner={id:'owner',primaryEmailAddress:{emailAddress:'test@example.com'},emailAddresses:[],
  privateMetadata:{pacificaManaged:true,pacificaPermanentAccess:true}};
 const member={...owner,id:'member',privateMetadata:{pacificaWorkspaceId:'owner',pacificaRole:'agent'}};
 Object.assign(process.env,{PACIFICA_FACEBOOK_APP_ID:'123',PACIFICA_FACEBOOK_APP_SECRET:'fixture-secret',PACIFICA_FACEBOOK_CONFIG_ID:'',
  PACIFICA_CONNECTED_ENCRYPTION_KEY:'a'.repeat(64),KV_REST_API_TOKEN:'fixture',KV_REST_API_URL:'https://fixture.invalid'});
 globalThis.workspaceOwner=owner;globalThis.identity=member;
 let offline=false,deny=false;
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  const result=n=>Response.json({result:n});
  if(url==='https://fixture.invalid'){
   const [cmd,key,n,...args]=JSON.parse(init.body);
   if(cmd==='GET')return result(db.get(key)??null);
   if(cmd==='DEL')return result(Number(db.delete(key))+Number(db.delete(n)));
   if(cmd==='SET'){db.set(key,n);return result('OK')}
   assert.equal(cmd,'EVAL');
   if(db.get(args[0])!==args[n])return result(0);
   if(n===2)db.delete(args[0]);
   db.set(args[n-1],args[n+1]);return result(1);
  }
  assert.equal(init.redirect,'manual');assert.equal(new URL(url).hostname,'graph.facebook.com');
  if(url.includes('/oauth/access_token?'))return Response.json({access_token:'fixture-private',expires_in:7200});
  assert.equal(init.headers.Authorization,'Bearer fixture-private');
  if(url.includes('/permissions?'))return Response.json({data:[{permission:'pages_show_list',status:'granted'},{permission:'ads_read',status:deny?'declined':'granted'}]});
  if(url.includes('/adaccounts?'))return Response.json({data:[{name:'Sample',id:'act_12345678',account_status:1,access_token:'not-returned'}]});
  if(offline)throw Error();
  return Response.json({data:[]});
 });
 assert.deepEqual(await check(),{ready:false});
 process.env.PACIFICA_FACEBOOK_CONFIG_ID='42';
 assert.equal((await facebook(new Request(url+'?authorize=1'))).status,403);
 const login=new URL((await start()).headers.get('location'));
 assert.equal(login.searchParams.get('config_id'),'42');
 assert.equal(login.searchParams.get('redirect_uri'),origin+'/api/facebook/callback');
 assert.doesNotMatch(login.href,/fixture-secret/);
 const state=login.searchParams.get('state');
 globalThis.identity={...member,id:'other'};
 assert.match((await end(state)).headers.get('location'),/failed/);
 globalThis.identity=member;
 assert.match((await end(state)).headers.get('location'),/authorized/);
 assert.match((await end(state)).headers.get('location'),/failed/);
 const ok=await check();
 assert.equal(ok.authorized,true);assert.deepEqual(ok.pages.data,[]);assert.equal(ok.ads.data[0].name,'Sample');
 assert.doesNotMatch(JSON.stringify([ok,...db.values()]),/fixture-private|not-returned/);
 offline=true;assert.equal((await check()).pages,null);
 assert.equal((await forget(new Request(url,{method:'POST',headers:{origin}}))).status,200);
 assert.equal((await check()).authorized,false);
 deny=true;
 const again=new URL((await start()).headers.get('location'));
 assert.match((await end(again.searchParams.get('state'))).headers.get('location'),/denied/);
 assert.equal((await check()).authorized,false);
 delete globalThis.identity;delete globalThis.workspaceOwner;
});

test('Instagram login binds a single callback to one full-access seat, stores only sealed credentials and disconnects',async t=>{
 Object.assign(process.env,{PACIFICA_INSTAGRAM_APP_ID:'123',PACIFICA_INSTAGRAM_APP_SECRET:'fixture-secret',
  PACIFICA_CONNECTED_ENCRYPTION_KEY:'a'.repeat(64),KV_REST_API_TOKEN:'fixture',KV_REST_API_URL:'https://fixture.invalid'});
 const db=new Map(),origin='https://preview.example.test',url=origin+'/api/instagram/connect';
 const start=()=>connect(new Request(url));
 const end=state=>callback(new Request(origin+'/api/instagram/callback?code=fixture-code&state='+state));
 const stop=(from=origin)=>disconnect(new Request(url,{method:'POST',headers:{origin:from}}));
 const owner={id:'owner',primaryEmailAddress:{emailAddress:'test@example.com'},emailAddresses:[],
  privateMetadata:{pacificaManaged:true,pacificaPermanentAccess:true}};
 const member={...owner,id:'member',privateMetadata:{pacificaWorkspaceId:'owner',pacificaRole:'agent'}};
 const scope='instagram_business_basic,instagram_business_content_publish,instagram_business_manage_insights';
 let calls=0,permissions=scope,interrupt=false;
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  const result=n=>Response.json({result:n});
  if(url==='https://fixture.invalid'){
   const [cmd,key,n,...args]=JSON.parse(init.body);
   if(cmd==='GET')return result(db.get(key)??null);
   if(cmd==='DEL')return result(Number(db.delete(key))+Number(db.delete(n)));
   if(cmd==='SET'){db.set(key,n);return result('OK')}
   assert.equal(cmd,'EVAL');
   const [state]=args;
   if(db.get(state)!==args[n])return result(0);
   if(n===2)db.delete(state);
   db.set(args[n-1],args[n+1]);return result(1);
  }
  calls++;
  assert.equal(init.redirect,'manual');
  if(url==='https://api.instagram.com/oauth/access_token'){
   assert.equal(init.body.get('client_secret'),'fixture-secret');
   return Response.json({data:[{access_token:'short-credential',permissions}]});
  }
  if(url.startsWith('https://graph.instagram.com/access_token?')){
   assert.equal(new URL(url).searchParams.get('access_token'),'short-credential');
   return Response.json({access_token:'long-credential',expires_in:5184000});
  }
  assert.match(url,/graph.instagram.com\/v27.0\/me/);
  assert.equal(init.headers.Authorization,'Bearer long-credential');
  if(interrupt)await stop();
  return Response.json({data:[{user_id:'17848000000000001',username:'fixture'}]});
 });
 globalThis.workspaceOwner=owner;
 assert.equal((await start()).status,403);
 globalThis.identity={...member,privateMetadata:{...member.privateMetadata,pacificaAccessScope:'read-only'}};
 assert.equal((await start()).status,403);
 globalThis.identity=member;
 const seat=await instagramOwner();
 assert.deepEqual(seat,{workspace:'owner',member:'member'});
 async function authorize(){
  const response=await start();assert.equal(response.status,302);
  const location=new URL(response.headers.get('location'));
  assert.equal(location.origin,'https://www.instagram.com');
  assert.equal(location.searchParams.get('redirect_uri'),origin+'/api/instagram/callback');
  assert.equal(location.searchParams.get('scope'),scope);assert.doesNotMatch(location.href,/fixture-secret/);
  return location.searchParams.get('state');
 }
 const state=await authorize();
 globalThis.identity=owner;
 assert.equal((await end(state)).headers.get('location'),'/dashboard?instagram=failed');
 globalThis.identity=member;
 assert.equal((await end((state[0]==='X'?'Y':'X')+state.slice(1))).headers.get('location'),'/dashboard?instagram=failed');
 assert.equal(calls,0);
 assert.equal((await end(state)).headers.get('location'),'/dashboard?instagram=connected');
 assert.equal((await end(state)).headers.get('location'),'/dashboard?instagram=failed');
 assert.equal(calls,3);
 assert.doesNotMatch([...db.values()].join(''),/credential|fixture/);
 const account=await instagramAccount(seat);
 assert.equal(account.id,'17848000000000001');assert.equal(account.token,'long-credential');assert.ok(account.expires>Date.now());
 assert.equal(await instagramAccount({...seat,workspace:'alternate'}),null);
 assert.equal(await instagramAccount({...seat,member:'owner'}),null);
 assert.equal((await stop('https://other.invalid')).status,403);
 assert.deepEqual(await (await stop()).json(),{connected:false});
 assert.equal(await instagramAccount(seat),null);
 permissions='instagram_business_basic';
 assert.equal((await end(await authorize())).headers.get('location'),'/dashboard?instagram=denied');
 assert.equal(await instagramAccount(seat),null);
 permissions=scope;interrupt=true;
 assert.equal((await end(await authorize())).headers.get('location'),'/dashboard?instagram=failed');
 assert.equal(await instagramAccount(seat),null);
});
