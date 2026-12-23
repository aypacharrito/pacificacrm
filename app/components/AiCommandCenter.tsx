/* eslint-disable @next/next/no-img-element */
"use client";
import {languageLocale} from '../lib/languages';
import Icon from "./Icon";
import {serviceNotice, useDeveloperTools} from './DeveloperTools';
import type {AutoWorksheet,WorksheetFields} from '../lib/auto-worksheet';
import {clientNavigation,vehicleSourceRequest,requestedVehicle} from '../lib/client-navigation';
import {isQuotePractice,practiceAnswer,routeNote} from '../lib/quote-practice';
import {CARRIER_QUOTE_RESULT,carrierQuoteResultText,remainingRuns,type CarrierQuoteResult} from '../lib/cove-carrier-quote';
import {useLanguage} from "./LanguageProvider";
import {quoteLinkIntent} from "../lib/quote-link-intent";
import {folderScanIntent} from "../lib/folder-ai";
import ProfileAvatar from "./ProfileAvatar";
import AiControlPanel from "./AiControlPanel";
import {defaultAssistantName, type AssistantActivity} from './connected/AssistantLauncher';
import type {ConnectedSource} from '../lib/connected/assistant';
import type {ControlCommand} from "../lib/ai-control";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import AiCamera from "./AiCamera";
import VoiceDictation from "./VoiceDictation";
import {setCoveLevel} from "./connected/CoveMark";
import {carrierPortals as builtInCarriers,quoterIntent,type CarrierPortal} from "../lib/carrier-portals";
import {credentialIntent,type ContactPatch,type CoveChange,type CovePlan} from "../lib/cove-settings";
import CarrierSignInCard from "./CarrierSignInCard";
import {BedrockApproval,BedrockConnect,BedrockFiles,bedrockDesktop} from "./CoveBedrock";
import {wantsBedrock} from "../lib/bedrock-tools";
import {runBedrockLoop,type StepReply} from "../lib/bedrock-loop";
import CoveSettingsChanges from "./CoveSettingsChanges";
import {openTabIntent,sidebarTabs} from "../lib/workspace-layout";
import ConnectedPages,{type PageContext} from "./ConnectedPages";
import type {WorkspaceProfile} from "../lib/workspace-profile";
import {hasContactPermission} from "../lib/contact-permission";
import {messageChannel,cleanSmsDraft,audienceMessageTargets} from "../lib/ai-message-plan";
import {smsRecipients,emailRecipients} from "../lib/ai-sms-recipients";
import {resolveDraftReview,type DraftAudience} from "../lib/ai-draft-review";
import { leadPriority, rankLeads } from "../lib/lead-priority";
import {contactIntakeFields,contactIntakeCanSave,type ContactIntakeDetails} from '../lib/contact-intake';
import CoveNet,{netMailHref,type NetHandlers} from "./CoveNet";
import {CoveFollowupList,CoveSidebar,countsFor,useCoveFollowups,type CoveView} from "./CoveFollowups";
import {describeDue,taskIntent,type CoveTask} from "../lib/cove-tasks";
import CoveMeeting from "./CoveMeeting";
import CoveCode from "./CoveCode";
import CoveEmailDraft,{sendWords,type CoveEmailDraftValue} from "./CoveEmailDraft";
import CoveFiles from "./CoveFiles";
import CoveResearch,{linksBridge,useResearch,VideoActions} from "./CoveResearch";
import {describeNote,learnRequest,RESEARCH_LIMITS} from "../lib/cove-links";
import {describeOutcome} from "../lib/cove-link-flow";
import CoveStars,{StarProposal,UsedStars,useStars} from "./CoveStars";
import {dueSlot,matchSkills,toolEnabled,type Star} from "../lib/stars";
import {browserExtension,runBrowserLoop,wantsBrowser,type Approval,type BrowserExtension} from "../lib/browser-extension";
import {appWords,desktopApps,lightItems,wantsApp,type DesktopApps} from "../lib/app-control";
import {BrowserApproval,BrowserExtensionCard} from "./CoveBrowser";
import {netQuestion,type CoveFileSearch,type CoveSchedule} from "../lib/cove-actions";
import type {NetItem} from "../lib/cove-net/types";
import type {PublicNet} from "../lib/cove-net/public";

type Lead = {
  id:number;name:string;phone?:string;email?:string;city:string;stage:string;outcome:string;notes:string;followUp:string;lastContact:string;
  line:"life"|"home-auto";doNotCall:boolean;source:string;product:string;leadCost:number;importedAt:string;sourceDisposition:string;
  smsConsent?:boolean;smsOptOut?:boolean;emailConsent?:boolean;emailOptOut?:boolean;deletedAt?:string;automationEnabled?:boolean;
  received?:string;attempts?:number;lastAttemptAt?:string;priorityOverride?:"auto"|"high"|"low";
};
type RecentCall={name:string;startedAt:string;duration:number;outcome:string;status:string;source:string};

type AiAction={leadId:number;leadName:string;title:string;reason:string;patch:ContactPatch};
const patchLabels:Record<keyof ContactPatch,string>={name:"Name",phone:"Phone",email:"Email",city:"City",state:"State",product:"Product",stage:"Stage",outcome:"Outcome",followUp:"Follow-up",notesToAppend:"Add note",renewalDate:"Renewal date"};
const patchLines=(patch:ContactPatch)=>(Object.keys(patchLabels) as Array<keyof ContactPatch>).filter(key=>patch[key]).map(key=>`${patchLabels[key]}: ${patch[key]}`);
export type AiCreateLead=ContactIntakeDetails&{name:string;phone:string;email:string;city:string;state:string;product:string;line:"life"|"home-auto";source:string;notes:string;otherFields:Array<{label:string;value:string}>};
type AiResult={files?:string[];newStar?:Star|null;stars?:Array<{id:string;name:string;kind:string}>;code?:string;followUps?:Array<{title:string;due:string;kind:"task"|"email"|"meeting"|"call"|"text";leadId:number|null}>;net?:boolean;schedule?:CoveSchedule|null;fileSearch?:CoveFileSearch|null;coveChanges?:CoveChange[];covePlan?:CovePlan[];coveErrors?:string[];carrierLogin?:string|null;carrierQuote?:{carrier:string;fields:WorksheetFields}|null;openTab?:string|null;controlCommands?:ControlCommand[];controlRevision?:number;controlChanges?:string[];controlError?:string;summary:string;priorities:Array<{leadId:number;leadName:string;score:number;reason:string;nextStep:string}>;actions:AiAction[];draft:string;subject?:string;channel?:"sms"|"email";recipientIds?:number[];createLead?:AiCreateLead|null;mode?:"ai"|"smart-fallback";notice?:string;sources?:ConnectedSource[];emailDraft?:CoveEmailDraftValue|null};
type AiImage={id:string;name:string;dataUrl:string};
const isPdf=(file:AiImage)=>file.dataUrl.startsWith("data:application/pdf;");
async function attachmentForAi(file:File){
 if(file.type==="application/pdf"||/\.pdf$/i.test(file.name)){
  if(file.size>2_800_000)throw new Error("Use a PDF under 2.8 MB, or split it into smaller files.");
  if(new TextDecoder().decode(await file.slice(0,5).arrayBuffer())!=="%PDF-")throw new Error("That file is not a valid PDF.");
  return new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).replace(/^data:[^;]*;/,"data:application/pdf;"));reader.onerror=()=>reject(new Error("Could not read that PDF."));reader.readAsDataURL(file)});
 }
 return imageForAi(file);
}


/** An answer as plain text for a follow-up card: the summary, top contacts and any draft. */
function answerText(result:Pick<AiResult,"summary"|"priorities"|"draft"|"subject">){
  return [result.summary,(result.priorities||[]).slice(0,5).map((item,index)=>`${index+1}. ${item.leadName} · ${item.nextStep}`).join("\n"),result.draft?`Draft${result.subject?` (${result.subject})`:""}:\n${result.draft}`:""].filter(Boolean).join("\n\n");
}

function browserAnalysis(leads:Lead[],notice:string):AiResult{
  const priorities=rankLeads(leads).slice(0,5).map(lead=>{const priority=leadPriority(lead);return {leadId:lead.id,leadName:lead.name,score:Math.max(0,priority.score),reason:priority.reason,nextStep:priority.detail}});
  return {summary:`I reviewed ${leads.length} active contact${leads.length===1?"":"s"}. Start with the first contacts below, then work scheduled follow-ups before untouched leads.`,priorities,actions:[],draft:"",createLead:null,mode:"smart-fallback",notice};
}

async function imageForAi(file:File){
  if(!/^image\/(jpeg|png|webp)$/i.test(file.type)&&!/\.(jpe?g|png|webp)$/i.test(file.name))throw new Error("Use a JPG, PNG, or WebP image.");
  if(file.size>12*1024*1024)throw new Error("That image is too large. Use a photo under 12 MB.");
  const bitmap=await createImageBitmap(file);
  try{
    const largest=Math.max(bitmap.width,bitmap.height);const scale=Math.min(1,1800/largest);const width=Math.max(1,Math.round(bitmap.width*scale));const height=Math.max(1,Math.round(bitmap.height*scale));
    const canvas=document.createElement("canvas");canvas.width=width;canvas.height=height;const context=canvas.getContext("2d");if(!context)throw new Error("Could not prepare that image.");
    context.imageSmoothingEnabled=true;context.imageSmoothingQuality="high";context.drawImage(bitmap,0,0,width,height);
    let quality=.9;let dataUrl=canvas.toDataURL("image/jpeg",quality);while(dataUrl.length>2_350_000&&quality>.55){quality-=.08;dataUrl=canvas.toDataURL("image/jpeg",quality)}
    if(dataUrl.length>2_500_000)throw new Error("Crop closer to the useful information and try again.");
    return dataUrl;
  }finally{bitmap.close()}
}

export type CoveRemoteAsk={id:string;text:string};
export type CoveRemoteReply={id:string;text:string;review?:boolean;error?:boolean};
// Plain text for the desktop Cove bubble: the summary plus the top contacts. Drafts,
// suggested updates and new contacts stay in Pacifica for review.
/** Pacifica for Windows with carrier tabs that can fill a quote. */
function carrierTabsReady(){
  return typeof window!=='undefined'&&typeof (window as Window&{pacificaDesktop?:{carrierTabs?:{quote?:unknown}}}).pacificaDesktop?.carrierTabs?.quote==='function';
}
export function coveReplyText(result:{summary:string;code?:string;priorities?:Array<{leadName:string;nextStep:string}>;draft?:string;actions?:unknown[];createLead?:unknown;covePlan?:unknown[];carrierLogin?:string|null;carrierQuote?:unknown;schedule?:unknown;fileSearch?:unknown;sources?:Array<{label:string;detail:string}>;net?:boolean}){
  const lines=[result.summary.trim()];
  if(result.code)lines.push("Open Pacifica to view and copy the complete code.");
  const top=(result.priorities||[]).slice(0,3).map((item,index)=>`${index+1}. ${item.leadName}${item.nextStep?` · ${item.nextStep}`:""}`);
  if(top.length)lines.push(top.join("\n"));
  if(result.draft)lines.push("A draft is ready. Review the message and recipients in Pacifica before anything is sent.");
  else if(result.actions?.length||result.createLead||result.covePlan?.length)lines.push("Suggested changes are waiting in Pacifica for your OK.");
  if(result.carrierLogin)lines.push("The secure sign-in form is open in Pacifica. Type the password there, not here.");
  if(result.carrierQuote)lines.push("The quote is running in Pacifica's Quoter. The premium shows here when the carrier returns it.");
  if(result.schedule)lines.push("The meeting is ready in Pacifica. Press Save to add it to your calendar.");
  if(result.fileSearch)lines.push("I’m searching this PC. The files show in Pacifica, with Open and Show in folder.");
  if(result.net&&result.sources?.length)lines.push(result.sources.slice(0,6).map((item,index)=>`${index+1}. ${item.label}${item.detail?` · ${item.detail}`:""}`).join("\n"));
  return lines.filter(Boolean).join("\n\n");
}

export default function AiCommandCenter({carriers=builtInCarriers,carrierScope="",onSettings,remote=null,onRemoteReply,clerkEnabled=false,leads,recentCalls,onApply,onCreateLead,onOpen,onCall,workspaceId,profile,onActivity,onQuoteRequests,onQuoter,onNavigate,onOpenTab,callBusy=false,onAutopilot,onScanFolder,children,visible=false,onSource,soundOwner="",assistantName}:{remote?:CoveRemoteAsk|null;onRemoteReply?:(reply:CoveRemoteReply)=>void;assistantName?:string;soundOwner?:string;onSource?:(href:string)=>void;clerkEnabled?:boolean;callBusy?:boolean;onAutopilot?:()=>void;onScanFolder?:(goal?:string)=>void;children?:ReactNode;onQuoteRequests?:()=>void;onQuoter?:(id:string,quote?:{worksheet:AutoWorksheet},sourceId?:number,sourceVehicle?:string)=>void;onOpenTab?:(target:string,request?:string)=>boolean;onNavigate?:(view:"clients"|"messages"|"office"|"settings"|"today")=>void;visible?:boolean;onActivity:(state:AssistantActivity)=>void;workspaceId:string;activeLine:"life"|"home-auto";profile:WorkspaceProfile;leads:Lead[];recentCalls:RecentCall[];onApply:(action:AiAction)=>void;onCreateLead:(lead:AiCreateLead)=>void;onOpen:(leadId:number)=>void;onCall:(leadId:number)=>void;carriers?:CarrierPortal[];carrierScope?:string;onSettings?:(patch:Partial<WorkspaceProfile>)=>void}){
  const developerTools = useDeveloperTools();
  const {t,writingLanguage}=useLanguage();
  const assistantTitle=assistantName||defaultAssistantName;
  const replyName=assistantTitle;
  const [pagesOpen,setPagesOpen]=useState(false),[pageContexts,setPageContexts]=useState<PageContext[]>([]);
  const closePages=useCallback(()=>{setPagesOpen(false);document.getElementById("ai-pages-toggle")?.focus()},[]);
  const [toolsOpen,setToolsOpen]=useState(false),[showRules,setShowRules]=useState(false),[quoteLink,setQuoteLink]=useState("");
  // Bedrock tools on this PC (Windows app): pending approval, connect card and produced files for the current answer.
  const [bedrockAsk,setBedrockAsk]=useState<{label:string;answer:(allow:boolean)=>void}|null>(null);
  const [bedrockConnect,setBedrockConnect]=useState<string|null>(null);
  const [bedrockFiles,setBedrockFiles]=useState<Array<{name:string;dataUrl:string}>>([]);
  // Pacifica for Chrome: the installed version (null when missing) and an action waiting for David's OK.
  const [extensionVersion,setExtensionVersion]=useState<string|null>(null);
  const [appStop,setAppStop]=useState<(()=>void)|null>(null);
  const [browserAsk,setBrowserAsk]=useState<{approval:Approval;answer:(allow:boolean|"always")=>void}|null>(null);
  const [browserMissing,setBrowserMissing]=useState(false);
  useEffect(()=>{const check=()=>setExtensionVersion(browserExtension()?.version??null);check();const timer=window.setTimeout(check,1500);return()=>window.clearTimeout(timer)},[visible]);
  const toolsRef=useRef<HTMLDivElement>(null);
  const [dictating,setDictating]=useState(false);
  const [voice,setVoice]=useState<"idle"|"listening"|"error">("idle");
  const [speaking,setSpeaking]=useState(false);
  const [muted,setMuted]=useState(false);
  const [spokenError,setSpokenError]=useState("");
  // Like Dot there is no chat history: every request becomes a follow-up (see CoveFollowups).
  const [coveView,setCoveView]=useState<CoveView>("followups");
  const [notice,setNotice]=useState("");const lastNotice=useRef("");
  const [pending,setPending]=useState("");
  const voiceKey="pacifica:assistant:sound:"+workspaceId+":"+soundOwner;
  const utterance=useRef<SpeechSynthesisUtterance|null>(null);
  const stopPlayback=useCallback(()=>{
    if(utterance.current&&typeof speechSynthesis!=="undefined"){utterance.current=null;speechSynthesis.cancel()}
    setSpeaking(false);
  },[]);
  useEffect(()=>{try{setMuted(localStorage.getItem(voiceKey)==="mute")}catch{}},[voiceKey]);
  useEffect(()=>{
    if(!visible||callBusy){stopPlayback();setVoice("idle")}
    const finish=()=>{if(document.hidden)stopPlayback()};
    window.addEventListener("pagehide",stopPlayback);document.addEventListener("visibilitychange",finish);
    return()=>{window.removeEventListener("pagehide",stopPlayback);document.removeEventListener("visibilitychange",finish);stopPlayback()};
  },[visible,callBusy,stopPlayback]);
  function play(text:string){
    if(muted)return;
    if(typeof speechSynthesis==="undefined"||typeof SpeechSynthesisUtterance==="undefined"){setSpokenError("Spoken playback is unavailable in this browser.");return}
    setSpokenError("");stopPlayback();
    const audio=new SpeechSynthesisUtterance(text.slice(0,3000));audio.lang=writingLanguage;
    utterance.current=audio;setSpeaking(true);
    audio.onend=()=>{if(utterance.current===audio){utterance.current=null;setSpeaking(false)}};
    audio.onerror=()=>{if(utterance.current===audio){utterance.current=null;setSpeaking(false);setSpokenError("Spoken playback stopped. Your reply is still available.")}};
    try{speechSynthesis.speak(audio)}catch{stopPlayback();setSpokenError("Spoken playback is unavailable in this browser.")}
  }
  function toggleSound(){
    const next=!muted;setMuted(next);if(next)stopPlayback();
    try{localStorage.setItem(voiceKey,next?"mute":"on")}catch{}
  }
  const [prompt,setPrompt]=useState("");const [submittedPrompt,setSubmittedPrompt]=useState("");const [submittedImages,setSubmittedImages]=useState<AiImage[]>([]);const [includeNotes,setIncludeNotes]=useState(true);const [loading,setLoading]=useState(false);const [result,setResult]=useState<AiResult|null>(null);const [error,setError]=useState("");const [applied,setApplied]=useState<number[]>([]);const [service,setService]=useState("Checking AI connection…");
  const [images,setImages]=useState<AiImage[]>([]);const [dragging,setDragging]=useState(false);const [created,setCreated]=useState(false);const imageInputRef=useRef<HTMLInputElement>(null);const [cameraOpen,setCameraOpen]=useState(false);
  const [emailSend,setEmailSend]=useState(0);const [emailDone,setEmailDone]=useState("");const [sending,setSending]=useState(false);const [sendReport,setSendReport]=useState("");const submittedSms=useRef(new Set<string>());
  const [draftChannel,setDraftChannel]=useState<"sms"|"email">("sms");
  const [signInFor,setSignInFor]=useState<string|null>(null);
  const followups=useCoveFollowups({visible,workspaceId,calendar:true});
  const saveFollowup=useRef(followups.save);saveFollowup.current=followups.save;
  // Stars: Skills, Tools, Automations and Rules (see CoveStars). Owners and managers can change them.
  const stars=useStars({workspaceId,canEdit:Boolean(onSettings)});
  // Learn from links: videos and pages David sends become research Cove uses later (see CoveResearch).
  const linksOn=toolEnabled(stars.stars,"links");
  const research=useResearch({visible,enabled:stars.loaded&&linksOn,language:writingLanguage,onLearned:task=>void saveFollowup.current(task)});
  const [learning,setLearning]=useState(false);
  const [meeting,setMeeting]=useState<{key:string;proposal:CoveSchedule}|null>(null);
  const [fileSearch,setFileSearch]=useState<CoveFileSearch|null>(null);
  const composerRef=useRef<HTMLTextAreaElement>(null);
  useEffect(()=>{const field=composerRef.current;if(field){field.style.height="auto";field.style.height=`${Math.min(220,Math.max(48,field.scrollHeight))}px`}},[prompt,visible]);
  useEffect(()=>{
    if (!visible || typeof matchMedia === "undefined" || !matchMedia("(pointer:fine)").matches) return;
    composerRef.current?.focus({preventScroll:true});
  },[visible]);
  const [selectedRecipients,setSelectedRecipients]=useState<number[]>([]);
  const [audienceMode,setAudienceMode]=useState<DraftAudience>("custom");
  const [requestLeadIds,setRequestLeadIds]=useState<number[]>([]);
  const [recipientSearch,setRecipientSearch]=useState("");
  const [emailReady,setEmailReady]=useState<{configured:boolean;message:string}>({configured:false,message:"Checking email…"});
  const [history,setHistory]=useState<Array<{role:"user"|"assistant";content:string}>>([]);
  const currentLeads=useRef(leads);
  const stopSending=useRef(false);
  const sendLock=useRef(false);
  const [requestId,setRequestId]=useState("");
  useEffect(()=>{currentLeads.current=leads},[leads]);
  const hasDraft = Boolean(result?.draft);
  const needsEmail = hasDraft && draftChannel === "email";
  const allRecipients=useMemo(()=>!hasDraft?[]:draftChannel==="sms"?smsRecipients(leads,lead=>hasContactPermission(lead,profile,"sms")):emailRecipients(leads,lead=>hasContactPermission(lead,profile,"email")),[leads,profile,draftChannel,hasDraft]);
  const recipients=useMemo(()=>{const ids=new Set(requestLeadIds);return allRecipients.filter(lead=>ids.has(lead.id))},[allRecipients,requestLeadIds]);
  const selectedSet=new Set(selectedRecipients);const targets=recipients.filter(lead=>selectedSet.has(lead.id));
  const eligible=useMemo(()=>leads.filter(lead=>!lead.deletedAt&&!lead.doNotCall&&lead.stage!=="Closed"),[leads]);
  useEffect(()=>{
    if (!needsEmail) return;
    const controller = new AbortController();
    setEmailReady({configured:false,message:"Checking email…"});
    fetch("/api/email/messages",{credentials:"same-origin",cache:"no-store",signal:controller.signal})
      .then(response=>response.json())
      .then(data=>{if(!controller.signal.aborted)setEmailReady({configured:Boolean(data.configured),message:data.message||data.error||"Email is not connected"})})
      .catch(()=>{if(!controller.signal.aborted)setEmailReady({configured:false,message:"Could not check email. Open Messages → Email to reconnect."})});
    return ()=>controller.abort();
  },[needsEmail]);

  useEffect(()=>{if(!developerTools)return;void fetch("/api/ai/crm",{cache:"no-store",credentials:"same-origin"}).then(async response=>{const data=await response.json().catch(()=>({})) as {providerConfigured?:boolean;error?:string};if(!response.ok)throw new Error(data.error||"AI service check failed");setService(data.providerConfigured?"AI enabled":"Local suggestions")}).catch(error=>setService(error instanceof Error?error.message:"AI connection unavailable"))},[developerTools]);

  /* Open the "+" menu on whichever side of the button has room (the Cove page has the composer at the bottom, the
     side panel at the top), so it is never cut off by the window or a scrolling parent. */
  const placeToolsMenu=useCallback((menu:HTMLDivElement|null)=>{if(menu)menu.dataset.placement=toolsMenuPlacement(menu)},[]);
  useEffect(()=>{if(!toolsOpen)return;const close=(e:PointerEvent)=>{if(e.target instanceof Node&&!toolsRef.current?.contains(e.target))setToolsOpen(false)};const key=(e:KeyboardEvent)=>{if(e.key==='Escape')setToolsOpen(false)};document.addEventListener('pointerdown',close);document.addEventListener('keydown',key);return()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',key)}},[toolsOpen]);
  // The Windows Cove bubble's mic and "+" buttons open this panel and start voice input or the file picker here
  // (desktop/cove.mjs dispatches this with a user gesture so the picker and microphone are allowed).
  useEffect(()=>{
    const onTool=(event:Event)=>{
      const tool=(event as CustomEvent<string>).detail;
      if(tool==="attach"&&images.length<4&&!loading)imageInputRef.current?.click();
      if(tool==="dictate")(composerRef.current?.closest(".ai-composer-row")?.querySelector(".voice-record") as HTMLButtonElement|null)?.click();
    };
    window.addEventListener("pacifica:cove-tool",onTool);
    return()=>window.removeEventListener("pacifica:cove-tool",onTool);
  },[images.length,loading]);
  useEffect(()=>{if(!visible)queueMicrotask(()=>{setQuoteLink('');setToolsOpen(false);setCameraOpen(false)})},[visible]);
  async function addFiles(files:FileList|File[]){
    const incoming=Array.from(files);if(!incoming.length)return;
    if(incoming.length+images.length>4){setError("Attach up to four files at a time.");return}
    try{const prepared=await Promise.all(incoming.map(async file=>({id:crypto.randomUUID(),name:file.name,dataUrl:await attachmentForAi(file)})));
      if([...images,...prepared].reduce((sum,file)=>sum+file.dataUrl.length,0)>3_800_000)throw new Error("These attachments are too large together. Send fewer files at a time.");
      setImages(current=>[...current,...prepared].slice(0,4));setError("");
    }catch(err){setError(err instanceof Error?err.message:"Could not attach that file")}

  }

  function links(sources:ConnectedSource[]|undefined){
    return sources?.length?<ul className="ai-source-list">{sources.map(source=><li key={source.href}>{/^https:\/\//.test(source.href)?<a href={source.href} target="_blank" rel="noopener noreferrer">{source.label}</a>:<a href={source.href} onClick={event=>{
      const lead=Number(new URL(source.href,window.location.origin).searchParams.get("lead"));
      if(lead&&event.button===0){event.preventDefault();onOpen(lead);return}
      if(onSource&&event.button===0&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey){event.preventDefault();onSource(source.href)}
    }}>{source.label}</a>}<small>{source.detail}</small></li>)}</ul>:null;
  }
  // "What needs me?" is answered from Cove's net: no AI call, and the answer links straight to each email or contact.
  async function answerFromNet(question:string){
    setLoading(true);setError("");setPrompt("");
    try{
      const response=await fetch("/api/ai/net",{cache:"no-store",credentials:"same-origin"});
      const net=await response.json().catch(()=>({})) as PublicNet;
      if(!response.ok)throw Error(net.error||"Cove’s net is unavailable right now.");
      const items=net.items||[];
      const summary=!net.enabled?"Turn on Cove’s net below and I’ll watch your email, texts and calls and tell you what needs you.":
        items.length?`${items.length} thing${items.length===1?"":"s"} need${items.length===1?"s":""} you${net.counts.urgent?`, ${net.counts.urgent} urgent`:""}.`+(net.brief?`\n\n${net.brief.text.split("\n").filter(line=>line.startsWith("Calendar")).join("")}`:""):"Nothing needs you right now. I’m watching your email, texts and calls.";
      const sources=items.slice(0,8).map(item=>({label:item.title,detail:[item.summary,item.from].filter(Boolean).join(" · ").slice(0,220),href:netMailHref(item)||(item.leadId!==undefined?`/dashboard?lead=${item.leadId}`:`/dashboard?net=${encodeURIComponent(item.id)}`)}));
      setSubmittedPrompt(question);setSubmittedImages([]);setRequestId(crypto.randomUUID());setResult({net:true,summary,sources,priorities:[],actions:[],draft:""});
    }catch(reason){setError(reason instanceof Error?reason.message:"Cove’s net is unavailable right now.")}
    finally{setLoading(false)}
  }
  function reviewReply(item:NetItem){
    const lead=item.leadId===undefined?undefined:leads.find(row=>row.id===item.leadId);
    const channel=item.source==="email"?"email" as const:"sms" as const;
    if(!item.replyDraft){void run(`Draft a short ${channel==="email"?"email":"text"} reply to ${lead?.name||item.from} about this: ${item.summary||item.title}`);return}
    stopPlayback();setError("");setSendReport("");setRequestId(crypto.randomUUID());setSubmittedPrompt(item.title);setSubmittedImages([]);
    setResult({summary:lead?`Here’s a reply to ${lead.name}. Edit it and check the recipient, then send.`:`${item.from} isn’t one of your contacts, so Pacifica can’t send this. Copy it into your reply in Email, or add them as a contact first.`,priorities:[],actions:[],draft:item.replyDraft,subject:item.replySubject,channel});
    setDraftChannel(channel);setAudienceMode("custom");setRequestLeadIds(lead?[lead.id]:[]);setSelectedRecipients(lead?[lead.id]:[]);
  }
  function scheduleFrom(item:NetItem){
    const start=item.meeting?.startAt||(()=>{const next=new Date();next.setDate(next.getDate()+1);next.setHours(10,0,0,0);return next.toISOString()})();
    setMeeting({key:crypto.randomUUID(),proposal:{title:item.meeting?.title||item.title.replace(/^(Reply to|Call back|Follow up on)\s+/i,"Meeting with "),leadId:item.leadId??null,startAt:start,durationMinutes:item.meeting?.durationMinutes||30,meet:Boolean(item.meeting?.video)}});
  }
  const netHandlers:NetHandlers={
    onOpenSource:href=>onSource?.(href),onOpenLead:id=>onOpen(id),onCall:id=>onCall(id),onReply:reviewReply,onSchedule:scheduleFrom,
    onAddContact:item=>{setRequestId(crypto.randomUUID());setSubmittedPrompt(item.title);setSubmittedImages([]);setCreated(false);
      setResult({summary:"Check the details, then add the contact.",priorities:[],actions:[],draft:"",createLead:{name:item.contact?.name&&!/^\+?\d[\d\s()-]+$/.test(item.contact.name)?item.contact.name:"",phone:item.contact?.phone||"",email:item.contact?.email||"",city:"",state:"",product:"",line:"home-auto",source:item.source==="email"?"Email":item.source==="call"?"Phone call":"Text",notes:item.summary,otherFields:[]}})},
  };
  async function run(nextPrompt=prompt){
    const typed=nextPrompt.trim();const question=typed||images.length||pageContexts.length?typed||"Read the attached files and page context and summarize their contents. Do not create a contact unless I ask.":"";if(!question||loading||sending||dictating)return;
    setQuoteLink("");setToolsOpen(false);stopPlayback();
    // These commands stay in the selected Pacifica workspace, including requests from the desktop Cove panel.
    const source=!images.length&&!pageContexts.length?vehicleSourceRequest(typed,leads):null;
    if(source){
      const ok=source.kind==='open'&&Boolean(onQuoter);
      const vehicle=requestedVehicle(typed);
      const summary=source.kind==='review'?source.message:ok?(vehicle?'Check the vehicle in the Quoter. Only one exact match can fill an empty vehicle section on a new draft.':'Choose the vehicle in From Clients. The applicant stays separate.'):'Open the Home & Auto Quoter in your workspace first.';
      setPrompt('');setSubmittedImages([]);setSubmittedPrompt('Find a saved vehicle');
      setError('');setResult({summary,priorities:[],actions:[],draft:''});setRequestId(crypto.randomUUID());
      if(source.kind==='open')onQuoter?.('quoter',undefined,source.id,vehicle);
      return;
    }
    const navigation = !images.length && !pageContexts.length ? clientNavigation(typed,leads) : null;
    const practice = isQuotePractice(typed);
    const routes = /^(?:show |list |what (?:is|are) )?(?:my )?(?:auto quote routes|quote routes|alta carriers|carriers (?:on|in) alta)[?.!]?$/i.test(typed);
    if(practice || routes || navigation){
      const summary=practice?practiceAnswer():routes?routeNote:navigation?.kind==='review'?navigation.message:
        navigation?.kind==='open'?'Opened the matching record in Clients.':'Opened Clients.';
      setPrompt('');setSubmittedImages([]);setSubmittedPrompt(practice?'Quote practice':routes?'Quote routes':'Find a client');
      setError('');setResult({summary,priorities:[],actions:[],draft:''});setRequestId(crypto.randomUUID());
      if(!practice && !routes && navigation && navigation.kind!=='review'){
        onNavigate?.('clients');
        if(navigation.kind==='open')onOpen(navigation.id);
      }
      return;
    }
    // A password typed into Cove never leaves this computer: open the secure sign-in form instead of sending it.
    // "Perfect, send" while an email draft is open sends that exact draft (Send on the card does the same).
    if(result?.emailDraft&&emailDone!==requestId&&!images.length&&sendWords.test(typed)){setPrompt("");setEmailSend(count=>count+1);return}
    const credential = credentialIntent(typed, carriers);
    if (credential.secret) {
      const summary = "I didn’t send that anywhere because it has a password in it. Enter the sign-in in the secure form below: it goes straight into this computer’s encrypted storage.";
      setPrompt("");setError("");setSubmittedPrompt("(sign-in details hidden)");setSubmittedImages([]);setResult({summary,priorities:[],actions:[],draft:""});setRequestId(crypto.randomUUID());
      setSignInFor(credential.carrierId||carriers[0]?.id||"");
      return;
    }
    const toLearn=linksOn&&!images.length&&!pageContexts.length?learnRequest(typed):null;
    if(toLearn){await learnFromLinks(question,toLearn);return}
    if(!images.length&&!pageContexts.length&&(/^(?:please |can you )?(?:write|generate|create|build|show me|draft)\s+(?:me\s+)?(?:some\s+|the\s+|a\s+|an\s+)?(?:code|python|javascript|typescript|html|css|sql|powershell|bash)\b/i.test(typed)||result?.code)){
      setLoading(true);setPending(question);setError("");setNotice("");
      try{
        const response=await fetch("/api/ai/code",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({prompt:question,previous:result?.code})});
        const data=await response.json();
        if(!response.ok||typeof data.code!=="string")throw Error(data.error||"Cove could not write this code.");
        setRequestId(crypto.randomUUID());setSubmittedPrompt(question);setSubmittedImages([]);setPrompt("");
        setResult({summary:"Code ready to review. You can ask for a revision or copy it. Nothing was run.",code:data.code,actions:[],priorities:[],draft:""});
      }catch(err){setError(err instanceof Error?err.message:"Cove could not write this code.");setPrompt(question)}
      finally{setLoading(false)}
      return;
    }
    // "Remind me to…", "add a task…", "follow up with Dan Tuesday": straight onto the follow-ups, no AI call.
    const task = !images.length && !pageContexts.length ? taskIntent(typed) : null;
    if (task) {
      const added = followups.add({title:task.title,due:task.due,kind:task.kind});
      const text = `Added to your follow-ups: ${added.title}${task.due?` · ${describeDue(task.due,writingLanguage)}`:" · no date"}.`;
      setPrompt("");setError("");setNotice(text);lastNotice.current=text;setCoveView("followups");
      if(result&&!loading&&!sending)reset(true);
      return;
    }
    setNotice("");lastNotice.current="";
    const carrierTarget = !images.length && !pageContexts.length ? quoterIntent(typed, carriers) : null;
    if (onQuoter && carrierTarget) {setPrompt("");onQuoter(carrierTarget);return;}
    // "Open Reports", "go to Instagram": any sidebar tab, Settings, or a website opens at once, without the AI.
    const tabTarget = onOpenTab && !images.length && !pageContexts.length ? openTabIntent(typed, sidebarTabs(profile.sidebarLayout,undefined,profile.industry)) : null;
    if (onOpenTab && tabTarget && onOpenTab(tabTarget,typed)) {setPrompt("");return;}
    const todayQuestion = typed.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f¿?¡!.]/g, "").trim();
    // "Start calling" in Cove opens the AI dialer on the Dialer page (it replaced the Ava Autopilot button).
    if (onAutopilot && profile.mode==="insurance" && !callBusy && !images.length && !pageContexts.length && /^(please )?(start|begin|run) (ai |auto |the ai |the auto )?(calling|dialing|calls|the dialer)( my leads| for me| now)?$|^call my leads( for me| now)?$|^(empieza|comienza) a llamar$/.test(todayQuestion)) {
      setPrompt("");
      onAutopilot();
      return;
    }
    if (!images.length && !pageContexts.length && netQuestion(typed)) {
      await answerFromNet(question);
      return;
    }
    if (onNavigate && !images.length && !pageContexts.length && /^(show my tasks today)$/.test(todayQuestion)) {
      setPrompt("");
      onNavigate("today");
      return;
    }
    if(onScanFolder&&!images.length&&folderScanIntent(question)){
      const summary='Choose your folder, then select Scan with AI. I’ll extract contacts and check duplicates in the scan panel.';
      setSubmittedPrompt(question);setSubmittedImages([]);setPrompt('');setError('');setResult({summary,priorities:[],actions:[],draft:''});setRequestId(crypto.randomUUID());
      setHistory(items=>[...items,{role:'user' as const,content:question},{role:'assistant' as const,content:summary}].slice(-6));onScanFolder(question);return;
    }
    const bedrock=bedrockDesktop();
    if(bedrock&&toolEnabled(stars.stars,"pc")&&!pageContexts.length&&wantsBedrock(question,images.some(isPdf))){
      const state=await bedrock.status().catch(()=>null);
      if(state?.installed){await askBedrock(question,bedrock,state.connected);return}
    }
    // Another Windows program: Cove works in one app for this request (the "Your apps" tool Star).
    const apps=desktopApps();
    if(apps&&!images.length&&!pageContexts.length&&wantsApp(question)&&toolEnabled(stars.stars,"apps")){
      const state=await apps.status().catch(()=>null);
      if(state?.available){await askApp(question,apps);return}
    }
    // Tabs and websites: Cove works in David's Chrome through Pacifica for Chrome (the "Your browser" tool Star).
    const browserSkill=matchSkills(stars.stars,question).some(star=>star.browser);
    if(!images.length&&!pageContexts.length&&(browserSkill||wantsBrowser(question))&&toolEnabled(stars.stars,"browser")){
      const extension=browserExtension();
      if(extension){await askBrowser(question,extension);return}
      if(browserSkill){setSubmittedPrompt(question);setSubmittedImages([]);setPrompt("");setError("");setRequestId(crypto.randomUUID());setBrowserMissing(true);setResult({summary:"That works in your Chrome tabs. Open Pacifica in Chrome with the Pacifica for Chrome extension and ask again.",priorities:[],actions:[],draft:""});return}
    }
    const previousReview=result?.draft?{channel:draftChannel,audience:audienceMode,recipientIds:selectedRecipients,text:result.draft,subject:result.subject}:undefined;
    const requestImages=[...images];setPending(question);setPrompt(typed);setLoading(true);setError("");setApplied([]);setCreated(false);setSendReport("");submittedSms.current.clear();setRequestId(crypto.randomUUID());const channel=messageChannel(question,result?draftChannel:"sms");
    const quote=images.length?null:quoteLinkIntent(question,leads);
    try{
      if(quote){if('error' in quote)throw Error(quote.error);const response=await fetch('/api/crm/opportunities',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'create-link',leadId:quote.leadId,source:'Doxa quote request'})});const data=await response.json();if(!response.ok)throw Error(data.error||'Quote link could not be created.');if(typeof data.path!=='string'||!data.path.startsWith('/quote-request#'))throw Error('Quote link could not be created.');setQuoteLink(new URL(data.path,window.location.origin).href);setSubmittedPrompt(question);setSubmittedImages([]);setResult({summary:'Your new quote link is ready. Copy it to share. It expires in 7 days; this screen clears it after copying or leaving Cove.',priorities:[],actions:[],draft:''});setPrompt('');return;}
      const response=await fetch("/api/ai/crm",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({prompt:question,includeNotes,language:writingLanguage,draftReview:previousReview,pageContexts,images:images.filter(image=>!isPdf(image)).map(image=>image.dataUrl),documents:images.filter(isPdf).map(({name,dataUrl})=>({name,dataUrl})),leads:eligible.slice(0,100),recentCalls:recentCalls.slice(0,100),history:history.slice(-6),carrierTabs:carrierTabsReady()||undefined,stars:stars.local?stars.stars:undefined,followUps:followups.tasks.filter(task=>task.status==="open"&&task.kind!=="request").slice(0,40).map(({title,due,kind})=>({title,due,kind}))})});
      const data=await response.json().catch(()=>({})) as AiResult&{error?:string};if(!response.ok)throw new Error(data.error||"Cove could not complete that request");if(data.mode==="smart-fallback"&&previousReview){setError(`${data.notice||"AI is temporarily unavailable."} Your draft and recipients are preserved.`);return}if(data.carrierLogin)setSignInFor(data.carrierLogin);if(data.carrierQuote)void startCarrierQuote(data.carrierQuote);if(data.openTab&&onOpenTab)onOpenTab(data.openTab);addProposed(data.followUps);setMeeting(data.schedule?{key:crypto.randomUUID(),proposal:data.schedule}:null);setFileSearch(data.fileSearch?{...data.fileSearch}:null);setDraftChannel(channel);setSubmittedPrompt(question);setSubmittedImages(requestImages);setResult({...data,draft:channel==="sms"?cleanSmsDraft(data.draft||""):data.draft||""});setPrompt("");setImages([]);
      const review=resolveDraftReview(question,leads,profile,previousReview);
      const proposed=review.resolved?review.selected:review.available.filter(lead=>data.recipientIds?.includes(lead.id));
      setSelectedRecipients(proposed.map(lead=>lead.id));setAudienceMode(review.audience);setRequestLeadIds(review.scope.map(lead=>lead.id));
      if(data.draft&&review.resolved)setResult(previous=>previous?{...previous,summary:proposed.length?`Draft ready for ${proposed.length} ${review.audience==="follow-ups"?"follow-up contacts":"contacts"}. Review the message and recipients before sending.`:"Choose an audience below to select eligible recipients."}:previous);
      if(!data.sources||data.mode==="ai")setHistory(items=>[...items,{role:"user" as const,content:question},{role:"assistant" as const,content:data.summary+(data.draft?`\nDraft: ${data.draft}`:"")}].slice(-6));

    }catch(err){const message=err instanceof Error?err.message:"Cove could not complete that request";setError(message);if(!quote&&eligible.length&&!result?.draft){setSubmittedPrompt(question);setSubmittedImages(requestImages);setResult(browserAnalysis(eligible.slice(0,100),"Cove used local suggestions because the AI service did not answer."))}}
    finally{setLoading(false)}
  }

  async function learnFromLinks(typedRequest:string,{links:all,question}:{links:string[];question:string}){
    const links=all.slice(0,RESEARCH_LIMITS.links),bridge=linksBridge();
    setSubmittedPrompt(typedRequest);setSubmittedImages([]);setPrompt("");setError("");setNotice("");setRequestId(crypto.randomUUID());
    setPending(typedRequest);setLoading(true);setLearning(Boolean(bridge));setResult({summary:"Opening the link…",priorities:[],actions:[],draft:""});
    let step=0;
    const say=(text:string)=>setResult(current=>current?{...current,summary:(links.length>1?`Link ${step+1} of ${links.length}. `:"")+text}:current);
    const off=bridge?.onProgress(state=>{if(state.url===links[step])say(state.text)});
    try{
      const outcomes=await research.learn(links,question,index=>{step=index;say("Opening the link…")});
      const parts=outcomes.map(outcome=>outcome.note?describeNote(outcome.note,outcome.answer)+(outcome.problem?`\n\n${outcome.problem}`:""):describeOutcome(outcome));
      if(all.length>links.length)parts.push(`Cove takes ${links.length} links at a time. Send the rest in another message.`);
      const summary=parts.join("\n\n———\n\n");
      setResult({summary,priorities:[],actions:[],draft:"",files:outcomes.flatMap(outcome=>outcome.files),newStar:outcomes.find(outcome=>outcome.star)?.star||null,
        sources:outcomes.flatMap(outcome=>outcome.note?[{label:outcome.note.title,detail:outcome.saved?"Saved in Research":"Not saved: Pacifica’s secure storage isn’t set up",href:outcome.url.replace(/^http:/,"https:")}]:[])});
      setHistory(items=>[...items,{role:"user" as const,content:typedRequest},{role:"assistant" as const,content:summary.slice(0,4000)}].slice(-6));
    }catch{setResult({summary:"Cove couldn’t learn from that link.",priorities:[],actions:[],draft:""})}
    finally{off?.();setLoading(false);setLearning(false)}
  }

  async function askBrowser(question:string,extension:BrowserExtension){
    setSubmittedPrompt(question);setSubmittedImages([]);setPrompt("");setError("");setRequestId(crypto.randomUUID());setBrowserMissing(false);
    setPending(question);setLoading(true);setResult({summary:"Looking at your tabs…",priorities:[],actions:[],draft:""});
    try{
      const outcome=await runBrowserLoop({prompt:question,history:history.slice(-6),extension,
        step:async payload=>{const response=await fetch("/api/ai/browser",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({...payload,stars:stars.local?stars.stars:undefined})});const data=await response.json().catch(()=>({}));return response.ok?data:{error:data.error||"Cove could not finish that in your browser."}},
        approve:approval=>new Promise<boolean|"always">(resolve=>setBrowserAsk({approval,answer:allow=>{setBrowserAsk(null);resolve(allow)}})),
        onStatus:text=>setResult(current=>current?{...current,summary:text}:current)});
      const declined=outcome.declined.length?` Not done (you said no): ${outcome.declined.join("; ")}.`:"";
      setResult({summary:outcome.text+declined,priorities:[],actions:[],draft:"",stars:outcome.stars});
      setHistory(items=>[...items,{role:"user" as const,content:question},{role:"assistant" as const,content:outcome.text}].slice(-6));
    }catch(err){setResult({summary:"Cove couldn’t finish that in your browser.",priorities:[],actions:[],draft:""});setError(err instanceof Error?err.message:"Cove couldn’t finish that in your browser.")}
    finally{setLoading(false);setBrowserAsk(null)}
  }

  async function askApp(question:string,apps:DesktopApps){
    setSubmittedPrompt(question);setSubmittedImages([]);setPrompt("");setError("");setRequestId(crypto.randomUUID());
    setPending(question);setLoading(true);setAppStop(()=>()=>void apps.stop());setResult({summary:appWords.start,priorities:[],actions:[],draft:""});
    const declined:string[]=[];
    try{
      const outcome=await runBrowserLoop({prompt:question,history:history.slice(-6),words:appWords,prepare:lightItems,approve:async()=>false,
        extension:{version:"",tools:()=>apps.tools(),stop:()=>apps.stop(),call:async(name,args)=>{const result=await apps.call(name,args);const no=(result.structuredContent as {declined?:string}|undefined)?.declined;if(no)declined.push(no);return result}},
        step:async payload=>{const response=await fetch("/api/ai/browser",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({...payload,surface:"apps",stars:stars.local?stars.stars:undefined})});const data=await response.json().catch(()=>({}));return response.ok?data:{error:data.error||"Cove could not finish that in the app."}}});
      setResult({summary:outcome.text+(declined.length?` Not done (you said no): ${declined.join("; ")}.`:""),priorities:[],actions:[],draft:"",stars:outcome.stars});
      setHistory(items=>[...items,{role:"user" as const,content:question},{role:"assistant" as const,content:outcome.text}].slice(-6));
    }catch(err){setResult({summary:"Cove couldn’t finish that in the app.",priorities:[],actions:[],draft:""});setError(err instanceof Error?err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/,""):"Cove couldn’t finish that in the app.")}
    finally{setLoading(false);setAppStop(null);void apps.stop().catch(()=>undefined)}
  }

  async function askBedrock(question:string,bedrock:NonNullable<ReturnType<typeof bedrockDesktop>>,connected:boolean){
    const files=images.map((image,index)=>({id:`a${index+1}`,name:image.name,dataUrl:image.dataUrl}));
    setSubmittedPrompt(question);setSubmittedImages([...images]);setPrompt("");setError("");setBedrockFiles([]);setRequestId(crypto.randomUUID());
    // Not connected yet: keep the attachments so the same request runs right after connecting.
    if(!connected){setBedrockConnect(question);setResult({summary:"Connect Bedrock once and I can use its tools on this PC.",priorities:[],actions:[],draft:""});return}
    setImages([]);
    setBedrockConnect(null);setPending(question);setLoading(true);setResult({summary:"Asking Bedrock…",priorities:[],actions:[],draft:""});
    try{
      const outcome=await runBedrockLoop({prompt:question,attachments:files,history:history.slice(-6),
        bridge:{tools:()=>bedrock.tools(),call:(name,args)=>bedrock.call(name,args)},
        step:async payload=>{const response=await fetch("/api/ai/bedrock",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});const data=await response.json().catch(()=>({})) as StepReply&{error?:string};return response.ok?data:{error:data.error||"Cove could not finish that with Bedrock."}},
        approve:label=>new Promise<boolean>(resolve=>setBedrockAsk({label,answer:allow=>{setBedrockAsk(null);resolve(allow)}})),
        onStatus:text=>setResult(current=>current?{...current,summary:text}:current)});
      const declined=outcome.declined.length?` Not changed (you declined): ${outcome.declined.join("; ")}.`:"";
      setResult({summary:outcome.text+declined,priorities:[],actions:[],draft:""});setBedrockFiles(outcome.files);
      setHistory(items=>[...items,{role:"user" as const,content:question},{role:"assistant" as const,content:outcome.text}].slice(-6));
    }catch(err){setResult({summary:"Bedrock couldn’t finish that.",priorities:[],actions:[],draft:""});setError(err instanceof Error?err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/,""):"Bedrock couldn’t finish that.")}
    finally{setLoading(false);setBedrockAsk(null)}
  }
  async function sendDraft(){
    if(sendLock.current||loading||dictating||!result?.draft.trim()||!targets.length)return;
    const body=draftChannel==="sms"?cleanSmsDraft(result.draft):result.draft.trim();
    if(draftChannel==="sms"&&body.length>1400){setSendReport("Shorten this text to 1,400 characters before sending.");return}
    if(draftChannel==="email"&&(!result.subject?.trim()||!emailReady.configured)){setSendReport("Add a subject and connect email in Messages before sending.");return}
    sendLock.current=true;stopSending.current=false;setSending(true);
    let submitted=0,failed=0,skipped=0;const failures:string[]=[];const planned=[...targets];const channel=draftChannel;
    try{
      for(const contact of planned){
        if(stopSending.current)break;
        const eligibleNow=channel==="sms"?smsRecipients(currentLeads.current,lead=>hasContactPermission(lead,profile,"sms")):emailRecipients(currentLeads.current,lead=>hasContactPermission(lead,profile,"email"));
        const current=eligibleNow.find(lead=>lead.id===contact.id);
        if(!current||current.phone!==contact.phone||current.email!==contact.email){skipped++;continue}
        const key=`${channel}:${channel==="sms"?contact.phone:contact.email}:${result.subject||""}:${body}`;
        if(submittedSms.current.has(key)){skipped++;continue}
        // Mark attempts before dispatch. A lost response must not cause an automatic duplicate.
        submittedSms.current.add(key);
        try{
          const payload=channel==="sms"?{to:contact.phone,body,sendMode:"ai"}:{to:contact.email,leadId:contact.id,subject:result.subject,text:body,sendMode:"ai",fromName:profile.businessName||profile.agentName,replyTo:profile.replyToEmail,idempotencyKey:`ai:${workspaceId}:${requestId}:${contact.id}`};
          const response=await fetch(channel==="sms"?"/api/phone/messages":"/api/email/messages",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(25000)});
          const data=await response.json();if(!response.ok)throw new Error(data.error||"Send failed");
          submitted++;
        }catch(reason){failed++;failures.push(`${contact.name}: ${reason instanceof Error?reason.message:"Submission unconfirmed; check Messages before retrying."}`)}
        setSendReport(`${submitted} of ${planned.length} submitted · ${failed} failed/unconfirmed · ${skipped} skipped`);
      }
      setSendReport(`${submitted} submitted · ${failed} failed/unconfirmed · ${skipped} skipped${stopSending.current?" · remaining messages cancelled":""}. Check Messages for delivery status.${failures.length?" Issues: "+failures.slice(0,5).join("; "):""}`);
    }finally{sendLock.current=false;setSending(false)}
  }

  // Cove's carrier quote (2026-12-18): save the answers as a Quoter quote, then the carrier's tab fills and continues.
  // The premium (or where it stopped) comes back here from CarrierWorkspace.
  // more: the same person and car at other carriers or limits, one after another (2026-12-22).
  const quoteRuns=useRef<Array<{carrier:string;fields:WorksheetFields}>>([]);
  async function startCarrierQuote(quote:{carrier:string;fields:WorksheetFields;more?:Array<{carrier:string;fields:WorksheetFields}>}){
    if(!onQuoter)return;
    if(quote.more)quoteRuns.current=quote.more;
    const id=crypto.randomUUID();
    try{
      const response=await fetch('/api/crm/quote-worksheet',{method:'PUT',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,revision:0,fields:quote.fields})});
      const saved=await response.json().catch(()=>({})) as AutoWorksheet&{error?:string};
      if(!response.ok||!saved?.id)throw Error(saved?.error||'The quote could not be saved.');
      onQuoter(quote.carrier,{worksheet:saved});
    }catch(e){quoteRuns.current=[];setError(e instanceof Error?e.message:'The quote could not be saved.');}
  }
  const nextQuote=useRef(startCarrierQuote);
  useEffect(()=>{nextQuote.current=startCarrierQuote;});
  useEffect(()=>{
    const done=(event:Event)=>{
      const detail=(event as CustomEvent<CarrierQuoteResult>).detail;if(!detail)return;
      const text=carrierQuoteResultText(detail);
      setResult(current=>current?{...current,summary:`${current.summary}\n\n${text}`.trim()}:current);
      setHistory(items=>[...items,{role:'assistant' as const,content:text}].slice(-6));
      setNotice(text);lastNotice.current=text;
      const [next,...rest]=remainingRuns(quoteRuns.current,detail);
      quoteRuns.current=rest;
      if(next)void nextQuote.current(next);
    };
    const stop=()=>{quoteRuns.current=[];};
    window.addEventListener('pacifica:carrier-quote-stop',stop);
    window.addEventListener(CARRIER_QUOTE_RESULT,done);
    return ()=>{window.removeEventListener('pacifica:carrier-quote-stop',stop);window.removeEventListener(CARRIER_QUOTE_RESULT,done);};
  },[]);
  function reset(keepNotice=false){setBrowserAsk(null);setBrowserMissing(false);setBedrockAsk(null);setBedrockConnect(null);setBedrockFiles([]);stopPlayback();setSignInFor(null);setMeeting(null);setFileSearch(null);if(!keepNotice){setNotice("");lastNotice.current=""}setQuoteLink("");setSubmittedPrompt("");setSubmittedImages([]);setResult(null);setPrompt("");setError("");setImages([]);setCreated(false);setHistory([]);setSelectedRecipients([]);setAudienceMode("custom");setRequestLeadIds([]);setPageContexts([])}
  const seenResult=useRef<AiResult|null>(null);
  useEffect(()=>{
    if(visible)seenResult.current=result;
    onActivity(voice==="listening"?"listening":speaking?"speaking":loading?"working":sending?"sending":error||spokenError||voice==="error"?"error":result&&seenResult.current!==result?"ready":"idle");
  },[loading,sending,result,visible,onActivity,voice,speaking,error,spokenError]);
  // Desktop Cove bubble: run its question here and answer once this request settles.
  const remoteJob=useRef<{id:string;before:AiResult|null;done:boolean}|null>(null);
  const [remoteTick,setRemoteTick]=useState(0);
  const remoteId=remote?.id;
  useEffect(()=>{
    if(!remote?.id)return;
    if(loading||sending||dictating){onRemoteReply?.({id:remote.id,text:"Cove is finishing another request in Pacifica. Ask again in a moment.",error:true});return}
    const job={id:remote.id,before:result,done:false};remoteJob.current=job;
    void run(remote.text).finally(()=>{job.done=true;setRemoteTick(value=>value+1)});
    // Only a new question id starts a run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[remoteId]);
  useEffect(()=>{
    const job=remoteJob.current;
    if(!job||!job.done||loading)return;
    remoteJob.current=null;
    if(result&&result!==job.before)onRemoteReply?.({id:job.id,text:coveReplyText(result)+(error?`\n\n${error}`:""),review:Boolean(result.code||result.draft||result.actions.length||result.createLead),error:result.mode==="smart-fallback"&&Boolean(error)});
    else if(error)onRemoteReply?.({id:job.id,text:error,error:true});
    else if(lastNotice.current)onRemoteReply?.({id:job.id,text:lastNotice.current});
    else onRemoteReply?.({id:job.id,text:"Done. I opened that in Pacifica.",review:true});
  },[remoteTick,loading,result,error,onRemoteReply]);
  // Every answered request is kept as a follow-up instead of a chat: "needs you" while a draft or change waits for
  // David's OK, otherwise finished (Activity → Completed). The answer and its links stay on the item.
  const recorded=useRef("");
  useEffect(()=>{
    if(loading||!result||!requestId||!submittedPrompt||result.net||submittedPrompt.startsWith("(sign-in"))return;
    const key=requestId+"\u0000"+result.summary+"\u0000"+(result.draft||"");
    if(recorded.current===key)return;
    recorded.current=key;
    const needsYou=Boolean(result.newStar||result.draft||result.actions.length||result.createLead||result.covePlan?.length||result.carrierLogin||result.schedule);
    const answer=answerText(result);
    const now=Date.now();
    const task:CoveTask={id:"r"+requestId.replace(/-/g,"").slice(0,24),title:submittedPrompt.slice(0,200),detail:"",kind:"request",status:needsYou?"open":"done",due:"",answer,sources:(result.sources||[]).slice(0,8),createdAt:now,updatedAt:now};
    void saveFollowup.current(task);
  },[loading,result,requestId,submittedPrompt]);
  const counts=countsFor(followups);
  function openView(next:CoveView){
    if(result&&!loading&&!sending)reset(true);
    setCoveView(next);
  }
  // Follow-ups Cove found in its answer go straight onto the board (never duplicates of open ones).
  function addProposed(items:AiResult["followUps"]){
    const open=new Set(followups.tasks.filter(task=>task.status==="open").map(task=>task.title.toLowerCase()));
    const added=(items||[]).filter(item=>item.title&&!open.has(item.title.toLowerCase())).slice(0,5).map(item=>followups.add({title:item.title,due:item.due,kind:item.kind,...(item.leadId!==null?{leadId:item.leadId}:{})}));
    if(added.length){const text=`Added to your follow-ups: ${added.map(task=>task.title+(task.due?` (${describeDue(task.due,writingLanguage)})`:"")).join("; ")}.`;setNotice(text);lastNotice.current=text}
  }
  // A task's "Ask Cove to do it" runs it as a request and closes the task (the request becomes its own follow-up).
  function askAbout(task:CoveTask){
    followups.setStatus(task.id,"done");
    void run(task.title+(task.detail?`. ${task.detail}`:""));
  }
  // Automations (Stars): each due one runs once per scheduled time; the first open Pacifica claims it. The answer goes on
  // Follow-ups with any draft inside it. Nothing is sent: drafts still need David's review.
  const automationBusy=useRef(false),[automationRunning,setAutomationRunning]=useState("");
  const automationInputs=useRef({eligible,recentCalls,language:writingLanguage,stars});automationInputs.current={eligible,recentCalls,language:writingLanguage,stars};
  useEffect(()=>{
    if(!stars.loaded)return;
    const tick=async()=>{
      const {stars:state}=automationInputs.current;
      const due=state.stars.map(star=>({star,slot:dueSlot(star)})).find(item=>item.slot);
      if(automationBusy.current||!due?.slot)return;
      automationBusy.current=true;
      try{
        const claim=await state.act({action:"claim",id:due.star.id,slot:due.slot});
        if(!claim.ok||!claim.claimed)return;
        setAutomationRunning(due.star.name);
        const {eligible:contacts,recentCalls:calls,language}=automationInputs.current;
        let answer="";let sources:CoveTask["sources"]=[];
        try{
          const extension=due.star.browser?browserExtension():null;
          if(due.star.browser&&!extension)throw Error("it works in your Chrome tabs, so it needs Pacifica open in Chrome with the Pacifica for Chrome extension");
          if(extension){
            // Nobody is there to approve: a scheduled browser automation acts only on trusted sites (anything that asks is declined).
            const outcome=await runBrowserLoop({prompt:due.star.instructions,extension,readOnly:true,approve:async()=>false,
              step:async payload=>{const response=await fetch("/api/ai/browser",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({...payload,automationId:due.star.id,stars:state.local?state.stars:undefined})});const data=await response.json().catch(()=>({}));return response.ok?data:{error:data.error||"Cove could not read your browser."}}});
            answer=outcome.text;
          }else{
          const response=await fetch("/api/ai/crm",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({prompt:due.star.instructions,automationId:due.star.id,includeNotes:true,language,leads:contacts.slice(0,100),recentCalls:calls.slice(0,100),stars:state.local?state.stars:undefined})});
          const data=await response.json().catch(()=>({})) as AiResult&{error?:string};
          if(!response.ok||typeof data.summary!=="string")throw Error(data.error||"");
          answer=answerText(data);sources=(data.sources||[]).map(({label,detail,href})=>({label,detail,href})).slice(0,8);
          }
        }catch(err){answer=`${assistantTitle} couldn’t run this automation${err instanceof Error&&err.message?`: ${err.message}`:"."} It runs again at its next time.`}
        const now=Date.now();
        await saveFollowup.current({id:"a"+due.star.id.slice(1,13)+due.slot.replace(/\D/g,"").slice(2),title:due.star.name,detail:"",kind:"request",status:"open",due:"",answer,sources,createdAt:now,updatedAt:now});
      }finally{automationBusy.current=false;setAutomationRunning("")}
    };
    void tick();
    const timer=window.setInterval(()=>void tick(),60_000);
    return()=>window.clearInterval(timer);
  },[stars.loaded,assistantTitle]);
  const working=[...(loading&&pending?[pending]:[]),...(research.background?[research.background]:[]),...(automationRunning?[`${automationRunning} (automation)`]:[])];
  const tools=<section className="cove-list cove-tools" aria-labelledby="cove-list-title"><header className="cove-list-head"><div><h1 id="cove-list-title">Shortcuts</h1>{developerTools&&<p>{service}</p>}</div></header>
    <div className="ai-header-tools">{developerTools&&<button type="button" disabled={loading||sending} onClick={()=>{setPrompt("Write code to ");composerRef.current?.focus()}}>Write code</button>}{onScanFolder&&<button type="button" disabled={loading||sending} onClick={()=>onScanFolder()}>Scan folder</button>}{profile.mode==="insurance"&&onAutopilot&&<button type="button" disabled={callBusy} onClick={onAutopilot}>Start AI calling</button>}<button id="ai-pages-toggle" type="button" aria-expanded={pagesOpen} onClick={()=>setPagesOpen(value=>!value)}>Pages & connections</button>{onQuoter&&<button type="button" onClick={()=>onQuoter("quoter")}>Open quoter</button>}{onQuoteRequests&&<button type="button" onClick={onQuoteRequests}>Quote requests</button>}<button type="button" onClick={()=>setShowRules(show=>!show)}>Saved outreach rules</button></div>
    <label className="ai-notes-control"><input type="checkbox" checked={includeNotes} onChange={event=>setIncludeNotes(event.target.checked)}/><span><b>{t("Use CRM context")}</b><small>Let {assistantTitle} read contact notes when it answers.</small></span></label>
  </section>;
  const displayPrompt=submittedPrompt;
  const hasDetails=Boolean(result&&(result.controlCommands?.length||result.controlError||result.createLead||result.priorities.length||result.actions.length||result.draft||result.emailDraft));
  return <div className={`ai-workspace cove-dot ${pagesOpen?"has-pages":""} ${hasDetails?"has-details":""}`} onDragEnter={event=>{if(Array.from(event.dataTransfer.types).includes("Files")){event.preventDefault();setDragging(true)}}} onDragOver={event=>{if(Array.from(event.dataTransfer.types).includes("Files")){event.preventDefault();event.dataTransfer.dropEffect="copy"}}} onDragLeave={event=>{if(event.currentTarget===event.target)setDragging(false)}} onDrop={event=>{event.preventDefault();event.stopPropagation();setDragging(false);void addFiles(event.dataTransfer.files)}}>
    {dragging&&<div className="ai-drop-overlay"><div><b>Drop photos or PDFs into {assistantTitle}</b><span>I’ll read it together with your instructions.</span></div></div>}

    <CoveSidebar view={coveView} onView={openView} counts={counts} working={working.length} name={assistantTitle}/>
    <div className="cove-stage">
    <div className="ai-content-layout">
    <main className={result?"ai-chat answered":"ai-chat"}>
{!result?(coveView==="net"?<CoveNet visible={visible} handlers={netHandlers}/>:coveView==="stars"?<CoveStars state={stars} name={assistantTitle} extensionVersion={extensionVersion}/>:coveView==="research"?<CoveResearch state={research} name={assistantTitle} enabled={linksOn}/>:coveView==="tools"?tools:<CoveFollowupList view={coveView} state={followups} handlers={netHandlers} language={languageLocale(writingLanguage)} working={working} onOpenSource={href=>onSource?.(href)} onAsk={askAbout}/>):<section className="ai-conversation" aria-live="polite"><button type="button" className="cove-back" onClick={()=>reset()} disabled={loading||sending}><Icon name="back" size={16} inline/> {coveView==="followups"?"Follow-ups":"Back"}</button><div className="ai-user-message"><span>You</span><p>{displayPrompt}</p>{submittedImages.length>0&&<div className="ai-message-images">{submittedImages.map(image=>isPdf(image)?<span key={image.id} className="ai-pdf-file">PDF · {image.name}</span>:<img key={image.id} src={image.dataUrl} alt={image.name}/>)}</div>}</div><div className="ai-assistant-message"><ProfileAvatar enabled={clerkEnabled}/><div><header><b>{replyName}</b>{result.mode==="smart-fallback"&&<em className="fallback">{developerTools?"Local suggestions":"Suggested draft"}</em>}</header><p>{result.summary}</p><UsedStars stars={result.stars}/>{result.code&&<CoveCode key={requestId} code={result.code}/>}{result.notice&&<small>{serviceNotice(result.notice,developerTools,"Cove couldn’t complete the request. Review these suggestions before using them.")}</small>}{links(result.sources)}
        <div className="ai-speech-controls"><button type="button" disabled={muted||dictating||callBusy} onClick={()=>speaking?stopPlayback():play([result.summary,...(result.sources||[]).map(item=>item.label+". "+item.detail)].join(". "))}>{speaking?"Stop playback":"Read aloud"}</button>
        <button type="button" aria-pressed={muted} onClick={toggleSound}>{muted?"Unmute replies":"Mute replies"}</button></div>{spokenError&&<small role="alert">{spokenError}</small>}</div></div></section>}

      {cameraOpen&&<AiCamera onClose={()=>setCameraOpen(false)} onCapture={file=>void addFiles([file])}/>}
      {error&&<div className="ai-error" role="alert"><p>{serviceNotice(error,developerTools,"Cove couldn’t complete that request. Try again.")}</p><button type="button" disabled={loading||sending||dictating} onClick={()=>void run(prompt||submittedPrompt)}>Try again</button>{onNavigate&&<button type="button" onClick={()=>onNavigate("messages")}>Open Messages</button>}</div>}
      {quoteLink&&<div className="ai-quote-link"><label>New quote link<input readOnly value={quoteLink} onFocus={e=>e.target.select()}/></label><button onClick={()=>void navigator.clipboard.writeText(quoteLink).then(()=>setQuoteLink('')).catch(()=>setError('Select and copy the link from the field.'))}>Copy link</button><button onClick={()=>setQuoteLink('')}>Done</button></div>}
      {!loading&&result?.newStar&&<StarProposal key={"star-"+requestId} star={result.newStar} state={stars}/>}
      {!loading&&result&&<CoveSettingsChanges key={"settings-"+requestId} plan={result.covePlan} changes={result.coveChanges} errors={result.coveErrors} profile={profile} onSave={onSettings}/>}
      {meeting&&<CoveMeeting key={meeting.key} proposal={meeting.proposal} contacts={leads.filter(lead=>!lead.deletedAt).map(lead=>({id:lead.id,name:lead.name}))} onClose={()=>setMeeting(null)}
        onInvite={(leadId,text)=>{setMeeting(null);setRequestId(crypto.randomUUID());setSubmittedPrompt("Meeting invite");setResult({summary:"Here’s the invite. Edit it and check the recipient, then send.",priorities:[],actions:[],draft:text,channel:"sms"});setDraftChannel("sms");setAudienceMode("custom");setRequestLeadIds([leadId]);setSelectedRecipients([leadId])}}/>}
      {fileSearch&&!loading&&<CoveFiles search={fileSearch}/>}
      {learning&&loading&&<div className="ai-bedrock-actions"><button type="button" className="secondary" onClick={()=>void linksBridge()?.stop()}>Stop</button></div>}
      {!loading&&Boolean(result?.files?.length)&&<div className="cove-inspector-actions research-files"><VideoActions key={"files-"+requestId} files={result!.files!}/></div>}
      {appStop&&<div className="ai-bedrock-actions"><button type="button" className="secondary" onClick={appStop}>Stop</button></div>}
      {browserAsk&&<BrowserApproval approval={browserAsk.approval} onAnswer={browserAsk.answer}/>}
      {browserMissing&&!loading&&<BrowserExtensionCard version={extensionVersion}/>}
      {bedrockAsk&&<BedrockApproval label={bedrockAsk.label} onAnswer={bedrockAsk.answer}/>}
      {bedrockConnect!==null&&bedrockDesktop()&&<BedrockConnect bridge={bedrockDesktop()!} onConnected={()=>{const question=bedrockConnect;setBedrockConnect(null);void run(question)}}/>}
      <BedrockFiles files={bedrockFiles}/>
      {signInFor!==null&&<CarrierSignInCard key={"signin-"+signInFor} carriers={carriers} carrierId={signInFor} scope={carrierScope} onClose={()=>setSignInFor(null)}/>}
      <AiControlPanel showRules={showRules} key={requestId} requestKey={requestId} commands={loading?[]:result?.controlCommands} revision={result?.controlRevision} changes={result?.controlChanges} error={result?.controlError}/>
      {children}
    </main>

    {hasDetails&&result&&<aside className="ai-results" aria-label="CRM suggestions">
      {result.createLead&&<section className={`ai-create-lead-card ${created?"created":""}`}><header><div><span>{created?"ADDED TO CONTACTS":"NEW CONTACT FROM ATTACHMENT"}</span><h2>{result.createLead.name||"New lead"}</h2></div><em>{result.createLead.line==="home-auto"?"HOME & AUTO":"LIFE / PRIORITY"}</em></header><div className="ai-contact-review">{(["name","phone","email","city","state",...contactIntakeFields,"product","notes"] as const).map(key=><label key={key}>{key.charAt(0).toUpperCase()+key.slice(1)}<input aria-label={`Contact ${key}`} disabled={created||loading} value={result.createLead![key]||""} onChange={event=>{const value=event.target.value;setResult(current=>current?.createLead?{...current,createLead:{...current.createLead,[key]:value}}:current)}}/></label>)}<label>Queue<select disabled={created||loading} value={result.createLead.line} onChange={event=>{const line=event.target.value==="home-auto"?"home-auto":"life";setResult(current=>current?.createLead?{...current,createLead:{...current.createLead,line}}:current)}}><option value="home-auto">Home &amp; Auto</option><option value="life">Life / Priority</option></select></label></div><p>{created?"Contact added to Pacifica.":"Check the extracted details before adding this contact."}</p>{!created&&<button type="button" disabled={loading||sending} onClick={()=>{const contact=result.createLead!;if(!contactIntakeCanSave(contact)){setError("Add contact details or a name with readable ID/address details.");return;}onCreateLead(contact);setCreated(true)}}>Add to Contacts</button>}</section>}
      {result.priorities.length>0&&<section className="ai-priority-panel"><header><div><h2>Priority contacts</h2></div><em>{result.priorities.length} leads</em></header>{result.priorities.map(item=><article key={`${item.leadId}-${item.score}`}><strong>{item.score}</strong><div><b>{item.leadName}</b><p>{item.reason}</p><small>{item.nextStep}</small></div><footer><button onClick={()=>onOpen(item.leadId)}>Open</button><button onClick={()=>onCall(item.leadId)}>Call now</button></footer></article>)}</section>}
      {result.actions.length>0&&<section className="ai-actions-panel"><header><div><h2>Suggested updates</h2></div></header>{result.actions.map((action,index)=><article key={`${action.leadId}-${index}`}><div><b>{action.title}</b><span>{action.leadName}</span><p>{action.reason}</p>{patchLines(action.patch).length>0&&<ul>{patchLines(action.patch).map(line=><li key={line}>{line}</li>)}</ul>}</div><button disabled={applied.includes(index)} onClick={()=>{onApply(action);setApplied(items=>[...items,index])}}>{applied.includes(index)?"Applied":"Apply"}</button></article>)}</section>}
      {result.emailDraft&&<CoveEmailDraft key={requestId} draft={result.emailDraft} sendSignal={emailSend} onSent={summary=>{setEmailDone(requestId);setHistory(items=>[...items,{role:"assistant" as const,content:summary}].slice(-6))}}/>}
      {result.draft&&<section className="ai-draft-card"><header><span>{draftChannel==="email"?"EMAIL":"TEXT MESSAGE"}</span><button onClick={()=>void navigator.clipboard.writeText(result.draft)}>Copy</button></header>
        <div className="ai-channel-choice" role="group" aria-label="Send channel">{(["sms","email"] as const).map(channel=><button key={channel} type="button" disabled={sending||loading} aria-pressed={draftChannel===channel} onClick={()=>{if(draftChannel===channel)return;const review=resolveDraftReview(channel==="email"?"Use email":"Use SMS",leads,profile,{channel:draftChannel,audience:audienceMode,recipientIds:selectedRecipients,text:result.draft,subject:result.subject});setDraftChannel(channel);setSelectedRecipients(review.selected.map(l=>l.id));setRequestLeadIds(review.scope.map(l=>l.id))}}>{channel==="sms"?"Text":"Email"}</button>)}</div>
        {draftChannel==="email"&&<label className="ai-subject">Subject<input aria-label="Email subject" disabled={sending||loading} value={result.subject||""} spellCheck autoCorrect="on" autoCapitalize="sentences" inputMode="text" onChange={event=>setResult(current=>current?{...current,subject:event.target.value}:current)}/></label>}
        <textarea aria-label="Review message before sending" value={result.draft} disabled={sending||loading} spellCheck autoCorrect="on" autoCapitalize="sentences" inputMode="text" onChange={event=>{const draft=event.target.value;setResult(current=>current?{...current,draft}:current)}}/>
        <div className="ai-recipient-review"><label className="ai-audience-control">Audience<select aria-label="Message audience" disabled={sending||loading} value={audienceMode} onChange={event=>{const mode=event.target.value as DraftAudience;setAudienceMode(mode);const scope=mode==="custom"?allRecipients:audienceMessageTargets(mode,allRecipients);setRequestLeadIds(scope.map(l=>l.id));setSelectedRecipients(mode==="custom"?[]:scope.map(l=>l.id))}}><option value="custom">Choose contacts</option><option value="follow-ups">Follow-ups · {audienceMessageTargets("follow-ups",allRecipients).length}</option><option value="new-leads">New leads · {audienceMessageTargets("new-leads",allRecipients).length}</option><option value="all-eligible">All eligible · {allRecipients.length}</option></select></label><div className="ai-selection-heading"><b>Recipients · {targets.length} selected</b><div><button type="button" disabled={sending||loading||!recipients.length} onClick={()=>setSelectedRecipients(recipients.map(l=>l.id))}>Select all {recipients.length}</button><button type="button" disabled={sending||loading||!targets.length} onClick={()=>setSelectedRecipients([])}>Clear</button></div></div><p>Only contacts eligible for this channel appear here.</p>
          <input type="search" aria-label="Search message recipients" placeholder="Find a recipient" value={recipientSearch} onChange={event=>setRecipientSearch(event.target.value)}/>
          <div className="ai-recipient-list">{recipients.filter(lead=>[lead.name,lead.phone,lead.email].some(value=>String(value||"").toLowerCase().includes(recipientSearch.toLowerCase()))).map(lead=><label key={lead.id}><input type="checkbox" disabled={sending||loading} checked={selectedRecipients.includes(lead.id)} onChange={event=>setSelectedRecipients(ids=>event.target.checked?[...ids,lead.id]:ids.filter(id=>id!==lead.id))}/><span><b>{lead.name}</b><small>{draftChannel==="email"?lead.email:lead.phone}</small></span></label>)}</div>
          {!recipients.length&&<p>No eligible recipients for this request.</p>}
        </div>
        {draftChannel==="email"&&!emailReady.configured&&<p role="status">{emailReady.message}</p>}
        <p>{draftChannel==="sms"?`${result.draft.length}/1,400 characters`:`${profile.businessAddress?"Business address will be included":"Add your business mailing address in Settings"}`}</p>
        <button type="button" disabled={sending||loading||dictating||!result.draft.trim()||!targets.length||(draftChannel==="sms"&&result.draft.length>1400)||(draftChannel==="email"&&(!emailReady.configured||!result.subject?.trim()||!profile.businessAddress))} onClick={()=>void sendDraft()}>{sending?"Sending…":`Send ${draftChannel==="email"?"email":"text"} to ${targets.length} selected ${targets.length===1?"contact":"contacts"}`}</button>
        {sending&&<button type="button" onClick={()=>{stopSending.current=true;setSendReport("Stopping after the current message…")}}>Stop remaining messages</button>}
        {sendReport&&<p role="status">{sendReport}</p>}</section>}

    </aside>}
    </div>
      {notice&&<p className="cove-notice" role="status">{notice}<button type="button" aria-label="Dismiss" onClick={()=>{setNotice("");lastNotice.current=""}}><Icon name="close" size={18}/></button></p>}
      <section aria-label="Message composer" className={`ai-chat-composer cove-composer ${images.length?"has-images":""}`} onPaste={event=>{const files=Array.from(event.clipboardData.files).filter(file=>file.type.startsWith("image/"));if(files.length)void addFiles(files)}}>
        {pageContexts.length>0&&<div className="ai-page-contexts">{pageContexts.map((page,index)=><span key={`${page.url}:${index}`}><b>{page.title}</b><button type="button" aria-label={`Remove page ${page.title}`} onClick={()=>setPageContexts(items=>items.filter((_,i)=>i!==index))}><Icon name="close" size={18}/></button></span>)}</div>}{images.length>0&&<div className="ai-attachments">{images.map(image=><figure key={image.id}>{isPdf(image)?<span className="ai-pdf-file">PDF</span>:<img src={image.dataUrl} alt={image.name}/>}<button type="button" aria-label={`Remove ${image.name}`} onClick={()=>setImages(current=>current.filter(item=>item.id!==image.id))}><Icon name="close" size={18}/></button><figcaption>{image.name}</figcaption></figure>)}{images.length<4&&<button type="button" className="ai-add-image" onClick={()=>imageInputRef.current?.click()}><Icon name="plus" size={16} inline/> Add file</button>}</div>}
        <div className="ai-composer-row"><div className="ai-tools" ref={toolsRef}><button type="button" className="ai-attach-button" title="Add to your request" aria-label="Open AI tools" aria-expanded={toolsOpen} onClick={()=>setToolsOpen(open=>!open)}><Icon name="plus"/></button>{toolsOpen&&<div className="ai-tools-menu" aria-label="AI tools" ref={placeToolsMenu}><button type="button" disabled={loading||images.length>=4} onClick={()=>{setToolsOpen(false);setCameraOpen(true)}}>Use camera</button><button type="button" disabled={loading||images.length>=4} onClick={()=>{setToolsOpen(false);imageInputRef.current?.click()}}>Attach photo or PDF</button><button type="button" onClick={()=>{setShowRules(show=>!show);setToolsOpen(false)}}>Saved outreach rules</button>{onQuoter&&<button type="button" onClick={()=>{setToolsOpen(false);onQuoter("quoter")}}>Open quoter</button>}{onQuoteRequests&&<button type="button" onClick={()=>{onQuoteRequests();setToolsOpen(false)}}>Quote requests</button>}</div>}</div><textarea ref={composerRef} aria-label={`Message ${assistantTitle}`} value={prompt} onChange={event=>setPrompt(event.target.value)} onKeyDown={event=>{if(event.key==="Enter"&&!event.shiftKey&&!event.nativeEvent.isComposing){event.preventDefault();void run()}}} disabled={loading||sending} lang={writingLanguage} spellCheck={false} style={{resize:"none"}} placeholder={`Ask ${assistantTitle}`} rows={1}/>{visible&&<VoiceDictation compact disabled={loading||sending||callBusy} onActiveChange={active=>{setDictating(active);if(active)stopPlayback()}} onStatus={setVoice} onLevel={setCoveLevel} onText={text=>{setPrompt(current=>current?`${current} ${text}`:text);composerRef.current?.focus()}}/>}<button className="ai-submit" onClick={()=>void run()} disabled={loading||sending||dictating||(!prompt.trim()&&!images.length&&!pageContexts.length)} aria-label={`Send to ${assistantTitle}`}>{loading?<span className="ai-thinking"/>:<Icon name="sendUp"/>}</button></div>
        <input ref={imageInputRef} hidden type="file" accept="image/jpeg,image/png,image/webp,application/pdf,.pdf" multiple onChange={event=>{if(event.currentTarget.files)void addFiles(event.currentTarget.files);event.currentTarget.value=""}}/>

      </section>
    </div>
    {pagesOpen&&visible&&<ConnectedPages workspaceId={workspaceId} onClose={closePages} onNavigate={onNavigate} onAdd={page=>{setPageContexts(items=>[...items,page].slice(-3));composerRef.current?.focus()}}/>}
  </div>;
}

export type {AiAction};

function toolsMenuPlacement(menu:HTMLElement):"up"|"down"{
  const anchor=menu.parentElement;if(!anchor)return "down";
  const view=menu.ownerDocument.defaultView;if(!view?.getComputedStyle)return "down";
  const rect=anchor.getBoundingClientRect();let top=0,bottom=view.innerHeight;
  for(let node=anchor.parentElement;node&&node!==menu.ownerDocument.body;node=node.parentElement){
    const overflow=view.getComputedStyle(node).overflowY;
    if(overflow!=="visible"){const box=node.getBoundingClientRect();top=Math.max(top,box.top);bottom=Math.min(bottom,box.bottom)}
  }
  const needed=menu.offsetHeight+12,below=bottom-rect.bottom,above=rect.top-top;
  return below>=needed||below>=above?"down":"up";
}
