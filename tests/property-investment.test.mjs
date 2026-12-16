import test from 'node:test';
import assert from 'node:assert/strict';
import {example,investment} from '../app/lib/investment.ts';
import {readDigest,acceptDigest} from '../app/lib/bedrock-homes.ts';

test('zero down, cash, assistance caps and rental subsidy isolation',()=>{
 const x={...example(),rate:'0',cash:'0',hap:'1000'};
 assert.equal(investment(x,100).debt,0);
 assert.equal(investment(x,0).debt,400000/360);
 assert.equal(investment(x,0).gap,45000);
 assert.equal(investment({...x,aid:'900000'},20).gap,33000);
 assert.equal(investment(x,20,true).net,investment(x,20).net+1000);
 assert.equal(investment({...x,vac:'100'},20),null);
});
test('signed fallback strips extra fields, drops expired notices and rejects spoofed origins',async()=>{
 const at=Date.parse('2026-12-15T20:00:00Z');
 const row={city:'Sample',type:'House',zip:'91234',quote:'100000',deadline:'2026-12-16',posted:'2026-12-10',origin:'AB-1.pdf',name:'private'};
 const data=JSON.stringify({at,homes:[row]});
 assert.equal(readDigest(data,at).homes[0].name.includes('private'),false);
 assert.equal(readDigest(data,at+86400000).homes.length,0);
 assert.equal(readDigest(data,at+37*3600000),null);
 assert.equal(readDigest(data.replace('AB-1','../AB-1'),at),null);
 assert.equal(await acceptDigest(data,'A'.repeat(86)+'==',at),false);
});
