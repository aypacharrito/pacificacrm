import test from 'node:test';
import assert from 'node:assert/strict';
import {chatInput,readConversation,updateConversation} from '../app/lib/cove-conversation.ts';

test('encrypted Cove conversation follows the same member, handles contention and expires',async t=>{
 const data=new Map(),old=globalThis.fetch;
 const vars={KV_REST_API_URL:'https://fixture.invalid',KV_REST_API_TOKEN:'demo',PACIFICA_CONNECTED_ENCRYPTION_KEY:'ab'.repeat(32)};
 const prev={...process.env};
 Object.assign(process.env,vars);
 t.after(()=>{
  globalThis.fetch=old;
  for(const name of Object.keys(vars))if(prev[name]===undefined)delete process.env[name];else process.env[name]=prev[name];
 });
 let reject=1;
 globalThis.fetch=async (url,init)=>{
  assert.ok(String(url).startsWith('https://fixture.invalid'));
  const [op,arg,,key,raw,next,ttl]=JSON.parse(init.body);
  if(op==='GET')return Response.json({result:data.get(arg)??null});
  assert.equal(op,'EVAL');assert.equal(ttl,7*86400);
  if(reject-- >0||(data.get(key)||'')!==raw)return Response.json({result:0});
  data.set(key,next);return Response.json({result:1});
 };
 const key='workspace:example:member:1';
 const exchange=i=>({id:String(i),page:'Calendar',question:'private question '+i,answer:'private answer '+i,at:Date.now()});
 await updateConversation(key,'',exchange(0));
 assert.ok(!data.get(key).includes('private'));
 assert.deepEqual((await readConversation('workspace:example:member:2')).chat.turns,[]);
 assert.deepEqual((await readConversation('workspace:another:member:1')).chat.turns,[]);
 for(let i=1;i<=14;i++)await updateConversation(key,'',exchange(i));
 await updateConversation(key,'',exchange(14));
 const {chat}=await readConversation(key);
 assert.equal(chat.turns.length,12);
 assert.equal(chat.turns[0].id,'3');
 const prompt=JSON.parse(chatInput(chat,'Calendar','Continue'));
 assert.equal(prompt.recent.length,4);
 assert.equal(prompt.recent.at(-1).answer,'private answer 14');
 assert.equal(prompt.current.question,'Continue');
 const cleared=await updateConversation(key,'');
 assert.ok(cleared.generation);
 assert.equal(await updateConversation(key,'',exchange(15)),null);
 await updateConversation(key,cleared.generation,{...exchange(16),at:Date.now()-8*86400000});
 assert.deepEqual((await readConversation(key)).chat.turns,[]);
});