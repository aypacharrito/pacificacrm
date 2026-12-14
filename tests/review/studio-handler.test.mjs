import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import crypto from 'node:crypto';
import ts from 'typescript';
import {seal,unseal} from '../../app/lib/connected/store.ts';
test('Studio saves are idempotent, member and workspace isolated and reviews are cached',async()=>{
 process.env.PACIFICA_CONNECTED_ENCRYPTION_KEY='a'.repeat(64);
 let member='A',workspace='one',area='marketing',calls=0;
 const db=new Map(),exports={};
 const libs={
 'node:crypto':crypto,
 '../../../lib/connected/http':{connectedOwner:async()=>({workspace,member}),json:(body,status)=>Response.json(body,{status}),fail:()=>Response.json({error:'failed'},{status:500})},
 '../../../lib/connected/store':{seal,unseal,isConnectedConfigured:()=>true},
 '../../../lib/ai-provider':{aiConfigured:()=>true,aiModel:()=>'test',aiReasoning:()=>({}),aiClient:()=>({responses:{create:async params=>{
  calls++;assert.equal(params.tools,undefined);assert.equal(params.store,false);
  return {status:'completed',output_text:'Review only',model:'test',id:'fixture'};
 }}})},
 '../../../lib/workspace-redis':{workspaceRedis:async([op,key,value,k,old,next])=>{
  if(op==='GET')return db.get(key)??null;
  if(op==='SET'){db.set(key,value);return 'OK'}
  if((db.get(k)||'')!==old)return 0;
  db.set(k,next);return 1
 }}
 };
 const js=ts.transpileModule(fs.readFileSync('app/api/ai/studio/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInNewContext(js,{exports,require:k=>libs[k],URL,Response,AbortSignal});
 const call=body=>exports[body?'POST':'GET'](new Request('https://example.test/api/ai/studio?area='+area,body?{method:'POST',body:JSON.stringify(body)}:{}));
 const rows=async()=> (await (await call()).json()).records;
 const payload={id:crypto.randomUUID(),data:{goal:'private campaign'}};
 await call(payload);await call(payload);assert.equal((await rows()).length,1);
 assert.equal((await call({...payload,data:{goal:'different'}})).status,409);
 assert.doesNotMatch([...db.values()][0],/private campaign/);
 for(const input of ['trading','arbitrage']){area=input;assert.deepEqual(await rows(),[])}
 area='marketing';member='B';assert.deepEqual(await rows(),[]);
 member='A';workspace='two';assert.deepEqual(await rows(),[]);
 const review={action:'ask',prompt:'Test idea'};
 assert.equal((await (await call(review)).json()).answer,'Review only');
 await call(review);assert.equal(calls,1);
 member='B';await call(review);assert.equal(calls,2);
});
