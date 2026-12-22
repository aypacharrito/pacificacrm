import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {stageUpload,stageRead,stagingReady,verifyStage} from '../../app/lib/instagram-stage.ts';

test('R2 upload is scoped to one object and exact bytes, verification checks the stored edit',async t=>{
  const env={PACIFICA_INSTAGRAM_R2_ACCOUNT_ID:'a'.repeat(32),PACIFICA_INSTAGRAM_R2_BUCKET:'private-fixture',
    PACIFICA_INSTAGRAM_R2_ACCESS_KEY_ID:'b'.repeat(32),PACIFICA_INSTAGRAM_R2_SECRET_ACCESS_KEY:'c'.repeat(64)};
  const previous=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));
  t.after(()=>{for(const [k,v] of Object.entries(previous)){if(v===undefined)delete process.env[k];else process.env[k]=v}});
  Object.assign(process.env,env);
  assert.ok(stagingReady());
  const key='member/random.mp4',sha=createHash('sha256').update('clip').digest('hex');
  // Pin the exact query format used in the successful R2 upload with a fixed, synthetic key.
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-21T12:00:00Z')});
  const upload=new URL(stageUpload(key,sha));
  assert.equal(upload.searchParams.get('X-Amz-Signature'),'d02b97fd636e5e2e4661e1ff2ac2611301220bad84c487f4c1daf908814d46dc');
  assert.equal(upload.pathname,'/private-fixture/member/random.mp4');
  assert.equal(upload.searchParams.get('X-Amz-SignedHeaders'),'content-type;host;x-amz-content-sha256');
  assert.equal(upload.searchParams.get('X-Amz-Expires'),'600');
  assert.ok(!upload.href.includes(env.PACIFICA_INSTAGRAM_R2_SECRET_ACCESS_KEY));
  assert.notEqual(upload.href,stageUpload(key,'f'.repeat(64)));
  assert.notEqual(upload.href,stageRead(key));
  for(const bad of ['../member','other%2fkey','//other','movie?x=1'])assert.throws(()=>stageRead(bad));
  let body='clip',type='video/mp4';
  const stub=t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.equal(new URL(url).host,'a'.repeat(32)+'.r2.cloudflarestorage.com');
    return opts.method==='HEAD'?new Response(null,{headers:{'content-length':'4','content-type':type}}):new Response(body);
  });
  assert.ok(await verifyStage(key,4,sha));
  body='fake';assert.equal(await verifyStage(key,4,sha),false);
  body='oversized';assert.equal(await verifyStage(key,4,sha),false);
  type='text/plain';assert.equal(await verifyStage(key,4,sha),false);
  assert.equal(stub.mock.callCount(),7);
  delete process.env.PACIFICA_INSTAGRAM_R2_SECRET_ACCESS_KEY;
  assert.equal(stagingReady(),false);
  assert.throws(()=>stageRead(key));
});
