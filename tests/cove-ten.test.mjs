import test from 'node:test';
import assert from 'node:assert/strict';
import {bots,runTen,parseDaily,replay} from '../app/lib/cove-ten.ts';

function fixture(){
 const lines=['unix,date,symbol,open,high,low,close,Volume BTC,Volume USD'];
 for(let i=0;i<3287;i++){
  const ms=Date.UTC(2017,0,1)+i*86400000;
  const price=1000+i%31;
  lines.push([ms/1000,new Date(ms).toISOString().slice(0,10),'BTC/USD',price,price+2,price-2,price+1,500,500000].join(','));
 }
 return lines;
}
test('ten individual paper ledgers, next open, no overlap, identical second run',()=>{
 const lines=fixture(),csv=lines.join('\n');
 const result=runTen(csv);
 assert.deepEqual(result,runTen([lines[0],...lines.slice(1).reverse()].join('\n')));
 assert.equal(bots.filter(b=>b.days<=5).length,5);
 assert.equal(bots.filter(b=>b.days>=45).length,5);
 for(const w of result){
  assert.equal(w.rows.length,10);
  const ids=new Set();
  for(const row of w.rows){
   for(const run of [row.result,row.stress]){
    let cash=5000,position=0;
    for(const e of run.events){
     assert.ok(!ids.has(e.id));ids.add(e.id);
     assert.equal(e.gross,Math.round(e.sats*e.fill/1e8));
     assert.equal(e.fee,Math.ceil(e.gross*0.004));
     assert.ok(e.day>=w.start&&e.day<=w.end);
     if(e.side==='in'){
      assert.equal(Date.parse(e.day)-Date.parse(e.signal),86400000);
      assert.equal(position,0);position=e.sats;cash-=e.gross+e.fee;
     }else{
      assert.equal(Date.parse(e.day)-Date.parse(e.signal),(row.days+1)*86400000);
      assert.equal(position,e.sats);position=0;cash+=e.gross-e.fee;
     }
     assert.equal(e.position,position);assert.equal(e.cash,cash);assert.ok(cash>=0);
    }
    assert.equal(position,0);assert.equal(cash-5000,run.net);
   }
  }
 }
});
test('missing days, malformed bars, volume gaps and duplicates fail closed',()=>{
 const lines=fixture();
 assert.throws(()=>parseDaily(lines.slice(0,-1).join('\n')),/every UTC/);
 lines[1]=lines[2];
 assert.throws(()=>parseDaily(lines.join('\n')),/duplicates/);
 lines[2]=lines[2].replace(',500,',',0,');
 assert.throws(()=>parseDaily(lines.join('\n')),/volume/);
 assert.throws(()=>parseDaily(fixture().join('\n').replace('1000,1002','1000,999')),/OHLC/);
});
test('future data does not affect earlier decisions and incomplete trades are excluded',()=>{
 const b=parseDaily(fixture().join('\n'));
 const rule={...bots[0],test:()=>true,days:5};
 const first=replay(b,365,383,rule);
 assert.equal(first.count,3);
 assert.equal(first.blocked,1);
 b[384].open=50;
 assert.deepEqual(first,replay(b,365,383,rule));
 b[364].volume=0.00001;
 assert.equal(replay(b,365,370,rule).count,0);
});
