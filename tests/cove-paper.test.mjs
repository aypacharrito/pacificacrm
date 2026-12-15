import * as api from '../app/lib/cove-paper.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
test('local routing',()=>{
 assert.equal(api.routeBot('what if one leg fails'),'Fill risk');
 assert.equal(api.routeBot('compare net fees'),'Spread');
 assert.equal(api.routeBot('hello'),null);
});
test('paired and missed fills',()=>{
 assert.deepEqual(Object.values(api.simulate(false,['100','102','2','1','2','98'])),[4,1,-7]);
 assert.equal(api.simulate(false,['100','102','2','','2','98']),null);
});
test('property basis and downside',()=>{
 assert.deepEqual(Object.values(api.simulate(true,['100000','120000','5000','3000','2000','6000'])),[116000,4000,-2000]);
});
import {scanBooks} from '../app/lib/paper-scan.ts';

test('self-checks are independent of quote services',()=>{
 assert.ok(api.diagnostics().every(x=>x.ok));
 assert.equal(api.simulate(false,['0.10','0.30','1','0.20','0','0.09']).net,0);
 assert.equal(api.simulate(false,['100','105','0','0','0','99']),null);
});
test('public paper scan limits both directions, checks timestamps and records provenance',async()=>{
 const old=globalThis.fetch;
 const now=Date.now();
 let bitstamp=Math.floor(now/1000),size='0.3',ask='103';
 globalThis.fetch=async(url,options)=>{
  assert.equal(options.credentials,'omit');
  assert.equal(options.referrerPolicy,'no-referrer');
  return Response.json(url.includes('coinbase')?
   {time:new Date(now).toISOString(),asks:[['100','2']],bids:[['99','1']]}:
   {timestamp:String(bitstamp),asks:[[ask,'2']],bids:[['102',size]]});
 };
 try{
  const scan=await scanBooks(.4,.05);
  const [best,other]=scan.paths;
  assert.equal(best.units,.3);
  assert.ok(best.net>0 && other.net<0 && best.risk<0);
  assert.ok(other.units*other.buy.ask<=100);
  const row=api.fromScan(scan);
  assert.ok(row.source.includes('Bitstamp') && row.source.includes('Coinbase'));
  assert.equal(api.savedOutcome(false,row).risk,api.rounded(best.risk));
  assert.equal(api.savedOutcome(false,row).net,api.rounded(best.net));
  await assert.rejects(scanBooks(-1,0),/percentage/);
  ask='101';await assert.rejects(scanBooks(0,0),/Bitstamp/);
  ask='103';size='0';await assert.rejects(scanBooks(0,0),/Bitstamp/);
  size='2';bitstamp-=8;await assert.rejects(scanBooks(0,0),/5 seconds/);
  bitstamp-=30;await assert.rejects(scanBooks(0,0),/stale/);
 }finally{globalThis.fetch=old}
});
