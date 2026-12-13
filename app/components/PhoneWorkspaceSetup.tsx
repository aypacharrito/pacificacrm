"use client";

import {useEffect,useState} from "react";

type Available={phoneNumber:string;locality:string;region:string;monthlyCost:string;upfrontCost:string;currency:string};
type NumberStatus={phoneNumber:string;provider:string;smsStatus:string;canBuy:boolean;canManage:boolean;available:boolean;reason:string};

function formatted(phone:string){
  const digits=phone.replace(/\D/g,"");
  return digits.length===11?`(${digits.slice(1,4)}) ${digits.slice(4,7)}-${digits.slice(7)}`:phone;
}
const dollars=(value:string)=>{const amount=Number(value);return Number.isFinite(amount)?`$${amount.toFixed(2)}`:"—"};

/** Settings → Calling: shows the workspace number, or lets the owner pick and buy one in three steps. */
export default function PhoneWorkspaceSetup({phoneNumber,workspaceId,onAssigned}:{phoneNumber:string;workspaceId:string;onAssigned?:()=>void}){
  const assigned=phoneNumber.startsWith("+");
  const [copyStatus,setCopyStatus]=useState("");
  const [status,setStatus]=useState<NumberStatus|null>(null);
  const [areaCode,setAreaCode]=useState("");
  const [results,setResults]=useState<Available[]|null>(null);
  const [chosen,setChosen]=useState<Available|null>(null);
  const [busy,setBusy]=useState<""|"search"|"buy">("");
  const [message,setMessage]=useState("");
  const [bought,setBought]=useState("");

  useEffect(()=>{
    if(assigned)return;
    let canceled=false;
    void fetch("/api/phone/numbers",{cache:"no-store"}).then(response=>response.ok?response.json():null).then(data=>{if(!canceled&&data)setStatus(data as NumberStatus)}).catch(()=>undefined);
    return()=>{canceled=true};
  },[assigned]);

  async function copyWorkspace(){
    try{await navigator.clipboard.writeText(workspaceId);setCopyStatus("Workspace ID copied")}
    catch{setCopyStatus("Could not copy. Select the workspace ID below and copy it manually.")}
  }

  async function post(body:Record<string,unknown>){
    const response=await fetch("/api/phone/numbers",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
    const data=await response.json().catch(()=>({})) as {error?:string;numbers?:Available[];message?:string;phoneNumber?:string;quote?:Available};
    if(!response.ok)throw Object.assign(new Error(data.error||"Something went wrong."),{quote:data.quote});
    return data;
  }

  async function search(event?:{preventDefault():void}){
    event?.preventDefault();
    const code=areaCode.replace(/\D/g,"");
    if(!/^[2-9]\d{2}$/.test(code)){setMessage("Type a 3-digit area code, like 818.");return}
    setBusy("search");setMessage("");setChosen(null);
    try{const data=await post({action:"search",areaCode:code});setResults(data.numbers||[]);if(!data.numbers?.length)setMessage(`No ${code} numbers right now. Try a nearby area code.`)}
    catch(error){setMessage(error instanceof Error?error.message:"Search failed.")}
    finally{setBusy("")}
  }

  async function buy(){
    if(!chosen)return;
    setBusy("buy");setMessage("");
    try{
      const data=await post({action:"buy",phoneNumber:chosen.phoneNumber,monthlyCost:chosen.monthlyCost,upfrontCost:chosen.upfrontCost,confirmed:true});
      setBought(data.phoneNumber||chosen.phoneNumber);setMessage(data.message||"Your number is ready.");setResults(null);setChosen(null);onAssigned?.();
    }catch(error){
      const quote=(error as {quote?:Available}).quote;
      if(quote)setChosen(current=>current?{...current,monthlyCost:quote.monthlyCost,upfrontCost:quote.upfrontCost}:current);
      setMessage(error instanceof Error?error.message:"The number couldn't be bought.");
    }finally{setBusy("")}
  }

  const shown=bought||(assigned?phoneNumber:"");
  return <section className="phone-workspace-setup">
    <header><div><span>Workspace number</span><h2>{shown?formatted(shown):"Get a business number"}</h2></div><strong className={shown?"ready":"waiting"}>{shown?"YOURS":"SETUP NEEDED"}</strong></header>
    {!shown&&status&&!status.canBuy&&<p>{status.reason||"Ask the Pacifica owner to set up a number for this workspace."}</p>}
    {!shown&&status?.canBuy&&<div className="get-number">
      <p>Pick a local number for calling and texting your clients from Pacifica.</p>
      <form className="get-number-search" onSubmit={event=>void search(event)}>
        <label><span>Area code</span><input inputMode="numeric" maxLength={3} placeholder="818" value={areaCode} onChange={event=>setAreaCode(event.target.value.replace(/\D/g,"").slice(0,3))}/></label>
        <button type="submit" disabled={busy!==""}>{busy==="search"?"Searching…":"Find numbers"}</button>
      </form>
      {results&&results.length>0&&!chosen&&<ul className="get-number-results">{results.map(item=><li key={item.phoneNumber}><button type="button" onClick={()=>{setChosen(item);setMessage("")}}><b>{formatted(item.phoneNumber)}</b><span>{[item.locality,item.region].filter(Boolean).join(", ")}</span><em>{dollars(item.monthlyCost)}/mo</em></button></li>)}</ul>}
      {chosen&&<div className="get-number-confirm" role="dialog" aria-label="Confirm number">
        <b>{formatted(chosen.phoneNumber)}</b>
        <p>{dollars(chosen.monthlyCost)} a month{Number(chosen.upfrontCost)>0?`, plus ${dollars(chosen.upfrontCost)} once`:""}. Calls and texts are billed by use. The monthly charge continues until the number is released.</p>
        <div><button type="button" className="primary" disabled={busy!==""} onClick={()=>void buy()}>{busy==="buy"?"Buying…":`Buy for ${dollars(chosen.monthlyCost)}/mo`}</button><button type="button" disabled={busy!==""} onClick={()=>setChosen(null)}>Back</button></div>
      </div>}
    </div>}
    {message&&<p role="status">{message}</p>}
    <details className="integration-details"><summary>Workspace details</summary><div className="workspace-copy-row"><code>{workspaceId}</code><button type="button" onClick={()=>void copyWorkspace()}>Copy workspace ID</button></div><p role="status">{copyStatus}</p></details>
  </section>;
}
