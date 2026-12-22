import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import crypto from 'node:crypto';
import ts from 'typescript';
import {seal,unseal} from '../../app/lib/connected/store.ts';
import {openTabIntent,sidebarTabs,defaultSidebarLayout} from '../../app/lib/workspace-layout.ts';
test('Cove distinguishes the social sites from publishing and ad requests',()=>{
 const tabs=sidebarTabs(defaultSidebarLayout);
 for(const [title,id] of [['AI Trading','trading'],['Arbitrage','arbitrage'],['Vyra','vyra'],['Marketing Studio','vyra']]){
  assert.equal(openTabIntent('Open '+title,tabs),id);
  assert.ok(tabs.find(t=>t.id===id).hidden);
 }
 assert.equal(openTabIntent('Post a trial reel for me',tabs),'vyra');
 for(const ask of ['Post a TikTok','send this clip to TikTok','upload my video to TikTok'])assert.equal(openTabIntent(ask,tabs),'vyra');
 assert.equal(openTabIntent('Open Facebook ads',tabs),'vyra');
 assert.equal(openTabIntent('Open Google Ads',tabs),'vyra');
 for(const phrase of ['Start inbound ads','Cove, start an inbound campaign for David’s Insurance. Focus on people shopping for auto insurance.','Get inbound calls up and running','Please launch a call ad','Open inbound calls']){
  assert.equal(openTabIntent(phrase,tabs),'vyra',phrase);
 }
 for(const phrase of ['Do not start inbound ads','Start calling my leads','Stop inbound ads','How many inbound calls yesterday?']){
  assert.equal(openTabIntent(phrase,tabs),null,phrase);
 }
 assert.equal(openTabIntent('Start inbound ads',[]),null);
 assert.equal(openTabIntent('Check my Google Ads access',tabs),'vyra');
 assert.equal(openTabIntent('Open Instagram',tabs),'Instagram');
 assert.equal(openTabIntent('Open TikTok',tabs),'TikTok');
});
test('member and account isolation, signed upload, approval, cancellation and uncertain publish',async()=>{
 process.env.PACIFICA_CONNECTED_ENCRYPTION_KEY='a'.repeat(64);
 let member='A',account='10',lost=false,published=0,containers=0,usage=1;
 const db=new Map(),exports={},origin='https://example.test';
 const services={
  'node:crypto':crypto,
  '../../../lib/instagram-account':{instagramOwner:async()=>({workspace:'shared',member}),instagramReady:()=>true,instagramAccount:async()=>({id:account,token:'secret',expires:Date.now()+60000})},
  '../../../lib/instagram-stage':{stageUpload:k=>'signed/'+k,stageRead:()=> 'signed-video',stagingReady:()=>true,verifyStage:async()=>true},
  '../../../lib/connected/store':{seal,unseal},
  '../../../lib/workspace-redis':{workspaceRedis:async([op,key,n,k,old,next,...rest])=>{
   if(op==='GET')return db.get(key)??null;
   if(op==='LRANGE')return (db.get(key)||[]).slice(n,k+1);
   if(op==='EVAL'&&n===2){
    if(db.get(k)!==next)return 0;
    db.set(k,rest.shift());db.set(old,[...rest.reverse(),...db.get(old)||[]]);return 1;
   }
   if((db.get(k)||'')!==old)return 0;
   db.set(k,next);return 1
  }}
 };
 const js=ts.transpileModule(fs.readFileSync('app/api/instagram/reels/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const fetch=async(url,opts)=>{
  assert.equal(opts.headers.Authorization,'Bearer secret');
  if(url.endsWith('/media')){
   assert.equal(JSON.parse(opts.body).trial_params.graduation_strategy,'MANUAL');
   containers++;return Response.json({id:'123'});
  }
  if(url.includes('status_code'))return Response.json({status_code:lost?'PUBLISHED':'FINISHED'});
  if(url.includes('publishing_limit'))return Response.json({data:[{quota_usage:usage,config:{quota_total:10}}]});
  if(url.endsWith('media_publish')){published++;if(lost)throw Error();return Response.json({id:'999'})}
  return Response.json({data:[]});
 };
 vm.runInNewContext(js,{exports,require:k=>services[k],URL,Response,fetch,AbortSignal});
 const hash='b'.repeat(64),url=origin+'/api/instagram/reels';
 let id=crypto.randomUUID();
 const post=(action,patch={})=>exports.POST(new Request(url,{method:'POST',headers:{origin},body:JSON.stringify({account,id,action,hash,size:5000,rights:true,caption:'private hook',...patch})}));
 const read=async()=> (await (await exports.GET(new Request(url))).json()).items;
 const query=async search=> (await exports.GET(new Request(url+'?'+search))).json();
 assert.deepEqual((await query('quota=1')).quota,{used:1,total:10});
 assert.equal((await post('draft')).status,200);
 assert.doesNotMatch([...db.values()][0],/private hook/);
 assert.equal((await post('draft',{caption:'changed'})).status,409);
 member='B';assert.deepEqual(await read(),[]);assert.equal((await post('prepare')).status,404);
 member='A';account='11';assert.deepEqual(await read(),[]);account='10';
 await post('cancel');await post('prepare');assert.equal(containers,0);
 for(const failure of [false,true]){
  id=crypto.randomUUID();await post('draft');await post('prepare');await post('prepare');await post('status');
  assert.equal((await post('publish')).status,409);
  for(usage of [10,-1,'0',null])assert.equal((await post('publish',{approval:hash})).status,409);
  usage=1;
  lost=failure;
  await post('publish',{approval:hash});await post('publish',{approval:hash});await post('status');
  assert.equal((await read())[0].state,lost?'check Instagram':'published');
  if(!lost){await post('insights');assert.equal((await read())[0].metrics.views,null)}
 }
 assert.equal(published,2);assert.equal(containers,2);
 assert.equal((await post('archive')).status,200);
 assert.deepEqual((await read()).map(r=>r.state),['check Instagram']);
 assert.deepEqual((await query('history=0')).items.map(r=>r.state),['published','cancelled']);
 assert.doesNotMatch(JSON.stringify([...db.values()]),/private hook/);
 account='21';assert.deepEqual((await query('history=0')).items,[]);
 account='10';member='B';assert.deepEqual((await query('history=0')).items,[]);
});
