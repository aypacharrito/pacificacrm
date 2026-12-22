import {test} from 'node:test';
import assert from 'node:assert/strict';
import {findCuts,inspectTake,plan,selected,runTime} from '../app/lib/vyra-takes.ts';

const take={duration:8,start:0,end:8,tighten:true,suggestions:[{start:.4,end:2},{start:4,end:6}]};
test('separates long pauses from short breaths, adapts to volume and keeps speech handles',()=>{
 for(const level of [.08,.75]){
  const samples=new Float32Array(8000).fill(.001);
  samples.fill(level,1000,1800);samples.fill(level,2000,2500);samples.fill(level,4300,6200);
  const edits=findCuts(samples,1000,8);
  assert.equal(edits.length,2);
  assert.deepEqual(edits,[{start:.8,end:2.76},{start:4.1,end:6.46}]);
  assert.equal(runTime(edits),4.32);
 }
});
test('silence and steady recordings do not disappear',()=>{
 for(const db of [0,.3]){
  const samples=new Float32Array(4000).fill(db);
  assert.deepEqual(findCuts(samples,1000,4),[{start:0,end:4}]);
 }
});
test('manual overrides stay inside the selected range and originals remain unchanged',()=>{
 const original=structuredClone(take);
 assert.deepEqual(selected({...take,start:1,end:5}),[{start:1,end:2},{start:4,end:5}]);
 assert.deepEqual(selected({...take,tighten:false}),[{start:0,end:8}]);
 assert.deepEqual(plan([take,{...take,tighten:false}]).shots.map(s=>s.index),[0,0,1]);
 assert.deepEqual(take,original);
});
test('no invalid take, empty edit or overlong export can silently slip through',()=>{
 for(const fields of [{start:2.2,end:3.5},{start:NaN},{end:9},{start:-.5},{end:0}]){
  assert.equal(plan([take,{...take,...fields}]).ready,false);
 }
 assert.equal(plan([]).ready,false);
 assert.equal(plan([take]).ready,true);
 assert.equal(plan(Array(7).fill(take)).ready,false);
 assert.equal(plan([{...take,duration:65,end:65,tighten:false}]).ready,false);
 assert.equal(plan([{...take,end:2,tighten:false}]).ready,false);
});
test('rejects invalid MP4 input before decoding',async()=>{
 for(const file of [{size:0,type:'video/mp4'},{size:2,type:'text/plain'},{size:129*1024*1024,type:'video/mp4'}])
  await assert.rejects(inspectTake(file,new AbortController().signal),/128 MB/);
});
