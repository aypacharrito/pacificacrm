"use client";

import { useEffect, useMemo, useState } from "react";

type Workspace={id:string;email:string;name:string;createdAt:number};
type OwnedNumber={sid:string;phoneNumber:string;friendlyName:string;capabilities:{voice?:boolean;sms?:boolean;mms?:boolean};voiceReady:boolean};
type Assignment={provider:"twilio"|"telnyx";workspaceId:string;workspaceEmail:string;workspaceName:string;phoneNumber:string;phoneSid:string;smsStatus:string;assignedAt:string;assignedBy:string};
type SearchNumber={phoneNumber:string;friendlyName:string;locality:string;region:string;postalCode:string;capabilities:{voice?:boolean;sms?:boolean;mms?:boolean}};
type ProviderStatus={twilio:{configured:boolean;healthy:boolean;applicationName:string;applicationSidLast4:string;currentVoiceUrl:string;error?:string};telnyx:{configured:boolean;healthy:boolean;status:string;numbers?:Array<{id:string;phoneNumber:string;problems:string[]}>}};
type CenterData={configured:boolean;smsSendingEnabled:boolean;storageConfigured:boolean;voiceUrl:string;providerStatus:ProviderStatus;workspaces:Workspace[];numbers:OwnedNumber[];assignments:Assignment[]};

function formatted(phone:string){
  const digits=phone.replace(/\D/g,"");
  return digits.length===11?`+1 (${digits.slice(1,4)}) ${digits.slice(4,7)}-${digits.slice(7)}`:phone;
}

export default function PhoneNumberCenter({currentWorkspaceId,onAssignmentChange}:{currentWorkspaceId:string;onAssignmentChange:()=>void}){
  const [data,setData]=useState<CenterData|null>(null);
  const [selectedWorkspace,setSelectedWorkspace]=useState(currentWorkspaceId);
  const [areaCode,setAreaCode]=useState("818");
  const [results,setResults]=useState<SearchNumber[]>([]);
  const [busy,setBusy]=useState("");
  const [message,setMessage]=useState("Loading customer workspaces and Twilio numbers…");

  async function load(){
    try{
      const response=await fetch("/api/admin/phone-numbers",{cache:"no-store"});
      const body=await response.json() as CenterData&{error?:string};
      if(!response.ok)throw new Error(body.error||"Phone Number Center could not load");
      setData(body);
      setSelectedWorkspace(current=>body.workspaces.some(workspace=>workspace.id===current)?current:(body.workspaces[0]?.id||""));
      setMessage(!body.storageConfigured?"Set the Upstash Redis variables in Cloudflare before assigning numbers.":body.providerStatus.telnyx.configured?"Ready to set up and assign Telnyx numbers.":body.providerStatus.twilio.configured?"Ready to provision and assign numbers.":"Add TELNYX_API_KEY in Cloudflare to connect Telnyx.");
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
    const body=await response.json() as {error?:string;message?:string;numbers?:SearchNumber[]};
    if(!response.ok)throw new Error(body.error||"Twilio request failed");
    return body;
  }

  async function search(){
    if(!/^\d{3}$/.test(areaCode)){setMessage("Enter a three-digit US area code.");return}
    setBusy("search");setMessage(`Searching ${areaCode} voice and SMS numbers…`);
    try{const body=await action("search",{areaCode});setResults(body.numbers||[]);setMessage(body.numbers?.length?`${body.numbers.length} available numbers found.`:`No ${areaCode} numbers are currently available.`)}
    catch(error){setMessage(error instanceof Error?error.message:"Number search failed")}
    finally{setBusy("")}
  }

  async function repairVoice(){
    if(!window.confirm(`Update the configured Twilio Voice application to send calls to ${data?.voiceUrl} using HTTP POST?`))return;
    setBusy("repair");setMessage("Repairing the Twilio Voice application…");
    try{const body=await action("repair",{confirmed:true});setMessage(body.message||"Twilio Voice setup repaired.");await load()}
    catch(error){setMessage(error instanceof Error?error.message:"Voice repair failed")}
    finally{setBusy("")}
  }

  async function assignOwned(number:OwnedNumber){
    if(!selected)return;
    const existing=assignmentsByPhone.get(number.phoneNumber);
    const warning=existing&&existing.workspaceId!==selected.id?`This will move ${formatted(number.phoneNumber)} from ${existing.workspaceName} to ${selected.name}. Continue?`:`Assign ${formatted(number.phoneNumber)} to ${selected.name}?`;
    if(!window.confirm(warning))return;
    setBusy(number.sid);setMessage("Configuring the Voice webhook and saving the workspace assignment…");
    try{const body=await action("assign",{phoneSid:number.sid,phoneNumber:number.phoneNumber,workspaceId:selected.id});setMessage(body.message||"Number assigned.");await load();onAssignmentChange()}
    catch(error){setMessage(error instanceof Error?error.message:"Assignment failed")}
    finally{setBusy("")}
  }

  async function purchase(number:SearchNumber){
    if(!selected)return;
    const confirmed=window.confirm(`Purchase ${formatted(number.phoneNumber)} from Twilio and assign it to ${selected.name}? Twilio will add its recurring monthly number fee and usage charges to your account.`);
    if(!confirmed)return;
    setBusy(number.phoneNumber);setMessage("Purchasing the number, configuring Voice, and assigning the workspace…");
    try{const body=await action("purchase",{phoneNumber:number.phoneNumber,workspaceId:selected.id,confirmed:true});setMessage(body.message||"Number purchased and assigned.");setResults([]);await load();onAssignmentChange()}
    catch(error){setMessage(error instanceof Error?error.message:"Purchase failed")}
    finally{setBusy("")}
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

  async function markSmsReady(number:OwnedNumber){
    const assignment=assignmentsByPhone.get(number.phoneNumber);if(!assignment)return;
    const messagingServiceSid=window.prompt("Paste the approved Twilio Messaging Service SID (starts with MG). Leave blank only if this number is registered without one.","");if(messagingServiceSid===null)return;
    if(!window.confirm(`Confirm Twilio shows the A2P campaign for ${formatted(number.phoneNumber)} as APPROVED? Do not enable automatic texts while it is pending or rejected.`))return;
    setBusy(`sms-${number.sid}`);setMessage("Saving the approved SMS registration…");
    try{const body=await action("sms-status",{phoneSid:number.sid,messagingServiceSid,confirmed:true});setMessage(body.message||"SMS registration saved.");await load();onAssignmentChange()}
    catch(error){setMessage(error instanceof Error?error.message:"SMS registration update failed")}
    finally{setBusy("")}
  }

  return <section className="number-center">
    <header><div><span>Pacifica phone number center</span><h2>Buy once. Assign without redeploying.</h2><p>Every customer gets a private caller ID and inbound route tied to their Clerk workspace.</p></div><strong>{data?.storageConfigured?"CONTROL PLANE READY":"STORAGE REQUIRED"}</strong></header>
    {data?.providerStatus&&<div className="provider-health">{data.providerStatus.twilio.configured?<article><div><span>Voice provider</span><b>Twilio · {data.providerStatus.twilio.applicationName}</b><small>Application …{data.providerStatus.twilio.applicationSidLast4} · {data.providerStatus.twilio.currentVoiceUrl}</small></div><em className={data.providerStatus.twilio.healthy?"ready":"attention"}>{data.providerStatus.twilio.healthy?"HEALTHY":"APP URL MISMATCH"}</em>{!data.providerStatus.twilio.healthy&&<button disabled={busy!==""} onClick={()=>void repairVoice()}>{busy==="repair"?"Repairing…":"Repair Voice setup"}</button>}</article>:<article><div><span>Twilio</span><b>Not connected</b><small>{data.providerStatus.twilio.error||"Twilio credentials aren't set in Cloudflare."}</small></div><em className="standby">OFF</em></article>}<article><div><span>Telnyx</span><b>{data.providerStatus.telnyx.configured?"Connected":"Not connected"}</b><small>{data.providerStatus.telnyx.status}</small></div><em className={data.providerStatus.telnyx.healthy?"ready":data.providerStatus.telnyx.configured?"attention":"standby"}>{data.providerStatus.telnyx.healthy?"READY":data.providerStatus.telnyx.configured?"SETUP NEEDED":"OFF"}</em></article></div>}
    <div className="number-center-toolbar"><label><span>Assign to workspace</span><select value={selectedWorkspace} onChange={event=>setSelectedWorkspace(event.target.value)}>{(data?.workspaces||[]).map(workspace=><option key={workspace.id} value={workspace.id}>{workspace.name} · {workspace.email}</option>)}</select></label>{data?.providerStatus.twilio.configured&&<label><span>Search local area code</span><div><input inputMode="numeric" maxLength={3} value={areaCode} onChange={event=>setAreaCode(event.target.value.replace(/\D/g,"").slice(0,3))}/><button disabled={busy!==""||!data?.storageConfigured} onClick={()=>void search()}>{busy==="search"?"Searching…":"Find numbers"}</button></div></label>}</div>
    <p className="number-center-message" role="status">{message}</p>
    {results.length>0&&<div className="number-search-results"><h3>Available to purchase</h3>{results.map(number=><article key={number.phoneNumber}><div><b>{formatted(number.phoneNumber)}</b><span>{[number.locality,number.region].filter(Boolean).join(", ")||"United States"}</span></div><small>{number.capabilities.voice?"VOICE":""}{number.capabilities.sms?" · SMS":""}</small><button disabled={busy!==""} onClick={()=>void purchase(number)}>{busy===number.phoneNumber?"Purchasing…":"Buy & assign"}</button></article>)}</div>}
    {data&&!data.smsSendingEnabled&&data.assignments.some(item=>item.smsStatus==="registered")&&<div className="sms-owner-setup"><b>Registration recorded · sending paused</b><p>In Cloudflare → your Worker → Settings → Variables and Secrets, set <code>TWILIO_A2P_APPROVED</code> to <code>true</code> for Production, then redeploy. Enable it only after Twilio approves the number’s campaign.</p></div>}
    {data?.providerStatus.telnyx.configured&&<div className="owned-number-list"><h3>Telnyx numbers</h3>
      <p>{data.providerStatus.telnyx.status}</p>
      <button disabled={busy!==""} onClick={()=>void setUpTelnyx()}>{busy==="telnyx-setup"?"Setting up…":"Set up Telnyx for Pacifica"}</button>
      {(data.providerStatus.telnyx.numbers||[]).map(number=>{const assignment=assignmentsByPhone.get(number.phoneNumber);const ready=!number.problems.length&&assignment?.provider==="telnyx";return <article key={number.id}><div><b>{formatted(number.phoneNumber)}</b><span>{assignment?`${assignment.workspaceName} · ${assignment.smsStatus==="registered"?"texting approved":"texting registration needed"}`:"Not in a workspace yet"}</span>{number.problems.length>0&&<small>Needs fixing: {number.problems.join("; ")}</small>}</div><em className={ready?"ready":"attention"}>{ready?"READY":"NEEDS SETUP"}</em><button disabled={busy!==""||!selected} onClick={()=>void connectTelnyx(number.phoneNumber)}>{busy===`telnyx-${number.phoneNumber}`?"Connecting…":ready&&assignment?.workspaceId===selected?.id?"Re-check":`Connect to ${selected?.name||"workspace"}`}</button>{assignment?.provider==="telnyx"&&assignment.smsStatus!=="registered"&&<button disabled={busy!==""} onClick={()=>void markTelnyxSmsReady(assignment)}>Texting approved</button>}</article>})}
    </div>}
    {data?.providerStatus.twilio.configured&&<div className="owned-number-list"><h3>Owned Twilio numbers</h3>{(data?.numbers||[]).map(number=>{const assignment=assignmentsByPhone.get(number.phoneNumber);return <article key={number.sid}><div><b>{formatted(number.phoneNumber)}</b><span>{assignment?`${assignment.workspaceName} · ${assignment.workspaceEmail}`:"Unassigned"}</span></div><div className="number-readiness"><em className={number.voiceReady?"ready":"attention"}>{number.voiceReady?"VOICE READY":"VOICE NEEDS CONFIG"}</em><em className={assignment?.smsStatus==="registered"?"ready":"attention"}>{assignment?.smsStatus==="registered"?"SMS REGISTERED":"A2P REQUIRED"}</em></div>{assignment&&assignment.smsStatus!=="registered"&&<button disabled={busy!==""} onClick={()=>void markSmsReady(number)}>{busy===`sms-${number.sid}`?"Saving…":"Confirm A2P approval"}</button>}<button disabled={busy!==""||!data?.storageConfigured} onClick={()=>void assignOwned(number)}>{busy===number.sid?"Assigning…":assignment?.workspaceId===selectedWorkspace?"Assigned":"Assign"}</button></article>})}{data&&!data.numbers.length&&<p>No Twilio numbers are owned by the connected account yet.</p>}</div>}
    <footer><b>Protected setup</b><span>Only the Pacifica platform owner can purchase or reassign numbers. A new number is not automatically reputation-ready: register each customer and number for Voice Integrity, SHAKEN/STIR, and CNAM before scaling calls. Do not rotate numbers to escape a spam label. SMS remains blocked until that customer’s A2P Brand, Campaign, and Messaging Service are approved.</span></footer>
  </section>;
}
