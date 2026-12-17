"use client";

import { useEffect, useMemo, useState } from "react";

type Assignment={provider:"telnyx";workspaceId:string;workspaceEmail:string;workspaceName:string;phoneNumber:string;phoneSid:string;smsStatus:string;assignedAt:string;assignedBy:string;textingDetail?:string;canJoinCampaign?:boolean};
type OwnedNumber={id:string;phoneNumber:string;problems:string[]};
type CenterData={assignments:Assignment[];numbers:OwnedNumber[]};

function formatted(phone:string){
  const digits=phone.replace(/\D/g,"");
  return digits.length===11?`(${digits.slice(1,4)}) ${digits.slice(4,7)}-${digits.slice(7)}`:phone;
}

/** Platform owner only: every customer number and whose workspace it rings. Numbers are bought and assigned on their own. */
export default function PhoneNumberCenter({onAssignmentChange}:{onAssignmentChange:()=>void}){
  const [data,setData]=useState<CenterData|null>(null);
  const [busy,setBusy]=useState("");
  const [message,setMessage]=useState("");

  async function load(){
    try{
      const response=await fetch("/api/admin/phone-numbers",{cache:"no-store"});
      const body=await response.json() as CenterData&{error?:string};
      if(!response.ok)throw new Error(body.error||"Numbers could not load");
      setData(body);
    }catch(error){setMessage(error instanceof Error?error.message:"Numbers could not load")}
  }

  useEffect(()=>{
    const timer=window.setTimeout(()=>void load(),0);
    return()=>window.clearTimeout(timer);
  },[]);
  const assignmentsByPhone=useMemo(()=>new Map((data?.assignments||[]).map(item=>[item.phoneNumber,item])),[data]);

  async function markTextingApproved(assignment:Assignment){
    if(!window.confirm(`Confirm Telnyx shows ${formatted(assignment.phoneNumber)} on an approved 10DLC campaign? Texts to cell phones are blocked until it is.`))return;
    setBusy(assignment.phoneSid);setMessage("");
    try{
      const response=await fetch("/api/admin/phone-numbers",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"sms-status",phoneSid:assignment.phoneSid,confirmed:true})});
      const body=await response.json() as {error?:string};
      if(!response.ok)throw new Error(body.error||"Texting update failed");
      await load();onAssignmentChange();
    }catch(error){setMessage(error instanceof Error?error.message:"Texting update failed")}
    finally{setBusy("")}
  }

  async function joinCampaign(assignment:Assignment){
    if(!window.confirm(`Add ${formatted(assignment.phoneNumber)} to your approved 10DLC texting campaign? Telnyx charges a few cents once.`))return;
    setBusy(assignment.phoneSid);setMessage("");
    try{
      const response=await fetch("/api/admin/phone-numbers",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"join-campaign",phoneSid:assignment.phoneSid,confirmed:true})});
      const body=await response.json() as {error?:string;message?:string};
      if(!response.ok)throw new Error(body.error||"Couldn't add the number to the campaign");
      setMessage(body.message||"");await load();onAssignmentChange();
    }catch(error){setMessage(error instanceof Error?error.message:"Couldn't add the number to the campaign")}
    finally{setBusy("")}
  }

  const rows=data?.numbers||[];
  return <section className="number-center">
    <header><div><span>Admin</span><h2>Customer numbers</h2></div></header>
    {message&&<p className="number-center-message" role="status">{message}</p>}
    {data&&<div className="owned-number-list">
      {!rows.length&&<p>No numbers yet.</p>}
      {rows.map(number=>{const assignment=assignmentsByPhone.get(number.phoneNumber);const texting=assignment?.smsStatus==="registered";return <article key={number.id}>
        <div><b>{formatted(number.phoneNumber)}</b><span>{assignment?`${assignment.workspaceName} · ${texting?"texting on":"texting pending approval"}`:"Not in a workspace"}</span>{assignment&&!texting&&assignment.textingDetail&&<small>{assignment.textingDetail}</small>}{number.problems.length>0&&<small>Needs fixing in Telnyx: {number.problems.join("; ")}</small>}</div>
        {assignment&&!texting&&assignment.canJoinCampaign&&<button disabled={busy!==""} onClick={()=>void joinCampaign(assignment)}>{busy===assignment.phoneSid?"Adding…":"Add to approved campaign"}</button>}
        {assignment&&!texting&&!assignment.canJoinCampaign&&<button disabled={busy!==""} onClick={()=>void markTextingApproved(assignment)}>{busy===assignment.phoneSid?"Saving…":"Mark texting approved"}</button>}
      </article>})}
    </div>}
  </section>;
}
