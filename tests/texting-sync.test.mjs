import test from "node:test";
import assert from "node:assert/strict";
import {syncTextingStatus} from "../app/lib/texting-sync.ts";
import {telnyxTextingStatus} from "../app/lib/telnyx.ts";

const assignment={provider:"telnyx",workspaceId:"w1",workspaceEmail:"owner@example.com",workspaceName:"Agency",phoneNumber:"+18185550100",phoneSid:"n1",smsStatus:"registration-required",assignedAt:"2026-12-01T00:00:00Z",assignedBy:"auto"};
function deps(texting,cache={}){
  const saved=[];
  return {saved,deps:{configured:()=>true,status:async()=>texting,save:async item=>{saved.push(item);return item},cacheGet:async key=>cache[key]??null,cacheSet:async(key,value)=>{cache[key]=value}}};
}

test("a number Telnyx shows ASSIGNED is saved as registered, so texting turns on without a button",async()=>{
  const {saved,deps:d}=deps({ready:true,state:"assigned",detail:"",approvedCampaignId:"c1"});
  const result=await syncTextingStatus(assignment,d);
  assert.equal(result.assignment.smsStatus,"registered");
  assert.equal(saved.length,1);
  assert.equal(saved[0].assignedAt,assignment.assignedAt);
});

test("a number still waiting keeps pending and passes the reason on",async()=>{
  const {saved,deps:d}=deps({ready:false,state:"unassigned",detail:"still waiting",approvedCampaignId:""});
  const result=await syncTextingStatus(assignment,d);
  assert.equal(result.assignment.smsStatus,"registration-required");
  assert.equal(result.texting.detail,"still waiting");
  assert.equal(saved.length,0);
});

test("registered numbers, missing numbers and no Telnyx key never call Telnyx",async()=>{
  let calls=0;const d={...deps(null).deps,status:async()=>{calls++;throw new Error("no")}};
  await syncTextingStatus({...assignment,smsStatus:"registered"},d);
  await syncTextingStatus(null,d);
  await syncTextingStatus(assignment,{...d,configured:()=>false});
  assert.equal(calls,0);
});

test("Telnyx is asked once a minute per number and a failure leaves things unchanged",async()=>{
  let calls=0;const cache={};
  const d={...deps(null,cache).deps,status:async()=>{calls++;return {ready:false,state:"assigning",detail:"adding",approvedCampaignId:"c1"}}};
  await syncTextingStatus(assignment,d);await syncTextingStatus(assignment,d);
  assert.equal(calls,1);
  const failed=await syncTextingStatus(assignment,{...d,cacheGet:async()=>null,status:async()=>{throw new Error("down")}});
  assert.equal(failed.assignment.smsStatus,"registration-required");
  assert.equal(failed.texting,null);
});

async function withTelnyx(routes,run){
  const original=globalThis.fetch,key=process.env.TELNYX_API_KEY;process.env.TELNYX_API_KEY="test-key";
  const seen=[];
  globalThis.fetch=async(url,init)=>{const path=String(url).replace("https://api.telnyx.com/v2","");seen.push(`${init?.method||"GET"} ${path}`);const hit=Object.entries(routes).find(([prefix])=>path.startsWith(prefix));const [status,body]=hit?hit[1]:[404,{errors:[{code:"10005",title:"Not found"}]}];return new Response(JSON.stringify(body),{status})};
  const error=console.error;console.error=()=>{};
  try{return await run(seen)}finally{globalThis.fetch=original;console.error=error;if(key===undefined)delete process.env.TELNYX_API_KEY;else process.env.TELNYX_API_KEY=key}
}

test("ASSIGNED in Telnyx means ready",async()=>{
  await withTelnyx({"/10dlc/phone_number_campaigns/":[200,{phoneNumber:"+18185550100",campaignId:"c1",assignmentStatus:"ASSIGNED"}]},async()=>{
    const status=await telnyxTextingStatus("+18185550100");
    assert.equal(status.ready,true);
  });
});

test("an approved campaign without this number offers to add it, read-only",async()=>{
  await withTelnyx({"/10dlc/brand":[200,{records:[{brandId:"b1",status:"OK"}]}],"/10dlc/campaign?":[200,{records:[{campaignId:"c1",status:"ACTIVE",campaignStatus:"MNO_PROVISIONED"}]}]},async seen=>{
    const status=await telnyxTextingStatus("+18185550100");
    assert.equal(status.ready,false);assert.equal(status.approvedCampaignId,"c1");
    assert.match(status.detail,/approved/);
    assert.ok(seen.every(line=>line.startsWith("GET ")));
  });
});

test("a campaign still in carrier review says so",async()=>{
  await withTelnyx({"/10dlc/brand":[200,{records:[{brandId:"b1",status:"OK"}]}],"/10dlc/campaign?":[200,{records:[{campaignId:"c1",status:"ACTIVE",campaignStatus:"MNO_PENDING"}]}]},async()=>{
    const status=await telnyxTextingStatus("+18185550100");
    assert.equal(status.approvedCampaignId,"");
    assert.match(status.detail,/waiting for carrier approval/);
  });
});

test("pending and failed assignments are explained",async()=>{
  await withTelnyx({"/10dlc/phone_number_campaigns/":[200,{campaignId:"c1",assignmentStatus:"PENDING_ASSIGNMENT"}]},async()=>{
    assert.equal((await telnyxTextingStatus("+18185550100")).state,"assigning");
  });
  await withTelnyx({"/10dlc/phone_number_campaigns/":[200,{campaignId:"c1",assignmentStatus:"FAILED_ASSIGNMENT",failureReasons:"number not on messaging profile"}]},async()=>{
    assert.match((await telnyxTextingStatus("+18185550100")).detail,/messaging profile/);
  });
});
