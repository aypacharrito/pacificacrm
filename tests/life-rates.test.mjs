import test from 'node:test';
import assert from 'node:assert/strict';
import {approvedRows,compareLifeRates} from '../app/lib/life-rates.ts';
import {lifeDefaults,worksheetFields} from '../app/lib/auto-worksheet.ts';

// Synthetic matching fixtures, never production rate data.
const life={...lifeDefaults,state:'CA',tier:'Standard',benefit:'Level',sex:'Female',nicotine:'No',birthDate:'1970-09-09',faceAmount:'10000'};
const row={carrier:'Fixture',plan:'Test only',reference:'fixture-1',from:'2026-01-01',through:'2026-12-31',state:'CA',product:'Final expense',sex:'Female',nicotine:'No',age:56,ageBasis:'last',tier:'Standard',benefit:'Level',term:'',returnOfPremium:'',face:10000,monthlyCents:1234,assumption:'Synthetic fixture only'};
const compare=(input=life,rows=[row],date='2026-12-08')=>compareLifeRates(input,approvedRows(JSON.stringify(rows)),date);
test('approved rates require an exact effective scenario; a near match yields no premium',()=>{
 assert.equal(compare().results[0].monthlyCents,1234);assert.deepEqual(approvedRows(undefined),[]);
 for(const change of [{state:'OR'},{benefit:'Graded'},{sex:'Male'},{nicotine:'Yes'},{faceAmount:'10001'},{tier:'Preferred'},{birthDate:'1971-09-09'}])assert.deepEqual(compare({...life,...change}).results,[]);
 assert.equal(compare({...life,birthDate:'',age:'56'}).status,'incomplete');
 assert.equal(compare(life,[row],'2027-01-01').status,'no-match');assert.equal(compare({...life,tier:''}).status,'incomplete');
 assert.throws(()=>approvedRows(JSON.stringify([{...row,assumption:''}])));
});
test('nearest age and a monthly budget use only eligible approved coverage rows',()=>{
 const beforeBirthday={...life,amountBasis:'Premium budget',premium:'15',faceAmount:'',birthDate:'1970-03-09'};
 assert.equal(compare(beforeBirthday,[{...row,ageBasis:'nearest',age:57}]).results.length,1);
 const res=compare(beforeBirthday,[row,{...row,face:12000,monthlyCents:1490},{...row,face:15000,monthlyCents:1501}]);
 assert.deepEqual(res.results.map(r=>r.face),[12000,10000]);
});
test('recorded offers require a dated source and retain actual premium frequency',()=>{
 const offer={carrier:'Fixture',plan:'Example',coverage:'10000',premium:'123.50',frequency:'Annual',quotedOn:'2024-01-01',reference:'Illustration #fixture'};
 assert.deepEqual(worksheetFields({name:'Test',life,lifeOffers:[offer]}).lifeOffers,[offer]);
 for(const change of [{reference:''},{premium:'-45'},{frequency:'Unknown'},{coverage:'0'}])assert.throws(()=>worksheetFields({name:'Test',life,lifeOffers:[{...offer,...change}]}));
});
