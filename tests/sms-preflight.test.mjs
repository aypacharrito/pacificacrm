import test from 'node:test';
import assert from 'node:assert/strict';
import {assertSmsDeliveryHistory,savedDeliveryRecords} from '../app/lib/sms-preflight.ts';
const now=Date.parse('2026-09-21T20:00:00Z');
const record=(age,code=40008,status='failed')=>({date_created:new Date(now-age*3600000).toISOString(),error_code:code,status});
test('first attempt is allowed; a recent unreachable handset is blocked before submission',()=>{
 assert.doesNotThrow(()=>assertSmsDeliveryHistory([],now));
 assert.throws(()=>assertSmsDeliveryHistory([record(1)],now),/Pacifica blocked.*24 hours/);
});
test('repeated unreachable failures across days stay paused for a week',()=>{
 assert.throws(()=>assertSmsDeliveryHistory([record(48),record(96)],now),/7 days/);
 assert.doesNotThrow(()=>assertSmsDeliveryHistory([record(200),record(220)],now));
});
test('a newer delivery clears the temporary failure block; queued does not',()=>{
 assert.doesNotThrow(()=>assertSmsDeliveryHistory([record(2),record(1,null,'delivered')],now));
 assert.throws(()=>assertSmsDeliveryHistory([record(2),record(1,null,'queued')],now),/before sending/);
});
test('opt-out, invalid destination and filtering errors are held locally',()=>{
 for(const code of [40300,40001,40012,40002,40010])assert.throws(()=>assertSmsDeliveryHistory([record(1,code)],now),/before sending/);
});
test('saved contact history feeds the same check, only for texts sent to that number',()=>{
 const communications=[{channel:'sms',direction:'outbound',to:'+18185550101',status:'failed',errorCode:40008,sentAt:new Date(now-3600000).toISOString()},{channel:'sms',direction:'outbound',to:'+18185550199',status:'failed',errorCode:40300,sentAt:new Date(now-3600000).toISOString()},{channel:'sms',direction:'inbound',from:'+18185550101',status:'received'}];
 assert.throws(()=>assertSmsDeliveryHistory(savedDeliveryRecords(communications,'(818) 555-0101'),now),/24 hours/);
 assert.equal(savedDeliveryRecords(communications,'8185550101').length,1);
 assert.deepEqual(savedDeliveryRecords(undefined,'8185550101'),[]);
});
