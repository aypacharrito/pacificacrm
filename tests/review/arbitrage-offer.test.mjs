import test from 'node:test';
import assert from 'node:assert/strict';
import {assessOffer,offerPrompt} from '../../app/lib/arbitrage-offer.ts';

const row={lead:'private lead',location:'Ventura',evidence:'private evidence',verified:'yes',supplier:'private supplier',confirmed:'yes',
 offer:'One page with working intake form',terms:'One revision, delivered in 7 days',price:'100',supplierCost:'31.50',labor:'12',tools:'6.50',acquisition:'15',extras:'5',target:'30'};
test('bounded costs and margin gates separate estimates from missing inputs',()=>{
 assert.deepEqual(assessOffer(row),{cost:7000,profit:3000,margin:30,floor:10000,missing:[]});
 assert.equal(assessOffer({...row,price:'99.99'}).missing.length,1);
 assert.equal(assessOffer({...row,supplierCost:'31.51'}).floor,10002);
 for(const s of ['', '-2','1.234','1e5','  ','NaN']){
  const result=assessOffer({...row,extras:s});
  assert.equal(result.profit,null);assert.equal(result.margin,null);assert.equal(result.floor,null);
 }
 assert.equal(assessOffer({...row,target:'100'}).floor,null);
 assert.equal(assessOffer({...row,price:'0'}).margin,null);
 assert.equal(assessOffer({...row,confirmed:'',verified:''}).missing.length,2);
 assert.doesNotMatch(offerPrompt({...row,analysis:'private analysis'}),/private/);
 assert.match(offerPrompt(row),/\$30\.00/);
});
