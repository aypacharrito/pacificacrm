import test from 'node:test';
import assert from 'node:assert/strict';
import {GET as connect,POST as disconnect} from '../../app/api/instagram/connect/route.ts';
import {GET as callback} from '../../app/api/instagram/callback/route.ts';
import {instagramAccount,instagramOwner} from '../../app/lib/instagram-account.ts';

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
