import test from 'node:test';
import assert from 'node:assert/strict';
import {GET as connect,POST as disconnect} from '../../app/api/tiktok/connect/route.ts';
import {GET as callback} from '../../app/api/tiktok/callback/route.ts';
import {GET,POST,PUT} from '../../app/api/tiktok/videos/route.ts';
import {tiktokPieces} from '../../app/lib/tiktok.ts';

test('TikTok pieces follow the transfer rules',()=>{
 const mb=1024**2;
 for(const size of [1,4*mb,10*mb,19*mb,20*mb,64*mb+1,128*mb]){
  const {chunk,count,end}=tiktokPieces(size);
  assert.equal(count,Math.floor(size/chunk));
  let from=0,n=0;
  while(from<size){const to=end(from);if(to<size)assert.equal(to-from,chunk);assert.ok(to-from<=64*mb&&(count===1||to-from>=5*mb));from=to;n++}
  assert.equal(n,count);
 }
});

test('TikTok sign-in, renewal, draft upload and isolation between members',async t=>{
 Object.assign(process.env,{PACIFICA_TIKTOK_CLIENT_KEY:'client',PACIFICA_TIKTOK_CLIENT_SECRET:'fixture-secret',
  PACIFICA_CONNECTED_ENCRYPTION_KEY:'a'.repeat(64),KV_REST_API_TOKEN:'fixture',KV_REST_API_URL:'https://fixture.invalid'});
 const db=new Map(),origin='https://preview.example.test';
 const owner={id:'owner',primaryEmailAddress:{emailAddress:'test@example.com'},emailAddresses:[],privateMetadata:{pacificaManaged:true,pacificaPermanentAccess:true}};
 const member={...owner,id:'member',privateMetadata:{pacificaWorkspaceId:'owner',pacificaRole:'agent'}};
 globalThis.workspaceOwner=owner;globalThis.identity=member;
 const scope='user.info.basic,video.upload,video.list';
 let granted=scope,seconds=86400,refused=false,uploadUrl='https://open-upload.tiktokapis.com/video/?token=private-upload',initError,status='SEND_TO_USER_INBOX';
 const pieces=[],grants=[];
 t.mock.method(globalThis,'fetch',async(url,init={})=>{
  url=String(url);
  if(url==='https://fixture.invalid'){
   const [cmd,a,b,...args]=JSON.parse(init.body);
   const result=n=>Response.json({result:n});
   if(cmd==='GET')return result(db.get(a)??null);
   if(cmd==='DEL')return result([a,b].filter(k=>db.delete(k)).length);
   if(cmd==='SET'){db.set(a,b);return result('OK')}
   const keys=args.slice(0,b),argv=args.slice(b);
   if((db.get(keys[0])??'')!==argv[0])return result(0);
   if(b===2)db.delete(keys[0]);
   db.set(keys[b-1],argv[1]);return result(1);
  }
  assert.equal(init.redirect,'manual');
  if(url.endsWith('/oauth/revoke/'))return new Response('{}');
  if(url.endsWith('/oauth/token/')){
   const f=new URLSearchParams(init.body);grants.push(f.get('grant_type'));
   assert.equal(f.get('client_secret'),'fixture-secret');
   if(refused)return Response.json({error:'invalid_grant'},{status:400});
   return Response.json({access_token:'token-'+grants.length,refresh_token:'refresh-'+grants.length,open_id:'open-1',scope:granted,expires_in:seconds,refresh_expires_in:31536000});
  }
  if(url.includes('/user/info/'))return Response.json({data:{user:{open_id:'open-1',display_name:'Fixture Creator'}},error:{code:'ok'}});
  if(url.includes('/inbox/video/init/')){
   if(initError)return Response.json({error:{code:initError}},{status:403});
   assert.deepEqual(JSON.parse(init.body).source_info,{source:'FILE_UPLOAD',video_size:25*1024**2,chunk_size:10*1024**2,total_chunk_count:2});
   return Response.json({data:{publish_id:'pub-1',upload_url:uploadUrl},error:{code:'ok'}});
  }
  if(url.startsWith('https://open-upload.')){
   assert.equal(init.headers.Authorization,undefined);
   pieces.push([init.headers['Content-Range'],init.body.byteLength]);
   return new Response(null,{status:pieces.length===2?201:206});
  }
  if(url.includes('/status/fetch/'))return Response.json({data:{status},error:{code:'ok'}});
  if(url.includes('/video/list/'))return Response.json({data:{videos:[{id:'7',title:'Hi',create_time:1,share_url:'https://evil.example/',view_count:5}]},error:{code:'ok'}});
  throw Error('Unexpected '+url);
 });
 const go=()=>connect(new Request(origin+'/api/tiktok/connect'));
 const end=state=>callback(new Request(origin+'/api/tiktok/callback?code=c&state='+state)).then(r=>r.headers.get('location'));
 const authorize=async()=>{const u=new URL((await go()).headers.get('location'));assert.equal(u.origin,'https://www.tiktok.com');assert.equal(u.searchParams.get('scope'),scope);
  assert.equal(u.searchParams.get('redirect_uri'),origin+'/api/tiktok/callback');assert.doesNotMatch(u.href,/fixture-secret/);return u.searchParams.get('state')};
 const url=origin+'/api/tiktok/videos',read=()=>GET(new Request(url)).then(r=>r.json());
 const post=(body,from=origin)=>POST(new Request(url,{method:'POST',headers:{origin:from},body:JSON.stringify({account:'open-1',...body})}));
 const put=(id,from,size)=>PUT(new Request(url+'?id='+id+'&from='+from,{method:'PUT',headers:{origin},body:new Uint8Array(size)}));
 const stop=(from=origin)=>disconnect(new Request(origin+'/api/tiktok/connect',{method:'POST',headers:{origin:from}}));

 globalThis.identity={...member,privateMetadata:{...member.privateMetadata,pacificaAccessScope:'read-only'}};
 assert.equal((await go()).status,403);
 globalThis.identity=member;
 assert.equal((await read()).account,null);
 let state=await authorize();
 globalThis.identity=owner;assert.equal(await end(state),'/dashboard?tiktok=failed');
 globalThis.identity=member;
 granted='user.info.basic';assert.equal(await end(state),'/dashboard?tiktok=denied');granted=scope;
 assert.equal(await end(state),'/dashboard?tiktok=failed','a sign-in works once');
 seconds=61;assert.equal(await end(await authorize()),'/dashboard?tiktok=connected');
 assert.doesNotMatch([...db.values()].join(''),/token-|refresh-|Fixture/);
 // Almost expired: renewed once, then reused.
 seconds=86400;await new Promise(r=>setTimeout(r,1100));
 assert.deepEqual((await read()).account,{id:'open-1',name:'Fixture Creator'});
 assert.equal(grants.at(-1),'refresh_token');const used=grants.length;await read();assert.equal(grants.length,used);

 const mb=1024**2,id=crypto.randomUUID(),clip={action:'start',id,name:'clip.mp4',size:25*mb,rights:true};
 assert.equal((await post(clip,'https://other.invalid')).status,403);
 assert.equal((await post({...clip,rights:false})).status,409);
 assert.equal((await post({...clip,account:'open-2'})).status,409);
 initError='spam_risk_too_many_pending_share';assert.match((await (await post(clip)).json()).error,/5 unposted drafts/);initError=undefined;
 uploadUrl='https://open-upload.tiktokapis.com.evil.example/';assert.equal((await post(clip)).status,409);
 uploadUrl='https://open-upload.tiktokapis.com/video/?token=private-upload';
 const started=await post(clip);assert.equal(started.status,200);
 assert.doesNotMatch(await started.text(),/private-upload/,'the upload address stays on the server');
 globalThis.identity=owner;assert.equal((await put(id,0,10*mb)).status,409);globalThis.identity=member;
 assert.equal((await put(id,10*mb,15*mb)).status,409);
 assert.equal((await put(id,0,5*mb)).status,409);
 assert.equal((await put(id,0,10*mb)).status,200);
 assert.equal((await (await put(id,10*mb,15*mb)).json()).items[0].state,'processing');
 assert.deepEqual(pieces,[['bytes 0-10485759/26214400',10*mb],['bytes 10485760-26214399/26214400',15*mb]]);
 assert.equal((await (await post({action:'status',id})).json()).items[0].state,'in your TikTok inbox');
 status='PUBLISH_COMPLETE';assert.equal((await (await post({action:'status',id})).json()).items[0].state,'posted');
 const {videos}=await GET(new Request(url+'?view=recent')).then(r=>r.json());
 assert.deepEqual(videos,[{id:'7',title:'Hi',url:'',created:1000,views:5,likes:null,comments:null,shares:null}]);
 globalThis.identity=owner;assert.deepEqual((await read()).items,[]);globalThis.identity=member;

 assert.equal((await stop('https://other.invalid')).status,403);
 assert.deepEqual(await (await stop()).json(),{connected:false});
 assert.equal((await read()).account,null);
 // TikTok refuses the renewal (access removed there): Pacifica asks to reconnect instead of failing.
 seconds=61;await end(await authorize());refused=true;await new Promise(r=>setTimeout(r,1100));
 const lapsed=await GET(new Request(url));assert.equal(lapsed.status,200);assert.equal((await lapsed.json()).account,null);
});
