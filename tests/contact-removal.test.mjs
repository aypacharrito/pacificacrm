import test from "node:test";
import assert from "node:assert/strict";
import {planContactRemoval, applyContactRemoval, undoContactRemoval} from "../app/lib/contact-removal.ts";
import {mergeLeadDeletions} from "../app/lib/lead-deletion.ts";

const archived = "2025-03-03T00:00:00.000Z";
const now = Date.parse("2026-01-01T00:00:00Z");
const base = {name:"Fixture",phone:"2025550110",email:"",automationEnabled:true,automationNextAt:"later",automationStatus:"queued"};
const contacts = [{...base,id:1},{...base,id:2,automationStatus:"paused",automationEnabled:false},
  {...base,id:3,deletedAt:archived,deletionUpdatedAt:archived},{...base,id:4,phone:"2025550111"}];

test("Undo restores each active duplicate's own workflow and preserves an earlier deletion across a cloud merge",()=>{
  const receipt=planContactRemoval(contacts,contacts[0],now);
  const deleted=applyContactRemoval(contacts,receipt);
  assert.deepEqual(deleted.map(row=>row.deletedAt),[receipt.at,receipt.at,archived,undefined]);
  const restored=undoContactRemoval(deleted,receipt,now);
  assert.equal(restored[0].automationStatus,"queued");
  assert.equal(restored[1].automationStatus,"paused");
  assert.equal(restored[1].automationEnabled,false);
  assert.deepEqual(mergeLeadDeletions(deleted,restored).map(row=>row.deletedAt),["","",archived,""]);
  assert.equal(restored[3],contacts[3]);
});
test("Undo respects a newer deletion and independent automation edits",()=>{
  const receipt=planContactRemoval(contacts,contacts[0],now);
  const removed=applyContactRemoval(contacts,receipt);
  const later=new Date(now+1000).toISOString();
  const current=[{...removed[0],deletionUpdatedAt:later},{...removed[1],automationUpdatedAt:later,automationStatus:"manual"}];
  const restored=undoContactRemoval(current,receipt,now+2000);
  assert.equal(restored[0],current[0]);
  assert.equal(restored[1].automationStatus,"manual");
  assert.equal(restored[1].deletedAt,"");
});
