import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import crypto from 'node:crypto';
import ts from 'typescript';
import {seal,unseal} from '../app/lib/connected/store.ts';
import * as rules from '../app/lib/property-desk.ts';

test('deal revisions, encryption and member isolation, including retry and invalid close',async()=>{
 process.env.PACIFICA_CONNECTED_ENCRYPTION_KEY='a'.repeat(64);
 let member='A',workspace='one';
 const db=new Map(),exports={};
 const libs={
 'node:crypto':crypto,
 '../../../lib/connected/http':{connectedOwner:async()=>({workspace,member}),json:(body,status)=>Response.json(body,{status}),fail:()=>Response.json({error:'failed'},{status:500})},
 '../../../lib/connected/store':{seal,unseal,isConnectedConfigured:()=>true},
 '../../../lib/property-desk':rules,
 '../../../lib/workspace-redis':{workspaceRedis:async([op,key,,k,old,next])=>{
  if(op==='GET')return db.get(key)??null;
  if(op!=='EVAL'||(db.get(k)||'')!==old)return 0;
  db.set(k,next);return 1
 }}
 };
 const js=ts.transpileModule(fs.readFileSync('app/api/crm/properties/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInNewContext(js,{exports,require:k=>libs[k],URL,Response});
 const call=body=>exports[body?'POST':'GET'](new Request('https://example.test/api/crm/properties',body?{method:'POST',body:JSON.stringify(body)}:{}));
 const rows=async()=> (await (await call()).json()).rows;
 const op={id:crypto.randomUUID(),rev:0,data:{kind:'deal',name:'Fixture Street',stage:'Research'}};
 assert.equal((await call(op)).status,200);
 assert.ok(![...db.values()][0].includes('Fixture Street'));
 assert.equal((await call(op)).status,200);
 assert.equal((await rows()).length,1);
 assert.equal((await call({...op,id:crypto.randomUUID()})).status,409);
 op.data.stage='Passed';assert.equal((await call(op)).status,409);
 op.rev=1;assert.equal((await call(op)).status,200);
 assert.equal((await rows())[0].history.length,2);
 op.rev=2;op.data.stage='Closed';assert.equal((await call(op)).status,400);
 member='B';assert.deepEqual(await rows(),[]);
 member='A';workspace='two';assert.deepEqual(await rows(),[]);
});
