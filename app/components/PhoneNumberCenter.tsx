"use client";

import { useEffect, useMemo, useState } from "react";

type Workspace={id:string;email:string;name:string;createdAt:number};
type Assignment={provider:"telnyx";workspaceId:string;workspaceEmail:string;workspaceName:string;phoneNumber:string;phoneSid:string;smsStatus:string;assignedAt:string;assignedBy:string};
type TelnyxStatus={configured:boolean;healthy:boolean;status:string;numbers?:Array<{id:string;phoneNumber:string;problems:string[]}>};
type CenterData={configured:boolean;storageConfigured:boolean;providerStatus:{telnyx:TelnyxStatus};workspaces:Workspace[];assignments:Assignment[]};

function formatted(phone:string){
  const digits=phone.replace(/\D/g,"");
  return digits.length===11?`+1 (${digits.slice(1,4)}) ${digits.slice(4,7)}-${digits.slice(7)}`:phone;
}

/** Platform owner only: Pacifica's Telnyx setup, and which workspace each Telnyx number belongs to. */
export default function PhoneNumberCenter({currentWorkspaceId,onAssignmentChange}:{currentWorkspaceId:string;onAssignmentChange:()=>void}){
  const [data,setData]=useState<CenterData|null>(null);
  const [selectedWorkspace,setSelectedWorkspace]=useState(currentWorkspaceId);
  const [busy,setBusy]=useState("");
  const [message,setMessage]=useState("Loading workspaces and Telnyx numbers…");

  async function load(){
    try{
      const response=await fetch("/api/admin/phone-numbers",{cache:"no-store"});
      const body=await response.json() as CenterData&{error?:string};
      if(!response.ok)throw new Error(body.error||"Phone Number Center could not load");
      setData(body);
      setSelectedWorkspace(current=>body.workspaces.some(workspace=>workspace.id===current)?current:(body.workspaces[0]?.id||""));
      setMessage(!body.storageConfigured?"Set the Upstash Redis variables in Cloudflare before assigning numbers.":body.providerStatus.telnyx.configured?"Ready to set up and assign Telnyx numbers. Workspace owners can also buy their own number in Settings → Calling.":"Add TELNYX_API_KEY in Cloudflare to connect Telnyx.");
    }catch(error){setMessage(error instanceof Error?error.message:"Phone Number Center could not load")}
  }

  useEffect(()=>{
    const timer=window.setTimeout(()=>void load(),0);
    return()=>window.clearTimeout(timer);
  },[]);
  const assignmentsByPhone=useMemo(()=>new Map((data?.assignments||[]).map(item=>[item.phoneNumber,item])),[data]);
  const selected=data?.workspaces.find(workspace=>workspace.id===selectedWorkspace);

  async function action(name:string,payload:Record<string,unknown>){
    const response=await fetch("/api/admin/phone-numbers",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:name,...payload})});
    const body=await response.json() as {error?:string;message?:string};
    if(!response.ok)throw new Error(body.error||"Telnyx request failed");
    return body;
  }

  async function setUpTelnyx(){
    if(!window.confirm("Set up Telnyx for Pacifica? This creates (or re-points) a messaging profile, a calling app and an outbound voice profile in your Telnyx account. It doesn't buy anything."))return;
    setBusy("telnyx-setup");setMessage("Setting up Telnyx…");
    try{const body=await action("telnyx-setup",{});setMessage(body.message||"Telnyx is set up.");await load()}
    catch(error){setMessage(error instanceof Error?error.message:"Telnyx setup failed")}
    finally{setBusy("")}
  }

  async function connectTelnyx(phoneNumber:string){
    if(!selected)return;
    const existing=assignmentsByPhone.get(phoneNumber);
    if(!window.confirm(existing&&existing.workspaceId!==selected.id?`Move ${formatted(phoneNumber)} from ${existing.workspaceName} to ${selected.name} and point its calls and texts at Pacifica?`:`Connect ${formatted(phoneNumber)} to ${selected.name}? Its calls and texts will come into Pacifica.`))return;
    setBusy(`telnyx-${phoneNumber}`);setMessage("Pointing the number at Pacifica and saving it…");
    try{const body=await action("telnyx-attach",{phoneNumber,workspaceId:selected.id});setMessage(body.message||"Number connected.");await load();onAssignmentChange()}
    catch(error){setMessage(error instanceof Error?error.message:"Connecting the number failed")}
    finally{setBusy("")}
  }

  async function markTelnyxSmsReady(assignment:Assignment){
    if(!window.confirm(`Confirm Telnyx shows ${formatted(assignment.phoneNumber)} on an APPROVED 10DLC campaign? Texts to cell phones are blocked until it is.`))return;
    setBusy(`sms-${assignment.phoneSid}`);setMessage("Saving the approved texting registration…");
    try{const body=await action("sms-status",{phoneSid:assignment.phoneSid,confirmed:true});setMessage(body.message||"Texting registration saved.");await load();onAssignmentChange()}
    catch(error){setMessage(error instanceof Error?error.message:"Texting registration update failed")}
    finally{setBusy("")}
  }

  return <section className="number-center">
    <header><div><span>Pacifica phone number center</span><h2>Telnyx numbers for every workspace.</h2><p>Every customer gets a private caller ID and inbound route tied to their workspace.</p></div><strong>{data?.storageConfigured?"CONTROL PLANE READY":"STORAGE REQUIRED"}</strong></header>
    {data?.providerStatus&&<div className="provider-health"><article><div><span>Telnyx</span><b>{data.providerStatus.telnyx.configured?"Connected":"Not connected"}</b><small>{data.providerStatus.telnyx.status}</small></div><em className={data.providerStatus.telnyx.healthy?"ready":data.providerStatus.telnyx.configured?"attention":"standby"}>{data.providerStatus.telnyx.healthy?"READY":data.providerStatus.telnyx.configured?"SETUP NEEDED":"OFF"}</em></article></div>}
    <div className="number-center-toolbar"><label><span>Assign to workspace</span><select value={selectedWorkspace} onChange={event=>setSelectedWorkspace(event.target.value)}>{(data?.workspaces||[]).map(workspace=><option key={workspace.id} value={workspace.id}>{workspace.name} · {workspace.email}</option>)}</select></label></div>
    <p className="number-center-message" role="status">{message}</p>
    {data?.providerStatus.telnyx.configured&&<div className="owned-number-list"><h3>Telnyx numbers</h3>
      <p>{data.providerStatus.telnyx.status}</p>
      <button disabled={busy!==""} onClick={()=>void setUpTelnyx()}>{busy==="telnyx-setup"?"Setting up…":"Set up Telnyx for Pacifica"}</button>
      {(data.providerStatus.telnyx.numbers||[]).map(number=>{const assignment=assignmentsByPhone.get(number.phoneNumber);const ready=!number.problems.length&&Boolean(assignment);return <article key={number.id}><div><b>{formatted(number.phoneNumber)}</b><span>{assignment?`${assignment.workspaceName} · ${assignment.smsStatus==="registered"?"texting approved":"texting registration needed"}`:"Not in a workspace yet"}</span>{number.problems.length>0&&<small>Needs fixing: {number.problems.join("; ")}</small>}</div><em className={ready?"ready":"attention"}>{ready?"READY":"NEEDS SETUP"}</em><button disabled={busy!==""||!selected} onClick={()=>void connectTelnyx(number.phoneNumber)}>{busy===`telnyx-${number.phoneNumber}`?"Connecting…":ready&&assignment?.workspaceId===selected?.id?"Re-check":`Connect to ${selected?.name||"workspace"}`}</button>{assignment&&assignment.smsStatus!=="registered"&&<button disabled={busy!==""} onClick={()=>void markTelnyxSmsReady(assignment)}>Texting approved</button>}</article>})}
    </div>}
    <footer><b>Protected setup</b><span>Only the Pacifica platform owner can reassign numbers. A new number is not automatically reputation-ready: register each customer and number for SHAKEN/STIR and CNAM in Telnyx before scaling calls. Do not rotate numbers to escape a spam label. Texts to cell phones stay blocked until the number is on an approved 10DLC campaign in Telnyx.</span></footer>
  </section>;
}
