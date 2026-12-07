"use client";

import {useEffect,useRef,useState} from "react";

type Status={configured:boolean;provider?:string;from?:string;message?:string;error?:string};

export default function EmailWorkspaceSetup(){
  const [status,setStatus]=useState<Status>({configured:false});
  const [loading,setLoading]=useState(true);
  const requestRef=useRef(false);
  async function load(){
    if(requestRef.current)return;
    requestRef.current=true;setLoading(true);
    try{
      const response=await fetch("/api/email/messages",{cache:"no-store"});
      const data=await response.json() as Status;
      setStatus(response.ok?data:{configured:false,error:data.error||"Email status unavailable. Try again."});
    }catch{setStatus({configured:false,error:"Could not reach email service. Check your connection and try again."})}
    finally{requestRef.current=false;setLoading(false)}
  }
  useEffect(()=>{const timer=window.setTimeout(()=>void load(),0);return()=>window.clearTimeout(timer)},[]);
  return <article className="email-workspace-setup" aria-busy={loading}>
    <header><div><span>Email</span><h2>{loading?"Checking connection":status.configured?"Email connected":"Connect your email"}</h2></div><strong className={status.configured?"ready":"attention"}>{loading?"CHECKING":status.error?"UNAVAILABLE":status.configured?"CONNECTED":"SETUP NEEDED"}</strong></header>
    <p role="status">{loading?"Checking your workspace’s email…":status.error||(status.configured?`Sending from ${status.from||"your Gmail"} through Gmail.`:status.message||"Connect Google in Connected accounts above to send email.")}</p>
    <details className="integration-details"><summary>Connection details</summary><div className="integration-detail-grid">
      <section><b>Outbound · Gmail</b><span>Pacifica sends from the workspace owner’s Google account in Connected accounts. Turn on “Allow explicit mailbox actions” when connecting.</span></section>
      <section><b>Replies</b><span>Replies arrive in that Gmail inbox and appear under Messages → Connected mail.</span></section>
    </div></details>
    <footer><span>Sent emails are saved on the contact’s history.</span><button type="button" disabled={loading} onClick={()=>void load()}>{loading?"Checking…":"Check connection"}</button></footer>
  </article>;
}
