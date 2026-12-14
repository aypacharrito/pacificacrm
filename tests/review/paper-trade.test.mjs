import test from 'node:test';
import assert from 'node:assert/strict';
import {paperTrade,usd,paperCritique} from '../../app/lib/paper-trade.ts';
const data={side:'long',symbol:'DEMO',quantity:'3',entry:'1.01',exit:'1.11',entryFee:'0.05',exitFee:'0.10'};
test('paper simulations preserve cents and both fees, with direction reversed for shorts',()=>{
 assert.deepEqual(paperTrade(data),{gross:30,fees:15,net:15});
 assert.deepEqual(paperTrade({...data,side:'short'}),{gross:-30,fees:15,net:-45});
 assert.equal(usd(-45),'-$0.45');
 assert.equal(paperTrade({...data,entry:'1.11'}).net,-15);
 assert.match(paperCritique({...data,secret:'private'}),/\$0.15/);
 assert.doesNotMatch(paperCritique({...data,secret:'private'}),/private/);
 for(const patch of [{entryFee:'-1'},{quantity:'0'},{quantity:'2.5'},{entry:'NaN'},{exit:'0.005'},{side:'buy'},{quantity:'999999',exit:'99999999'}])assert.throws(()=>paperTrade({...data,...patch}));
});
