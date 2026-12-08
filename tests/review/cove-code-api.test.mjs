import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const request=(body,origin='https://example.test')=>new Request('https://example.test/api/ai/code',{method:'POST',headers:{origin},body:JSON.stringify(body)});
test('authorized same-origin request writes and revises code with no CRM context or tools',async()=>{
 let allowed=false,configured=true,payload,calls=0;
 const code="def twice(n):\n    return n * 2";
 const services={
  '../../../lib/clerk-access':{getPacificaAccess:async()=>({allowed})},
  '../../../lib/ai-provider':{aiConfigured:()=>configured,aiReasoning:()=>({}),aiModel:()=>'mock',aiProviderIssue:()=>({notice:'Unable to complete.'}),aiClient:()=>({responses:{create:async p=>{calls++;payload=p;return {status:'completed',output_text:code}}}})}
 };
 const route=fs.readFileSync(new URL('../../app/api/ai/code/route.ts',import.meta.url),'utf8');
 const js=ts.transpileModule(route,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports={};vm.runInNewContext(js,{exports,require:key=>services[key],URL,Response});
 const {POST}=exports;
 assert.equal((await POST(request({prompt:'write a function'}))).status,403);
 allowed=true;assert.equal((await POST(request({prompt:'write a function'},'https://other.test'))).status,403);
 assert.equal((await POST(request({prompt:' '}))).status,400);assert.equal(calls,0);
 const result=await POST(request({prompt:'change to multiply by two',previous:'def double(x): pass',leads:[{name:'private'}]}));
 assert.equal(result.status,200);assert.deepEqual(await result.json(),{code});assert.equal(calls,1);
 assert.equal(payload.store,false);assert.equal(payload.tools,undefined);assert.doesNotMatch(JSON.stringify(payload),/private/);assert.equal(payload.input[0].role,'assistant');
 configured=false;assert.equal((await POST(request({prompt:'write code'}))).status,503);
});
