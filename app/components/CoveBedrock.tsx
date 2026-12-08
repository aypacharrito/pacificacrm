"use client";
import {useState} from "react";
import type {BedrockToolDef} from "../lib/bedrock-tools";

export type BedrockDesktop={status:()=>Promise<{installed:boolean;connected:boolean;running:boolean}>;connect:(token:string)=>Promise<{ok:boolean;tools:number}>;
  disconnect:()=>Promise<unknown>;tools:()=>Promise<BedrockToolDef[]>;call:(name:string,args:Record<string,unknown>)=>Promise<{isError?:boolean;structuredContent?:unknown}>};

export function bedrockDesktop():BedrockDesktop|undefined{
  if(typeof window==="undefined")return undefined;
  return (window as unknown as {pacificaDesktop?:{bedrock?:BedrockDesktop}}).pacificaDesktop?.bedrock;
}

/** David approves or declines one change Cove wants Bedrock to make. */
export function BedrockApproval({label,onAnswer}:{label:string;onAnswer:(allow:boolean)=>void}){
  return <section className="ai-bedrock-card" role="group" aria-label="Approve a Bedrock change">
    <header><span>BEDROCK WANTS TO CHANGE SOMETHING</span></header>
    <p>{label}</p>
    <div className="ai-bedrock-actions"><button type="button" onClick={()=>onAnswer(true)}>Allow</button><button type="button" className="secondary" onClick={()=>onAnswer(false)}>Don’t change it</button></div>
  </section>;
}

/** Paste the token from Bedrock → Skills → Grant access (client: Claude or ChatGPT). It goes straight to Windows' encrypted storage. */
export function BedrockConnect({bridge,onConnected}:{bridge:BedrockDesktop;onConnected:()=>void}){
  const [token,setToken]=useState("");const [busy,setBusy]=useState(false);const [error,setError]=useState("");
  return <section className="ai-bedrock-card" aria-label="Connect Bedrock">
    <header><span>CONNECT BEDROCK</span></header>
    <p>In Bedrock, open Skills → Grant access, choose the entries and skills Pacifica may use, tick what it may change, then paste the token here. It’s saved encrypted on this PC and never sent to Pacifica’s servers.</p>
    <input type="password" aria-label="Bedrock access token" autoComplete="off" spellCheck={false} value={token} disabled={busy} onChange={event=>setToken(event.target.value)} placeholder="flt_…"/>
    {error&&<small role="alert">{error}</small>}
    <div className="ai-bedrock-actions"><button type="button" disabled={busy||!token.trim()} onClick={async()=>{setBusy(true);setError("");try{await bridge.connect(token.trim());setToken("");onConnected()}catch(err){setError(err instanceof Error?err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/,""):"Bedrock didn’t accept that token.")}finally{setBusy(false)}}}>{busy?"Connecting…":"Connect"}</button></div>
  </section>;
}

export function BedrockFiles({files}:{files:Array<{name:string;dataUrl:string}>}){
  if(!files.length)return null;
  return <section className="ai-bedrock-card" aria-label="Files from Bedrock">
    <header><span>READY FOR YOU TO REVIEW</span></header>
    {files.map(file=><p key={file.name}><a href={file.dataUrl} download={file.name}>Download {file.name}</a></p>)}
    <small>Nothing was signed, submitted or sent. Check it, sign it yourself, then send it.</small>
  </section>;
}
