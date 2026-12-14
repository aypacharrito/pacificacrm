import test from 'node:test';
import assert from 'node:assert/strict';
import {expiredRecordingSids,markRecordingsDeleted,parseCallReview,callReviewEmail,RECORDING_RETENTION_DAYS} from '../app/lib/call-recording-retention.ts';
import {mergeStoredWorkspace} from '../app/lib/workspace-storage.ts';
import {defaultWorkspaceProfile} from '../app/lib/workspace-profile.ts';
import {mergeRecordingUpdates} from '../app/lib/recording-updates.ts';

const sid=n=>`${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-a${String(n).repeat(3)}-${String(n).repeat(12)}`;
const now=Date.parse('2026-12-07T12:00:00Z');
const daysAgo=d=>new Date(now-d*86400000).toISOString();
const log=(id,d,extra={})=>({id,callSid:'v3:call'+String(id).repeat(12),name:'Ana',phone:'8185550100',startedAt:daysAgo(d),duration:60,outcome:'Completed',status:'completed',campaign:'Pacifica',source:'Dialer',recordingSid:sid(id),recordingStatus:'completed',recordingUrl:`/api/phone/recordings?id=${sid(id)}`,...extra});

test('only recordings older than 7 days expire',()=>{
  assert.equal(RECORDING_RETENTION_DAYS,7);
  const logs=[log(1,8),log(2,6),log(3,30,{recordingDeletedAt:daysAgo(20)}),{id:4,startedAt:daysAgo(9)},log(5,7.01)];
  assert.deepEqual(expiredRecordingSids(logs,now),[sid(1),sid(5)]);
});

test('deleting keeps transcript and summary but drops the audio link',()=>{
  const logs=[log(1,8,{transcript:'hello',aiSummary:'{}'}),log(2,1)];
  const next=markRecordingsDeleted(logs,[sid(1)],new Date(now));
  assert.equal(next[0].recordingUrl,undefined);
  assert.equal(next[0].recordingStatus,'deleted');
  assert.equal(next[0].transcript,'hello');
  assert.equal(next[0].aiSummary,'{}');
  assert.equal(next[1],logs[1]);
  assert.equal(markRecordingsDeleted(logs,[],new Date(now)),logs);
});

test('an older client copy cannot bring deleted audio back',()=>{
  const server={leads:[],callLogs:markRecordingsDeleted([log(1,8)],[sid(1)],new Date(now)),profile:defaultWorkspaceProfile};
  const client={leads:[],callLogs:[log(1,8)],profile:defaultWorkspaceProfile};
  const merged=mergeStoredWorkspace(server,client);
  assert.equal(merged.callLogs[0].recordingUrl,undefined);
  assert.equal(merged.callLogs[0].recordingStatus,'deleted');
  assert.ok(merged.callLogs[0].recordingDeletedAt);
  const local=mergeRecordingUpdates([log(1,8)],server.callLogs);
  assert.equal(local[0].recordingUrl,undefined);
  assert.equal(local[0].recordingStatus,'deleted');
});

test('call review email leads with what is missing from notes',()=>{
  const review=parseCallReview(JSON.stringify({summary:'Wants full coverage on a 2019 Civic.',customerNeeds:['Full coverage'],objections:[],commitments:['Agent will call back Friday 3 PM'],nextStep:'Send quote',missingFromNotes:['Second driver: daughter, 17'],notesConflicts:['Notes say 2018 Civic; caller said 2019']}));
  assert.ok(review);
  const email=callReviewEmail({name:'Ana Ruiz',phone:'818-555-0100',startedAt:'2026-12-05T20:00:00Z',timeZone:'America/Los_Angeles',review,transcript:'x'.repeat(7000)});
  assert.match(email.subject,/Call review: Ana Ruiz .*2 to check/);
  assert.ok(email.text.indexOf('Not in your notes yet')<email.text.indexOf('Summary'));
  assert.match(email.text,/Second driver/);
  assert.match(email.text,/deleted automatically after 7 days/);
  assert.match(email.text,/cut off/);
  assert.equal(parseCallReview('not json'),null);
  const clean=callReviewEmail({name:'',phone:'',startedAt:'bad',timeZone:'America/Los_Angeles',review:{...review,missingFromNotes:[],notesConflicts:[]},transcript:'hi'});
  assert.match(clean.text,/Your notes cover everything/);
});
