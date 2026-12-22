import test from 'node:test';
import assert from 'node:assert/strict';
import {GET as connect,POST as disconnect} from '../../app/api/instagram/connect/route.ts';
import {GET as callback} from '../../app/api/instagram/callback/route.ts';
import {instagramAccount,instagramOwner} from '../../app/lib/instagram-account.ts';
import {GET as facebook,POST as forget} from '../../app/api/facebook/connect/route.ts';
import {GET as facebookCallback} from '../../app/api/facebook/callback/route.ts';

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
  assert.equal(init.redirect,'error');assert.equal(new URL(url).hostname,'graph.facebook.com');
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
  assert.equal(init.redirect,'error');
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
