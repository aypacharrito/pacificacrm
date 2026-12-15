import test from 'node:test';
import assert from 'node:assert/strict';
import {caseStore} from '../app/lib/client-case-store.ts';
import {caseCalendar,casesFor} from '../app/lib/client-cases.ts';
import {randomBytes} from 'node:crypto';
const owner={workspace:'demo',member:'demo',role:'owner',industry:'legal'};
const contacts=[{id:41,importedAt:'stamp'},{id:42}];
const create={action:'create',title:'Training matter',owner:'Test desk',type:'I-360 · SIJ'};
const scan={action:'file',kind:'Court notice',name:'notice.pdf',bytes:Buffer.from('%PDF-1.4 fixture').toString('base64')};
function setup(t){
 const prior=process.env.WORKSPACE_ENCRYPTION_KEY;
 process.env.WORKSPACE_ENCRYPTION_KEY=randomBytes(32).toString('hex');
 t.after(()=>{if(prior===undefined)delete process.env.WORKSPACE_ENCRYPTION_KEY;else process.env.WORKSPACE_ENCRYPTION_KEY=prior});
 const rows=new Map();
 const db=async([op,...args])=>{
  if(op==='GET')return rows.get(args[0])??null;
  assert.equal(op,'EVAL');
  const [,count,index]=args;
  const [expected,value,file]=args.slice(2+count);
  if((rows.get(index)||'')!==expected)return 0;
  rows.set(index,value);
  if(count===2)rows.set(args[3],file);
  return 1;
 };
 const load=(user=owner,people=contacts)=>caseStore(user,people,db);
 async function apply(change,override={}){
  const store=await load(),{revision,cases}=store.read();
  return store.apply({leadId:41,stamp:'stamp',caseId:cases[0]?.id,revision,change,...override});
 }
 return {load,apply,rows};
}
test('only the legal workspace owner can open the sealed index, never with missing encryption',async t=>{
 const {load,apply,rows}=setup(t);
 for(const override of [{member:'elsewhere'},{role:'agent'},{role:'manager'},{industry:'insurance'}])await assert.rejects(load({...owner,...override}),{status:403});
 await apply(create);
 assert.ok([...rows.values()].every(s=>s.startsWith('pfenc:v1:')&&!s.includes('Training')));
 assert.equal((await load({...owner,member:'second',workspace:'second'})).read().cases.length,0);
 delete process.env.WORKSPACE_ENCRYPTION_KEY;
 await assert.rejects(load(),{status:503});
});
test('renamed, deleted or reused IDs cannot move files, and versions stay with one case',async t=>{
 const {load,apply,rows}=setup(t);
 await assert.rejects(apply(create,{leadId:42,stamp:''}),/creation date/);
 const a=(await apply(create)).cases[0];
 await assert.rejects(apply(scan,{leadId:42,stamp:''}),{status:404});
 const file=(await apply(scan)).cases[0].files[0];
 assert.equal((await (await load()).file(a.id,file.id)).content.toString('base64'),scan.bytes);
 await assert.rejects(apply(scan),/already here/);
 await assert.rejects(apply({...scan,bytes:Buffer.from('<html>').toString('base64')}),/PDF/);
 const b=await apply({...scan,bytes:Buffer.from('%PDF-new').toString('base64')});
 assert.equal(b.cases[0].files.length,2);
 const other=(await apply({...create,title:'Second matter'})).cases[0];
 await assert.rejects((await load()).file(other.id,file.id),{status:404});
 for(const person of [{id:41,importedAt:'different'},{...contacts[0],deletedAt:'removed'}]){
  const store=await load(owner,[person]);
  assert.deepEqual(store.read().cases,[]);
  await assert.rejects(store.file(a.id,file.id),{status:404});
 }
 assert.ok([...rows.values()].every(s=>!s.includes(scan.bytes)&&!s.includes('notice.pdf')));
});
test('lost reply and simultaneous writers cannot repeat or replace a task',async t=>{
 const {apply,load}=setup(t);
 const saved=await apply(create),id=saved.cases[0].id;
 const stale=await load(),cmd={change:{action:'task',title:'Review order',owner:'Staff',day:'2027-03-14'},leadId:41,stamp:'stamp',caseId:id,revision:saved.revision};
 const result=await stale.apply(cmd);
 await assert.rejects(stale.apply(cmd),{status:409});
 await assert.rejects(apply(cmd.change,{revision:saved.revision}),{status:409});
 assert.equal(casesFor(result,contacts[1]).length,0);
 const task=caseCalendar(result.cases)[0];
 assert.equal(task.allDayDate,'2027-03-14');assert.equal(task.reminderState,'off');
 assert.equal(caseCalendar((await apply({action:'resolve',task:result.cases[0].tasks[0].id,done:true})).cases).length,0);
 await assert.rejects(apply({...cmd.change,day:'2027-02-30'}),/valid task/);
});
test('source-bound provisional date stays visible after an unsuccessful manual review',async t=>{
 const {apply}=setup(t);
 await apply(create);
 const hearing={action:'hearing',at:'2027-04-15T14:00:00.000Z',zone:'America/New_York',source:'missing'};
 await assert.rejects(apply(hearing),/notice/);
 hearing.source=(await apply(scan)).cases[0].files[0].id;
 const book=await apply(hearing);
 await assert.rejects(apply(hearing),/already recorded/);
 const later=await apply({action:'check',result:'Access failed',source:hearing.source});
 assert.deepEqual(caseCalendar(later.cases),caseCalendar(book.cases));
 assert.match(caseCalendar(later.cases)[0].title,/Review required/);
 assert.equal(caseCalendar(later.cases)[0].reminderState,'off');
 await assert.rejects(apply({action:'check',result:'Verified by government',source:hearing.source}),/listed/);
});

test('tax years have separate encrypted files, require sources and invalidate stale calculations',async t=>{
 const {load,apply}=setup(t);
 const legal=await apply(create);
 const tax=async change=>{
  const store=await load({...owner,industry:'tax'});
  const {revision,cases}=store.read();
  return store.apply({leadId:41,stamp:'stamp',revision,caseId:cases[0]?.id,change});
 };
 const start={action:'create',type:'Form 1040',year:2026,owner:'Reviewer'};
 const first=await tax(start);
 assert.equal(first.cases.length,1);
 assert.equal(first.cases[0].year,2026);
 await assert.rejects(tax(start),/distinct/);
 await assert.rejects(tax({action:'stage',stage:'Accepted externally'}),/receipt/);
 await assert.rejects(tax({action:'check'}),/Unavailable/);
 const source=(await tax({...scan,kind:'W-2'})).cases[0].files[0];
 const draft={action:'tax',draft:{confirmed:true,filing:'Single',w2:[{source:source.id,wages:6610000,withheld:600000}]}};
 assert.ok((await tax(draft)).cases[0].draft.confirmed);
 await assert.rejects(apply(draft),/worksheet/);
 const other={...scan,kind:'1099',bytes:Buffer.from('%PDF-second fixture').toString('base64')};
 assert.equal((await tax(other)).cases[0].draft.confirmed,false);
 await assert.rejects(tax(draft),/worksheet/);
 const prior=await tax({...start,year:2025});
 assert.equal(prior.cases.length,2);
 assert.equal(prior.cases[0].files.length,0);
 assert.deepEqual((await load()).read(),legal);
});
