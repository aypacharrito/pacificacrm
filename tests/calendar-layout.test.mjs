import test from 'node:test';
import assert from 'node:assert/strict';
import {weekLayout,compactTime,compactTimeRange} from '../app/lib/calendar-presentation.ts';
import {monthGridDays,calendarTitle} from '../app/lib/calendar-navigation.ts';

const week=Array.from({length:7},(_,i)=>new Date(2026,11,6+i));
const timed=(id,day,hour)=>({id,dueAt:new Date(2026,11,day,hour).toISOString(),durationMinutes:30});
const allDay=(id,start,end)=>({id,dueAt:start+'T12:00:00',allDay:true,allDayDate:start,allDayEnd:end});

test('a day never shows more lines than fit: capacity-1 events plus "+N more"',()=>{
 const entries=Array.from({length:6},(_,i)=>timed('t'+i,8,9+i));
 const layout=weekLayout(week,entries,4);
 assert.equal(layout.pieces.length,3);assert.equal(layout.hidden[2],3);assert.equal(layout.limit[2],3);
 assert.ok(layout.pieces.every(piece=>piece.lane<3));
 const fits=weekLayout(week,entries.slice(0,4),4);assert.equal(fits.pieces.length,4);assert.equal(fits.hidden[2],0);
});

test('multi-day events are one bar in the same lane across their days; single-day events fill the lanes below',()=>{
 const layout=weekLayout(week,[timed('a',9,10),allDay('conf','2026-12-08','2026-12-11'),timed('b',8,9)],4);
 const bar=layout.pieces.find(piece=>piece.item.id==='conf');
 assert.deepEqual([bar.start,bar.span,bar.lane,bar.spanning],[2,3,0,true]);
 assert.equal(layout.pieces.find(piece=>piece.item.id==='a').lane,1);
 assert.equal(layout.pieces.find(piece=>piece.item.id==='b').lane,1);
});

test('bars that cross the week edge are marked as continuing',()=>{
 const layout=weekLayout(week,[allDay('ooo','2026-12-11','2026-12-15')],4);
 assert.equal(layout.pieces[0].continuesAfter,true);assert.equal(layout.pieces[0].continuesBefore,false);
 const next=weekLayout(Array.from({length:7},(_,i)=>new Date(2026,11,13+i)),[allDay('ooo','2026-12-11','2026-12-15')],4);
 assert.equal(next.pieces[0].continuesBefore,true);assert.equal(next.pieces[0].span,2);
});

test('a bar is cut where a crowded day has no room for its lane, and that day counts it in "+N more"',()=>{
 const busy=Array.from({length:3},(_,i)=>timed('x'+i,9,9+i));
 const layout=weekLayout(week,[allDay('a','2026-12-07','2026-12-11'),allDay('b','2026-12-07','2026-12-11'),...busy],2);
 // Wednesday (index 3) has 5 events in 2 lines: one shown, "+4 more"; the second bar skips that day only.
 assert.equal(layout.hidden[3],4);
 const second=layout.pieces.filter(piece=>piece.item.id==='b');
 assert.deepEqual(second.map(piece=>[piece.start,piece.span]),[[1,2],[4,1]]);
});

test('month grid uses only the weeks the month needs and titles read like Google Calendar',()=>{
 assert.equal(monthGridDays(new Date(2026,11,7)).length,35);
 assert.equal(monthGridDays(new Date(2026,7,1)).length,42);
 assert.equal(monthGridDays(new Date(2026,1,1)).length,28);
 const plain=text=>text.replace(/\s/g,' ');
 assert.equal(plain(calendarTitle('week',new Date(2026,11,7),week,'en-US')),'Dec 6 – 12, 2026');
 assert.equal(plain(calendarTitle('day',new Date(2026,11,7),[],'en-US')),'Monday, December 7, 2026');
 assert.equal(compactTime(new Date(2026,11,7,8,30),'en-US'),'8:30am');
 assert.equal(compactTime(new Date(2026,11,7,13),'en-US'),'1pm');
 assert.equal(compactTimeRange(new Date(2026,11,7,10),new Date(2026,11,7,10,30),'en-US'),'10 – 10:30am');
 assert.equal(compactTimeRange(new Date(2026,11,7,11,30),new Date(2026,11,7,13),'en-US'),'11:30am – 1pm');
});
