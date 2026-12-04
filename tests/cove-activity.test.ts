import assert from 'node:assert/strict';
import test from 'node:test';
import {archonSummary, cleanReport} from '../app/lib/archon-activity';

const job = {id:'job01', title:'Research notes', detail:'', at:1000, state:'queued'};
const report = {sources:{events:true,jobs:true}, events:[],jobs:[job]};
test('Cove accepts only activity fields and known job states', () => {
  assert.deepEqual(cleanReport({...report,jobs:[{...job,payload:'private',result:'private'}]}), report);
  for (const jobs of [[job,job],[{...job,state:'invented'}],[{...job,at:NaN}],[{...job,title:' '}],[{...job,id:'a/b'}]])
    assert.throws(()=>cleanReport({...report,jobs}));
  assert.throws(()=>cleanReport({...report,sources:{events:true}}));
});
test('Cove distinguishes no connection, first sync, current activity and delayed reports', () => {
  assert.match(archonSummary({paired:false,receivedAt:0,report:null}),/Connect/);
  assert.match(archonSummary({paired:true,receivedAt:0,report:null}),/first/);
  assert.match(archonSummary({paired:true,receivedAt:1000,report},1001),/Updates are arriving.*Research notes.*queued/);
  assert.match(archonSummary({paired:true,receivedAt:1000,report:{...report,sources:{events:false,jobs:true}}},600000),/delayed.*Activity history unavailable/);
});
