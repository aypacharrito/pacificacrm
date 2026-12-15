import test from 'node:test';
import assert from 'node:assert/strict';
import {house} from '../app/lib/cove-paper.ts';
import {daily,dayPT,hourPT,hold,issue,matchReason,pdfRoot,residence,totals} from '../app/lib/property-desk.ts';
import {listed,parseSales,validFile} from '../app/lib/property-feed.ts';

const today='2026-12-15',notice={date:'2026-12-18',posted:'2026-12-10',file:'AB-1.pdf'};
const desc='Attorney at 22 Court St, LA, CA 90012. Residential condominium commonly known as 75 Demo Road, Unit 4, Sample, California 91234 for a sales price of $190,000.00.';
const d=residence(desc,notice);
const buyer={id:'1',data:{kind:'buyer',name:'Test',budget:'255000',type:'Condo',zips:'91234, 91235',consent:'yes',channel:'confirmed',until:today}};
const review={...d,...Object.fromEntries(house.map((f,i)=>[f,['190000','240000','15000','2000','5000','10000'][i]])),comps:'Local sales Dec 2026',stage:'Buyer review',checked:today,available:'yes',rights:'yes',evidence:'Reviewed',buyer:'1'};

test('Pacific local day and hour observe daylight saving',()=>{
 assert.equal(dayPT(Date.parse('2026-12-15T07:59:59Z')),'2026-12-14');
 assert.equal(hourPT(Date.parse('2026-12-15T16:00:00Z')),8);
 assert.equal(hourPT(Date.parse('2026-07-15T15:00:00Z')),8);
});
test('index only accepts future real property notices with safe government PDFs',()=>{
 const row='<tr><td class="views-field-field-nos-saledate"><span content="2026-12-18T00:00:00-08:00"></span></td><td><a href="'+pdfRoot+'AB-1.pdf">link</a></td><td class="views-field-field-nos-category"> Real Property </td><td><span content="2026-12-10T00:00:00-08:00"></span></td></tr>';
 assert.deepEqual(parseSales(row+row,today),[notice]);
 for(const bad of [row.replace('Real Property','Miscellaneous'),row.replace('2026-12-18',today),row.replace(pdfRoot,'https://other.test/'),row.replace('AB-1.pdf','../AB-1.pdf')])assert.deepEqual(parseSales(bad,today),[]);
 assert.throws(()=>parseSales('Blocked',today));
 for(const bad of ['a.pdf?x','../a.pdf','https://evil.test','x%2Fa.pdf'])assert.equal(validFile(bad),false);
});
test('only a residential property description can supply an address',()=>{
 assert.equal(d.name,'75 Demo Road, Unit 4, Sample, California 91234');
 assert.equal(d.quote,'190000.00');assert.equal(d.zip,'91234');
 assert.equal(d[house[0]],undefined);
 for(const bad of ['vacant land','50% interest in','undivided interest','sale cancelled'])assert.equal(residence(bad+' '+desc,notice),null);
 assert.equal(residence('Office at 1 St, LA, CA 90012',notice),null);
});
test('licensed listing import discards contacts, stale statuses and out of state sales',()=>{
 const x={id:'abc',price:400000,state:'CA',status:'Active',propertyType:'Single Family',zipCode:'92500',formattedAddress:'Test',listedDate:today,listingAgent:{email:'private'}};
 const h=listed([x,{...x,state:'NV'},{...x,status:'Inactive'},{...x,price:-1}],today);
 assert.equal(h.length,1);
 assert.ok(!JSON.stringify(h).includes('private'));
});
test('daily queue is stable, capped, deduplicated, excludes expired and tracked homes',()=>{
 const list=Array.from({length:6},(_,i)=>({...d,name:'Home '+i,origin:String(i)}));
 const picks=daily([...list,list[0]],[],today,2);
 assert.equal(picks.length,2);assert.deepEqual(picks,daily(list.reverse(),[],today,2));
 assert.equal(daily(list,[],today,1).length,1);
 assert.deepEqual(daily(list,[{data:{...picks[0],picked:today}}],today,2),[picks[1]]);
 assert.deepEqual(daily([d,d],[{data:d}],today,2),[]);
 assert.deepEqual(daily([d],[],notice.date,2),[]);
});
test('matches use buyer price, current eligibility, confirmed rights and explicit costs',()=>{
 assert.equal(hold(review,[buyer],today),'');
 for(const delta of [{type:'House'},{consent:''},{until:'2026-12-14'},{zips:'91233'},{budget:'239999'}])assert.ok(matchReason(review,{...buyer.data,...delta},today));
 for(const delta of [{source:''},{checked:'2026-12-14'},{rights:''},{evidence:''},{buyer:''},{comps:''},{Repairs:''},{Repairs:'-100'}])assert.ok(issue({...review,...delta},[buyer],today));
 assert.ok(issue({...review,stage:'Closed'},[buyer],today));
 assert.equal(issue({...d,stage:'Research'},[],today),'');
});
test('only settled actual amounts count and losses reduce the goal',()=>{
 const closed={...review,stage:'Closed',closed:today,receipt:'ref',received:'300000.45',spent:'294000'};
 assert.equal(issue(closed,[],today),'');
 assert.ok(issue({...closed,spent:''},[],today));
 const t=totals([closed,{...closed,received:'293000'},{...closed,closed:'2026-12-12'},{...review,due:today},{...review,stage:'Passed',due:today}].map(data=>({data})),today);
 assert.equal(t.net,5000.45);assert.equal(t.due.length,1);assert.equal(t.closed.length,2);
});
