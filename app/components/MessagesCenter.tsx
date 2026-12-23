"use client";
import {useHeldWhileHidden} from "../hooks/use-held-while-hidden";
import {openOnPress} from "../lib/open-on-press";

import {serviceNotice, useDeveloperTools} from './DeveloperTools';
import Icon from "./Icon";
import {RecipientPicker, WallpaperPicker, useConversationPreferences} from "./ConversationOptions";
import {useThreadReading} from "../hooks/use-thread-reading";
import {useLanguage} from "./LanguageProvider";
import {memo,useCallback,useDeferredValue,useEffect,useMemo,useRef,useState} from "react";
import {readViewCache,writeViewCache} from "../lib/view-cache";
import {aiTextLockReason,blocksAiText} from "../lib/ai-sms-recipients";
import {smsSegments,type NurtureState} from "../lib/lead-warming-policy";
import {conversationInboxStatus,matchesConversationFilter,stoppedSmsPhones} from "../lib/message-inbox";
import {emailWithComplianceFooter} from "../lib/message-footer";
import {hasContactPermission} from "../lib/contact-permission";
import {smsDeliveryLabel,smsFailureMessage} from "../lib/sms-delivery";
import {appendCommunication,mergeConversationMessages,cleanCommunications,type StoredCommunication} from "../lib/communications";
import {indexSmsByPhone,messagePriority,rankMessageLeads} from "../lib/message-priority";
import type {WorkspaceProfile} from "../lib/workspace-profile";
import {useMessageComposer} from "../hooks/use-message-composer";
import MessageAttachmentBridge,{type ComposerAttachment} from "./MessageAttachmentBridge";
import {useConversationHistory} from "../hooks/use-conversation-history";
import {loadWorkspaceSnapshot} from "../lib/workspace-snapshot";
import VoiceDictation from "./VoiceDictation";
import ReplyInterestPrompt from "./ReplyInterestPrompt";
import type {ReplyReviews} from "../lib/reply-interest";
import MessageReactions,{type SendMessageReaction} from "./MessageReactions";
import {smsReactionBody} from "../lib/message-reactions";
import MessageMedia from "./MessageMedia";
import type {MessageAttachment} from "../lib/message-attachments";
import MessageTemplateVault from "./MessageTemplateVault";
import {useScrollActivity} from "../hooks/use-scroll-activity";

export type MessageLead={backupReplyDisabled?:boolean;nurture?:NurtureState;replyReviews?:ReplyReviews;workflowUpdatedAt?:string;automationUpdatedAt?:string;automationEnabled?:boolean;status?:string;id:number;name:string;phone:string;email:string;product:string;city:string;line:"life"|"home-auto";notes:string;stage:string;outcome:string;followUp:string;importedAt:string;lastContact:string;sourceDisposition:string;source?:string;received?:string;doNotCall:boolean;smsConsent?:boolean;smsOptOut?:boolean;lastSmsAt?:string;emailConsent?:boolean;emailOptOut?:boolean;lastEmailAt?:string;communications?:StoredCommunication[];attempts?:number;lastAttemptAt?:string;automationNextAt?:string;automationStatus?:string;priorityOverride?:"auto"|"high"|"low"};
const cachedSmsLimit=300;
type MessagesCache={sms?:SmsMessage[];phone?:string;smsReady?:boolean;smsMessage?:string;email?:EmailStatus};
type SmsMessage={mediaCount?:number;attachments?:MessageAttachment[];id:string;direction:string;from:string;to:string;body:string;status:string;sentAt:string;errorCode?:number|null;failureReason?:string|null};
type Channel="sms"|"email";
type EmailStatus={configured:boolean;provider:"gmail"|"none";from:string;message:string};

const digits=(value:string)=>value.replace(/\D/g,"").slice(-10);
const firstName=(value:string)=>value.trim().split(/\s+/)[0]||"there";


function browserDraft(lead:MessageLead,profile:WorkspaceProfile,channel:Channel){
  const place=lead.city?` in ${lead.city}`:"";
  const sender=[profile.agentName,profile.businessName&&`with ${profile.businessName}`].filter(Boolean).join(" ")||"from our team";
  const callback=profile.callbackNumber?` or call ${profile.callbackNumber}`:"";
  if(channel==="email")return {subject:`Following up on your ${lead.product||"request"}`,body:`Hi ${firstName(lead.name)},\n\nThis is ${sender}. I’m following up on your request for ${lead.product||"service"}${place}. I’m available to answer questions and help with the next step. You can reply directly to this email${callback}.\n\nBest,\n${profile.emailSignature||profile.agentName||profile.businessName||"The team"}`};
  return {subject:"",body:`Hi ${firstName(lead.name)}, this is ${sender}. I’m following up on your request for ${lead.product||"service"}${place}. Are you still looking for assistance? Reply here when convenient${callback}. Reply STOP to opt out.`};
}



export default function MessagesCenter({workspaceId,memberId="",profile,leads:liveLeads,onPatch,onProfileChange,initialLeadId,initialChannel,navigationTarget,onOpenContact,onCloseLead,onOpenMail,visible=true}:{owner?:boolean;onOpenMail?:()=>void;visible?:boolean;workspaceId:string;memberId?:string;profile:WorkspaceProfile;leads:MessageLead[];onPatch:(id:number,patch:Partial<MessageLead>)=>void;onProfileChange:(profile:WorkspaceProfile)=>void;initialLeadId?:number|null;initialChannel?:Channel;navigationTarget?:{leadId:number;channel:Channel}|null;onOpenContact:(id:number)=>void;onCloseLead:(id:number)=>void}){
  // Hidden, this page sorts nothing: it keeps its last list and catches up when opened or after a quiet spell.
  // Refs below keep the live contacts, so opt-outs and background loads never act on an old copy.
  const leads=useHeldWhileHidden(liveLeads,visible,5000);
  const developerTools = useDeveloperTools();
  const {t,writingLanguage}=useLanguage();
  const scrollRoot = useScrollActivity();
  const {prefs, togglePin, saveAppearance} = useConversationPreferences(workspaceId, memberId);
  const [overlay, setOverlay] = useState<"compose" | "wallpaper" | null>(null);
  const inboxRef = useRef<HTMLElement>(null);
  const [wideInbox,setWideInbox]=useState(false);
  useEffect(()=>{
    const media=window.matchMedia?.("(min-width:761px)");
    if(!media)return;
    const sync=()=>setWideInbox(media.matches);
    sync();media.addEventListener?.("change",sync);return ()=>media.removeEventListener?.("change",sync);
  },[]);
  const inboxReturn = useRef<{search: string; filter: string; top: number} | null>(null);
  const backHandler = useRef<() => void>(() => {});
  function openRecipient(lead: MessageLead) {
    rememberInbox(lead.id);
    setOverlay(null);
    setContactSearch("");
    setInboxFilter(inboxStatus.get(lead.id)?.closed ? "closed" : "all");
    setSelectedId(lead.id);
    setThreadOpen(true);
  }
  function backToInbox() {
    if (window.history.state?.pacificaMessage?.scope === workspaceId && window.history.state.pacificaMessage.member === memberId) {
      window.history.back();
      return;
    }
    restoreInbox();
  }
  function restoreInbox() {
    setThreadOpen(false);
    const previous = inboxReturn.current;
    if (!previous) return;
    setContactSearch(previous.search);
    setInboxFilter(previous.filter);
    window.requestAnimationFrame(() => {
      if (inboxRef.current) inboxRef.current.scrollTop = previous.top;
      inboxRef.current?.querySelector<HTMLButtonElement>('[data-conversation-id="' + selectedId + '"]')?.focus({preventScroll: true});
    });
  }
  backHandler.current = restoreInbox;
  useEffect(() => {
    if (!visible) return;
    function navigate(event: PopStateEvent) {
      const entry = event.state?.pacificaMessage;
      if (!entry) {backHandler.current(); return;}
      if (entry.scope !== workspaceId || entry.member !== memberId) return;
      const lead = leadSnapshot.current.find(item => item.id === entry.id);
      if (!lead) return;
      const reopened = entry.channel === "email" ? "email" : "sms";
      setContactSearch("");
      setInboxFilter(lead.doNotCall || lead.stage === "Closed" || (reopened === "sms" ? lead.smsOptOut : lead.emailOptOut) ? "closed" : "all");
      setChannel(reopened); setSelectedId(lead.id); setThreadOpen(true);
    }
    window.addEventListener("popstate", navigate);
    return () => window.removeEventListener("popstate", navigate);
  }, [visible, workspaceId, memberId]);
  // Last texts this person saw on this device, so the inbox opens with conversations while the live list loads.
  const cacheScope=memberId?JSON.stringify([workspaceId,memberId]):"";
  const [cached]=useState(()=>readViewCache<MessagesCache>("messages",cacheScope));
  const [smsMessages,setSmsMessages]=useState<SmsMessage[]>(()=>cached?.sms||[]);
  const [businessNumber,setBusinessNumber]=useState(()=>cached?.phone||"");
  const [emailStatus,setEmailStatus]=useState<EmailStatus>(()=>cached?.email||{configured:false,provider:"none",from:"",message:"Checking email provider…"});
  const [selectedId,setSelectedId]=useState<number|null>(initialLeadId??null);
  const [channel,setChannel]=useState<Channel>(initialChannel||"sms");
  const [smsConnection,setSmsConnection]=useState<"checking"|"ready"|"error">(()=>cached?.smsReady?"ready":"checking");
  const [smsSetupMessage,setSmsSetupMessage]=useState(()=>cached?.smsReady&&cached.smsMessage||"Checking SMS sending setup…");
  const [rankingNow,setRankingNow]=useState(()=>Date.now());
  const [contactSearch,setContactSearch]=useState("");
  const [inboxFilter,setInboxFilter]=useState(()=>{const lead=leads.find(item=>item.id===initialLeadId);return lead&&(lead.stage==="Closed"||lead.doNotCall||(initialChannel==="email"?lead.emailOptOut:lead.smsOptOut))?"closed":"all"});
  const previousTarget = useRef(navigationTarget);
  useEffect(() => {
    if (!navigationTarget || navigationTarget === previousTarget.current) return;
    const lead = leads.find(item => item.id === navigationTarget.leadId);
    if (!lead) return;
    previousTarget.current = navigationTarget;
    const nextChannel = navigationTarget.channel;
    const closed = lead.stage === "Closed" || lead.doNotCall || (nextChannel === "email" ? lead.emailOptOut : lead.smsOptOut);
    setInboxFilter(closed ? "closed" : "all");
    setContactSearch("");
    setSelectedId(lead.id);
    setChannel(nextChannel);
    setThreadOpen(true);
  }, [navigationTarget, leads]);
  const [threadOpen,setThreadOpen]=useState(Boolean(initialLeadId));
  const rememberInbox = useCallback((id: number) => {
    if (!threadOpen && window.matchMedia?.("(max-width: 760px)").matches) {
      const entry = {scope: workspaceId, member: memberId, id, channel};
      window.history.pushState({...window.history.state, pacificaMessage: entry}, "");
    }
    inboxReturn.current = {search: contactSearch, filter: inboxFilter, top: inboxRef.current?.scrollTop || 0};
  }, [threadOpen, workspaceId, memberId, channel, contactSearch, inboxFilter]);
  const deliveryTimers=useRef<number[]>([]);
  const mounted=useRef(false);
  const loadingMessages=useRef(false);
  const leadSnapshot=useRef(liveLeads);
  const patchLead=useRef(onPatch);
  const deferredSearch=useDeferredValue(contactSearch);
  const allSms=useMemo(()=>mergeConversationMessages(leads.flatMap(lead=>(lead.communications||[]).filter(message=>message.channel==="sms").map(message=>({...message,from:message.from||(message.direction==="inbound"?lead.phone:businessNumber),to:message.to||(message.direction==="inbound"?businessNumber:lead.phone)}))),smsMessages.map(message=>({...message,channel:"sms" as const,direction:/inbound/i.test(message.direction)?"inbound" as const:"outbound" as const,provider:"telnyx",providerId:message.id,errorCode:message.errorCode??undefined,failureReason:message.failureReason||undefined}))).map(message=>({...message,from:message.from||"",to:message.to||""})),[leads,smsMessages,businessNumber]);
  const smsByPhone=useMemo(()=>indexSmsByPhone(allSms),[allSms]);
  const stoppedPhones=useMemo(()=>stoppedSmsPhones(allSms),[allSms]);
  const inboxStatus=useMemo(()=>conversationInboxStatus(leads,channel,stoppedPhones),[leads,channel,stoppedPhones]);
  const emailByAddress=useMemo(()=>{const map=new Map<string,StoredCommunication[]>();for(const lead of leads){const key=lead.email?.toLowerCase();if(key)map.set(key,mergeConversationMessages(map.get(key)||[],(lead.communications||[]).filter(message=>message.channel==="email")))}return map},[leads]);
  const contactsById=useMemo(()=>new Map(leads.map(lead=>[lead.id,lead])),[leads]);
  const orderedLeads=useMemo(()=>rankMessageLeads(leads,allSms,channel,rankingNow),[leads,allSms,channel,rankingNow]);
  const latestMessages=useMemo(()=>{
    const latest=new Map<number,{body:string;sentAt:string;incoming:boolean}>();
    for(const lead of leads){
      const messages=channel==="sms"?(smsByPhone.get(digits(lead.phone))||[]):(emailByAddress.get(lead.email?.toLowerCase())||[]);
      const message=messages.reduce<(typeof messages)[number]|undefined>((last,item)=>!last||Date.parse(item.sentAt)>Date.parse(last.sentAt)?item:last,undefined);
      if(message)latest.set(lead.id,{body:message.body,sentAt:message.sentAt,incoming:/inbound/i.test(message.direction)});
    }
    return latest;
  },[leads,smsByPhone,emailByAddress,channel]);
  const visibleLeads=useMemo(()=>{
    const query=deferredSearch.trim().toLowerCase();
    return orderedLeads.filter(lead=>{
      const messages=channel==="sms"?(smsByPhone.get(digits(lead.phone))||[]):(emailByAddress.get(lead.email?.toLowerCase())||[]);
      if(inboxFilter==="review"&&lead.nurture?.phase!=="review")return false;
      if(!matchesConversationFilter(lead,channel,inboxFilter,Boolean(inboxStatus.get(lead.id)?.closed),messages))return false;
      return !query||[lead.name,lead.phone,lead.email,lead.city,lead.product,lead.source].some(value=>String(value||"").toLowerCase().includes(query));
    }).sort((a,b)=>Number(b.priorityOverride==="high")-Number(a.priorityOverride==="high")||(Date.parse(latestMessages.get(b.id)?.sentAt||"")||0)-(Date.parse(latestMessages.get(a.id)?.sentAt||"")||0));
  },[deferredSearch,orderedLeads,inboxFilter,latestMessages,smsByPhone,emailByAddress,channel,inboxStatus]);
  const listKey=`${channel}:${inboxFilter}:${deferredSearch}`;
  const [listWindow,setListWindow]=useState({key:"",size:60});
  const visibleCount=listWindow.key===listKey?listWindow.size:60;
  const [threadWindow,setThreadWindow]=useState({key:"",size:60});
  const selectedCandidate=visibleLeads.find(lead=>lead.id===selectedId);
  const selected=selectedCandidate||visibleLeads[0];
  const archive=useConversationHistory(selected?.id,channel,visible);
  const [toolsFor,setToolsFor] = useState("");
  const composerKey = JSON.stringify([workspaceId, selected?.id ?? null, channel]);
  const {subject, draft, attachments: mediaFiles, revision, loading, sendState, status, aiMode,
    setSubject, setDraft, setSendState, setStatus, setAiMode, beginRequest, endRequest,
    addAttachments, removeAttachment, clearSubmitted, submissionId} = useMessageComposer(composerKey);
  const [dictationActive,setDictationActive]=useState(false);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const caret = useRef({key: "", start: 0, end: 0});
  function insertDictation(text: string) {
    const el = editorRef.current;
    if (!el || !text) return;
    const start = caret.current.key === composerKey ? caret.current.start : draft.length;
    const end = caret.current.key === composerKey ? caret.current.end : start;
    const lead = draft.slice(0, start);
    const tail = draft.slice(end);
    const addition = (lead && !/\s$/.test(lead) && !/^[.,!?;:\s]/.test(text) ? " " : "") + text;
    setDraft(lead + addition + (tail && !/^[\s.,!?;:]/.test(tail) ? " " : "") + tail);
    window.requestAnimationFrame(() => {if(el.isConnected){el.focus(); el.setSelectionRange(start+addition.length,start+addition.length);}});
  }
  const [uploadState, setUploadState] = useState({key: "", busy: false});
  const onMediaBusyChange = useCallback((busy: boolean) => setUploadState({key: composerKey, busy}), [composerKey]);
  const mediaBusy = uploadState.key === composerKey && uploadState.busy;

  useEffect(()=>{leadSnapshot.current=liveLeads;patchLead.current=onPatch},[liveLeads,onPatch]);
  const load=useCallback(async()=>{
    if(loadingMessages.current||!mounted.current)return;
    loadingMessages.current=true;
    try {
    const [smsResult,emailResult,workspaceResult]=await Promise.allSettled([
      fetch("/api/phone/messages",{cache:"no-store",credentials:"same-origin"}).then(async response=>({response,data:await response.json() as {error?:string;phone?:string;messages?:SmsMessage[];sending?:{configured:boolean;message:string}}})),
      fetch("/api/email/messages",{cache:"no-store",credentials:"same-origin"}).then(async response=>({response,data:await response.json() as EmailStatus&{error?:string}})),
      loadWorkspaceSnapshot(workspaceId).then(data=>({response:{ok:true},data:data as {leads?:MessageLead[]}})),
    ]);
    if(!mounted.current)return;
    if(smsResult.status==="fulfilled"&&smsResult.value.response.ok){
      const incoming=smsResult.value.data.messages||[];setSmsMessages(old=>JSON.stringify(old)===JSON.stringify(incoming)?old:incoming);setBusinessNumber(smsResult.value.data.phone||"");setSmsConnection(smsResult.value.data.sending?.configured?"ready":"error");setSmsSetupMessage(smsResult.value.data.sending?.message||"SMS sending readiness could not be confirmed. Refresh to check again.");
      const stopped=stoppedSmsPhones(incoming);
      for(const lead of leadSnapshot.current){if(stopped.has(digits(lead.phone))&&!lead.smsOptOut)patchLead.current(lead.id,{smsOptOut:true,smsConsent:false,doNotCall:true,stage:"Closed",outcome:"Not interested",followUp:"",sourceDisposition:"Lost - Not Interested"})}
    }else {setSmsConnection("error");setSmsSetupMessage(smsResult.status==="fulfilled"?smsResult.value.data.error||"SMS connection unavailable":"Could not reach SMS. Refresh to try again.");}
    if(workspaceResult.status==="fulfilled"&&workspaceResult.value.response.ok){
      const localById=new Map(leadSnapshot.current.map(lead=>[lead.id,lead]));
      for(const remote of workspaceResult.value.data.leads||[]){
        const local=localById.get(remote.id);if(!local)continue;
        const merged=new Map(cleanCommunications(local.communications).map(message=>[message.providerId||message.id,message]));
        for(const message of cleanCommunications(remote.communications))merged.set(message.providerId||message.id,message);
        const communications=Array.from(merged.values()).sort((a,b)=>Date.parse(a.sentAt)-Date.parse(b.sentAt));
        if(JSON.stringify(communications)!==JSON.stringify(cleanCommunications(local.communications)))patchLead.current(local.id,{communications});
      }
    }
    if(cacheScope&&smsResult.status==="fulfilled"&&smsResult.value.response.ok){
      const data=smsResult.value.data;
      const sms=[...(data.messages||[])].sort((a,b)=>Date.parse(b.sentAt)-Date.parse(a.sentAt)).slice(0,cachedSmsLimit);
      const email=emailResult.status==="fulfilled"&&emailResult.value.response.ok?{configured:emailResult.value.data.configured,provider:emailResult.value.data.provider,from:emailResult.value.data.from,message:emailResult.value.data.message}:undefined;
      writeViewCache<MessagesCache>("messages",cacheScope,{sms,phone:data.phone||"",smsReady:Boolean(data.sending?.configured),smsMessage:data.sending?.message||"",email});
    }
    if(emailResult.status==="fulfilled"&&emailResult.value.response.ok)setEmailStatus(emailResult.value.data);
    else setEmailStatus({configured:false,provider:"none",from:"",message:emailResult.status==="rejected"?"Email provider check failed":emailResult.value.data.error||"Email provider not configured"});
    } finally {loadingMessages.current=false;}
  },[workspaceId,cacheScope]);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;deliveryTimers.current.forEach(window.clearTimeout);deliveryTimers.current=[]}},[]);
  // Visible: refresh every 30 s. Waiting in the background: load once, then every 2 minutes, so opening Messages shows current texts.
  useEffect(()=>{const initial=window.setTimeout(()=>void load(),0);const timer=window.setInterval(()=>void load(),visible?30000:120000);return()=>{window.clearTimeout(initial);window.clearInterval(timer)}},[load,visible]);
  useEffect(()=>{if(!visible)return;const timer=window.setInterval(()=>setRankingNow(Date.now()),30000);return()=>window.clearInterval(timer)},[visible]);

  const thread=useMemo(()=>{
    if(!selected)return [];
    const inline=channel==="sms"?(smsByPhone.get(digits(selected.phone))||[]):(emailByAddress.get(selected.email?.toLowerCase())||[]);
    return mergeConversationMessages(inline as StoredCommunication[],archive.messages);
  },[smsByPhone,emailByAddress,selected,channel,archive.messages]);
  const historySize = threadWindow.key === composerKey ? threadWindow.size : 60;
  const historyRows = thread.slice(-historySize);
  const reading = useThreadReading(composerKey, historyRows[0]?.id || "", historyRows.at(-1)?.id || "", threadOpen && visible);
  async function olderMessages() {
    reading.onScroll();
    setThreadWindow({key: composerKey, size: historySize + 60});
    await archive.loadMore();
  }
  function chooseChannel(next:Channel){if(selected)setSelectedId(selected.id);setChannel(next)}
  async function generate(lead=selected){
    if(!lead)throw new Error("Choose a contact first");
    const response=await fetch("/api/ai/message",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({lead,profile,channel,language:writingLanguage,messages:thread.slice(-10).map(message=>({direction:message.direction,body:message.body}))})});
    const data=await response.json() as {draft?:string;subject?:string;error?:string;mode?:"ai"|"smart-fallback";notice?:string};
    if(!response.ok||!data.draft)throw new Error(data.error||"AI could not draft a message");setAiMode(data.mode||"ai");if(data.notice)setStatus(data.notice);if(channel==="email")setSubject(data.subject||`Following up about your ${lead.product||"request"}`);return data.draft;
  }
  async function sendSms(lead:MessageLead,text:string,files:ComposerAttachment[]=mediaFiles){
    if(lead.smsOptOut)throw new Error("This contact replied STOP. SMS is blocked.");if(!hasContactPermission(lead,profile,"sms"))throw new Error("Document SMS consent before sending.");
    const optimistic:SmsMessage={id:`local:${crypto.randomUUID()}`,direction:"outbound-api",from:businessNumber,to:lead.phone,body:text,status:"sending",sentAt:new Date().toISOString()};
    setSmsMessages(old=>[...old,optimistic]);
    try{
      const response=await fetch("/api/phone/messages",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({to:lead.phone,body:text,mediaUrls:files.map(file=>file.url),permissionDocumented:lead.smsConsent===true,sendMode:"manual"})});const data=await response.json() as {message?:SmsMessage;error?:string};
      if(!response.ok||!data.message)throw new Error(data.error||"Text message could not be sent");
      setSmsMessages(old=>old.map(message=>message.id===optimistic.id?data.message!:message));onPatch(lead.id,{lastSmsAt:data.message.sentAt});deliveryTimers.current.forEach(window.clearTimeout);deliveryTimers.current=[2000,8000,20000].map(delay=>window.setTimeout(()=>void load(),delay));
    }catch(error){setSmsMessages(old=>old.map(message=>message.id===optimistic.id?{...message,status:"failed",failureReason:error instanceof Error?error.message:"Text message could not be sent"}:message));throw error}
  }
  async function sendEmail(lead:MessageLead,text:string){
    if(!lead.email)throw new Error("Add an email address to this contact first.");if(lead.emailOptOut)throw new Error("This contact is unsubscribed from email.");if(!hasContactPermission(lead,profile,"email"))throw new Error("Document email permission before sending.");if(!profile.businessAddress)throw new Error("Add the business mailing address under Owner Settings before sending commercial email.");
    const sentText=emailWithComplianceFooter(text,profile);const response=await fetch("/api/email/messages",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({to:lead.email,subject,text:sentText,attachments:mediaFiles.map(file=>({path:file.url,filename:file.name,contentType:file.type})),fromName:profile.businessName||profile.agentName,replyTo:profile.replyToEmail,leadId:lead.id,permissionDocumented:lead.emailConsent===true,idempotencyKey:`manual:${workspaceId}:${lead.id}:${submissionId()}`})});const data=await response.json() as {message?:{id:string;provider:string;status:string;sentAt:string;attachments?:MessageAttachment[]};error?:string};if(!response.ok||!data.message)throw new Error(data.error||"Email could not be sent");const communication:StoredCommunication={id:crypto.randomUUID(),channel:"email",direction:"outbound",subject,body:sentText,status:data.message.status,sentAt:data.message.sentAt,provider:data.message.provider,attachments:data.message.attachments,providerId:data.message.id};onPatch(lead.id,{lastEmailAt:data.message.sentAt,communications:appendCommunication(lead.communications,communication)});
  }
  async function generateSelected(){if(!selected||blocksAiText(selected)||!beginRequest())return;setSelectedId(selected.id);try{setDraft(await generate());setStatus(`${channel==="email"?"Email":"Text"} draft ready for review`)}catch(error){if(writingLanguage!=="en"){setStatus(error instanceof Error?error.message:"Draft unavailable")}else if(selected){const fallback=browserDraft(selected,profile,channel);setDraft(fallback.body);setSubject(fallback.subject);setAiMode("smart-fallback");setStatus(`Pacifica created a safe local draft. ${error instanceof Error?error.message:""}`)}else setStatus("Choose a contact first")}finally{endRequest()}}
  async function sendSelected(){if(!selected||!beginRequest())return;setSelectedId(selected.id);setSendState("sending");setStatus(`Sending ${channel==="email"?"email":"text"} to ${selected.name}…`);try{const expired=mediaFiles.find(file=>file.expiresAt<=Date.now());if(expired)throw new Error(expired.name+" has expired. Remove it and attach it again.");if(selected.doNotCall)throw new Error("This contact is marked DNC. Outreach is blocked.");if(channel==="sms")await sendSms(selected,draft);else await sendEmail(selected,draft);clearSubmitted(revision);setSendState("sent");setStatus(channel==="email"?`Email submitted for ${selected.name}`:`Text submitted for ${selected.name}; awaiting delivery`);window.setTimeout(()=>setSendState("idle"),2600)}catch(error){setSendState("error");setStatus(error instanceof Error?error.message:"Send failed")}finally{endRequest()}}

  const optedOut=selected?inboxStatus.get(selected.id)?.optedOut:false;
  const consent=hasContactPermission(selected,profile,channel);
  const reactionDisabledReason=optedOut?"This contact opted out. Texting is blocked.":selected?.doNotCall?"This contact is marked DNC.":!consent?"Document SMS consent before sending.":smsConnection!=="ready"?"SMS connection is not ready.":loading?"A message is being prepared or sent.":"";
  const reactionSender=useRef<SendMessageReaction>(async()=>{});
  useEffect(()=>{reactionSender.current=async(message,emoji)=>{
    if(!selected||channel!=="sms"||message.direction!=="inbound")throw Error("Open the text conversation before reacting.");
    if(reactionDisabledReason)throw Error(reactionDisabledReason);if(!beginRequest())throw Error("Wait for the current message to finish.");
    try{await sendSms(selected,smsReactionBody(message,emoji),[]);setStatus("Reaction submitted as a text reply")}finally{endRequest()}
  }});
  const sendReaction=useCallback<SendMessageReaction>((message,emoji)=>reactionSender.current(message,emoji),[]);
  const conversationButtons=useMemo(()=>visibleLeads.slice(0,visibleCount).map(lead=>{const priority=messagePriority(lead,smsByPhone.get(digits(lead.phone))||[],channel,rankingNow);const latest=latestMessages.get(lead.id);return <button key={lead.id} data-conversation-id={lead.id} aria-current={selected?.id===lead.id?"true":undefined} className={selected?.id===lead.id?"active":""} title={priority.detail} {...openOnPress(()=>{rememberInbox(lead.id);setSelectedId(lead.id);setThreadOpen(true)})}><i>{lead.name.split(" ").map(value=>value[0]).slice(0,2).join("")}</i><span><b>{lead.name}</b><small>{latest?.body||(channel==="email"?lead.email||"No email":lead.phone)}</small><small className="conversation-status">{aiTextLockReason(lead)?`${aiTextLockReason(lead)} · AI off`:latest?"":t(priority.label.charAt(0)+priority.label.slice(1).toLowerCase())}</small></span><time dateTime={latest?.sentAt}>{latest?new Date(latest.sentAt).toLocaleDateString(undefined,{month:"short",day:"numeric"}):""}</time></button>}),[visibleLeads,visibleCount,smsByPhone,channel,rankingNow,latestMessages,selected?.id,rememberInbox]);
  const inboxTools=<div className={wideInbox?"inbox-desktop-tools":"inbox-bottom-controls"}><label className="message-contact-search"><Icon name="search"/><input type="search" value={contactSearch} onChange={event=>setContactSearch(event.target.value)} placeholder={t("Search clients")} aria-label="Search clients"/>{contactSearch&&<button type="button" aria-label="Clear client search" onClick={()=>setContactSearch("")}><Icon name="close" size={18}/></button>}</label><button className="inbox-compose" type="button" aria-label={t("New message")} title={t("New message")} onClick={()=>setOverlay("compose")}><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M13 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-7M14 5l4 4M10 16l4-1 7-8a2.7 2.7 0 0 0-4-4l-7 8z"/></svg></button></div>;
  return <div ref={scrollRoot} className={`messages-center channel-${channel}`} data-thread-open={threadOpen}>
    <header className="messages-heading"><h1>{t("Messages")}</h1></header>
    <div className={`messages-layout ${threadOpen?"thread-open":"inbox-open"}`} data-sms={smsConnection} role="tabpanel" id="message-channel-panel" aria-labelledby={`message-tab-${channel}`}><aside ref={inboxRef} className="message-contacts">{wideInbox&&inboxTools}<header><div className="inbox-filters" role="group" aria-label="Filter conversations">{[["all",channel==="email"?"All mail":"All"],["review","Needs review"],["replies",channel==="sms"?"Reply":"Replies"],["sent","Sent"],["closed","Closed"]].map(([value,label])=><button key={value} type="button" aria-pressed={inboxFilter===value} title={value==="replies"&&channel==="sms"?"Contacts you marked Interested":undefined} onClick={()=>setInboxFilter(value)}>{t(label)}</button>)}</div></header>{!contactSearch && inboxFilter==="all" && prefs.pins.some(id=>contactsById.has(id)) && <nav className="conversation-pins" aria-label={t("Pinned conversations")}>{prefs.pins.map(id=>{
      const lead=contactsById.get(id);
      return lead && <button type="button" key={id} onClick={()=>openRecipient(lead)} aria-label={lead.name}><i aria-hidden="true">{lead.name.trim().split(/\s+/).slice(0,2).map(word=>word[0]).join("")}</i><small>{lead.name.split(" ")[0]}</small></button>
    })}</nav>}{conversationButtons}{visibleLeads.length>visibleCount&&<button className="load-more" onClick={()=>setListWindow({key:listKey,size:visibleCount+60})}>Show more conversations ({visibleLeads.length-visibleCount})</button>}{!visibleLeads.length&&<p>{t(channel==="sms"&&inboxFilter==="replies"?"Mark a contact Interested to see them here.":"No matching clients")}</p>}{!wideInbox&&inboxTools}</aside>
      <section className="message-thread" data-writing-scope={JSON.stringify([memberId,composerKey])} data-wallpaper={prefs.wallpaper} data-blur={prefs.blur} onFocusCapture={()=>{if(selected)setSelectedId(selected.id)}}>{selected?<><span className="wallpaper-backdrop" aria-hidden="true"/><header><button type="button" className="message-back" onClick={backToInbox}><Icon name="back"/>{t("Inbox")}</button><button type="button" className="thread-contact" onClick={()=>onOpenContact(selected.id)} aria-label={`Open contact details for ${selected.name}`}><span className="thread-initials" aria-hidden="true">{selected.name.trim().split(/\s+/).slice(0,2).map(word=>word[0]).join("")}</span><b>{selected.name}</b><small>{selected.product} · {channel==="email"?selected.email||"No email":selected.phone}</small></button><div className="channel-tabs compact-channel-tabs thread-channel-switch" role="tablist" aria-label="Communication channel" onKeyDown={event=>{if(!["ArrowLeft","ArrowRight","Home","End"].includes(event.key))return;event.preventDefault();const next=event.key==="Home"?"sms":event.key==="End"?"email":channel==="sms"?"email":"sms";chooseChannel(next);document.getElementById(`message-tab-${next}`)?.focus()}}><button type="button" id="message-tab-sms" role="tab" title={businessNumber||"SMS"} aria-controls="message-channel-panel" tabIndex={channel==="sms"?0:-1} aria-selected={channel==="sms"} className={channel==="sms"?"active":""} onClick={()=>chooseChannel("sms")}><b>{t("Text")}</b></button><button type="button" id="message-tab-email" role="tab" title={emailStatus.from||"Email"} aria-controls="message-channel-panel" tabIndex={channel==="email"?0:-1} aria-selected={channel==="email"} className={channel==="email"?"active":""} onClick={()=>chooseChannel("email")}><b>{t("Email")}</b></button></div><div className="thread-contact-actions"><button type="button" aria-pressed={prefs.pins.includes(selected.id)} onClick={()=>togglePin(selected.id)}>{t(prefs.pins.includes(selected.id)?"Unpin":"Pin")}</button><button type="button" onClick={()=>setOverlay("wallpaper")}>{t("Wallpaper")}</button><button type="button" onClick={()=>onPatch(selected.id,{backupReplyDisabled:!selected.backupReplyDisabled})}>{selected.backupReplyDisabled?"Allow backup replies":"Never auto-reply"}</button><button type="button" disabled={selected.stage==="Closed"} onClick={()=>onCloseLead(selected.id)}>{selected.stage==="Closed"?"Lead closed":"Close lead"}</button></div><details className="thread-mobile-actions"><summary aria-label="Conversation actions"><Icon name="more"/></summary><div><button type="button" aria-pressed={prefs.pins.includes(selected.id)} onClick={()=>togglePin(selected.id)}>{t(prefs.pins.includes(selected.id)?"Unpin":"Pin")}</button><button type="button" onClick={event=>{event.currentTarget.closest("details")?.removeAttribute("open");setOverlay("wallpaper")}}>{t("Wallpaper")}</button><button type="button" onClick={()=>onPatch(selected.id,{backupReplyDisabled:!selected.backupReplyDisabled})}>{selected.backupReplyDisabled?"Allow backup replies":"Never auto-reply"}</button><button type="button" onClick={()=>onOpenContact(selected.id)}>Contact info</button><button type="button" disabled={selected.stage==="Closed"} onClick={()=>onCloseLead(selected.id)}>{selected.stage==="Closed"?"Lead closed":"Close lead"}</button></div></details></header>{selected.nurture?.summary&&<aside className="nurture-summary"><b>{selected.nurture.phase==="snoozed"?"Follow-up saved":selected.nurture.phase==="interested"?"Interested":"AI review"}</b><p>{selected.nurture.summary}</p><small>{selected.nurture.nextAction}{selected.nurture.resumeAt?` · ${new Date(selected.nurture.resumeAt).toLocaleDateString()}`:""}</small></aside>}{visible&&<ReplyInterestPrompt key={composerKey} lead={selected} messages={thread} channel={channel} onPatch={onPatch}/>}<div className="message-history" ref={reading.historyRef} onScroll={reading.onScroll}>{archive.error&&<button className="load-older" onClick={()=>void archive.refresh()}>{archive.error} Retry</button>}{archive.notice&&<p role="status">{archive.notice}</p>}{archive.loading&&<p role="status">Loading saved history…</p>}{(archive.hasMore||thread.length>(threadWindow.key===composerKey?threadWindow.size:60))&&<button className="load-older" disabled={archive.loading} onClick={()=>void olderMessages()}>Show older messages</button>}{historyRows.map(message=><ConversationMessage key={`${composerKey}:${message.id}`} active={visible} reactionDisabledReason={reactionDisabledReason} onReact={sendReaction} message={message} channel={channel} name={selected.name} email={selected.email} agentName={profile.agentName} sender={emailStatus.from}/>)}{!thread.length&&<div className="empty-thread"><b>No {channel} conversation</b></div>}</div>{reading.hasNew&&<button type="button" className="conversation-latest" onClick={reading.bottom}>{t("New messages")} <Icon name="arrowDown" size={14} inline/></button>}<footer className="thread-composer" data-tools-open={toolsFor===composerKey}><button type="button" className="writing-tools-toggle" aria-label={t("Writing tools")} aria-expanded={toolsFor===composerKey} onClick={()=>setToolsFor(toolsFor===composerKey?"":composerKey)}><Icon name="edit"/></button>{channel==="email"&&!emailStatus.configured&&<p className="email-setup-note" role="status">Email isn’t ready. {developerTools&&<>{emailStatus.message} </>}Check your email account in Settings → Plugins → Manage.</p>}{channel==="sms"&&smsConnection==="error"&&!optedOut&&<p className="email-setup-note sms-setup-note" role="status">{serviceNotice(smsSetupMessage,developerTools,"Texting isn’t ready. Check your phone settings.")}</p>}{channel==="sms"&&blocksAiText(selected)&&!optedOut&&<p className="personal-text-note">AI texting is off for this lead. You can write and send a personal text here.</p>}{optedOut&&<p className="personal-text-note">This contact opted out. Texting is blocked.</p>}<MessageTemplateVault channel={channel} lead={selected} profile={profile} subject={subject} body={draft} disabled={loading} onUse={(nextSubject,nextBody)=>{setSelectedId(selected.id);setSubject(nextSubject);setDraft(nextBody);setAiMode("template");setStatus(`Template personalized for ${selected.name}`)}} onProfileChange={onProfileChange}/>{aiMode&&<div className={`message-ai-mode ${aiMode}`}><b>{aiMode==="ai"?"Cove draft":aiMode==="template"?"Personalized template":developerTools?"Pacifica Smart Fallback":"Suggested draft"}</b><span>Filled using this contact’s name, product, city, and your workspace details</span></div>}{channel==="email"&&<input className="email-subject-input" aria-label="Email subject" disabled={loading} value={subject} onChange={event=>setSubject(event.target.value)} placeholder="Email subject"/>}<textarea ref={editorRef} onSelect={event=>{const el=event.currentTarget;caret.current={key:composerKey,start:el.selectionStart,end:el.selectionEnd}}} lang={writingLanguage} data-part="message-body" aria-label="Message body" value={draft} spellCheck={true} autoCorrect="on" autoCapitalize="sentences" inputMode="text" onChange={event=>{setDraft(event.target.value);if(sendState!=="idle"){setSendState("idle");setStatus("")}}} placeholder={optedOut?"This channel is blocked":t("Write a message…")} disabled={loading||Boolean(optedOut)}/>{!optedOut&&!selected.doNotCall&&!consent&&<p className="message-permission-note"><button type="button" onClick={()=>onOpenContact(selected.id)}>Review contact permissions</button></p>}<MessageAttachmentBridge key={composerKey} channel={channel} attachments={mediaFiles} onAdd={addAttachments} onRemove={removeAttachment} onInterrupted={setStatus} onBusyChange={onMediaBusyChange} active={visible} disabled={loading||Boolean(optedOut)||Boolean(selected.doNotCall)||dictationActive}/><div className="composer-actions">{channel==="sms"&&draft.trim()&&<small className="sms-segment-preview">{(()=>{const preview=smsSegments(draft);return `${preview.segments} SMS segment${preview.segments===1?"":"s"} · ${preview.encoding}`})()}</small>}{visible&&<VoiceDictation key={composerKey} disabled={loading||mediaBusy||Boolean(optedOut)} onActiveChange={setDictationActive} onText={insertDictation}/>}<span className={`send-feedback ${sendState} ${status?"has-feedback":""}`} role="status" aria-live="polite">{sendState==="sending"?"Sending securely…":sendState==="sent"?<><Icon name="check" size={16} inline/> Submitted</>:serviceNotice(status,developerTools,aiMode==="smart-fallback"&&sendState!=="error"?"Cove couldn’t write this message. Review the suggested draft.":"Couldn’t complete that request. Please try again.")}</span><button className="draft-ai-action" onClick={()=>void generateSelected()} disabled={loading||Boolean(optedOut)||blocksAiText(selected)}>{loading&&sendState!=="sending"?"Preparing draft…":t("Draft with AI")}</button><button className={`send-message ${sendState}`} title={!consent?"Document permission to enable sending":""} onClick={()=>void sendSelected()} disabled={loading||mediaBusy||(channel==="sms"&&smsConnection!=="ready")||(!draft.trim()&&!mediaFiles.length)||!consent||Boolean(optedOut)||selected.doNotCall||(channel==="email"&&(!emailStatus.configured||!subject.trim()||!selected.email||!profile.businessAddress))}><span>{sendState==="sending"?"Sending…":sendState==="sent"?<><Icon name="check" size={16} inline/> Submitted</>:t("Send")}</span><Icon name={sendState==="sent"?"check":"sendUp"}/></button></div></footer></>:<div className="empty-thread"><b>{t("No contact selected")}</b></div>}</section></div>
    {visible && overlay==="compose" && <RecipientPicker leads={leads} channel={channel} onChoose={openRecipient} onClose={()=>setOverlay(null)}/>}
    {visible && overlay==="wallpaper" && <WallpaperPicker value={prefs} onClose={()=>setOverlay(null)} onSave={next=>{saveAppearance(next);setOverlay(null)}}/>}
  </div>;
}

const ConversationMessage=memo(function ConversationMessage({message,channel,name,email,agentName,sender,reactionDisabledReason,onReact,active}:{active:boolean;reactionDisabledReason:string;onReact:SendMessageReaction;message:StoredCommunication;channel:Channel;name:string;email:string;agentName:string;sender:string}){return <article data-message-id={message.id} className={message.direction==="inbound"||/inbound/i.test(message.direction)?"incoming":"outgoing"}>{channel==="email"&&<div className="email-message-header"><b>{message.direction==="inbound"?name:agentName||"You"}</b><span>{message.from|| (message.direction==="inbound"?email:sender)}</span></div>}{message.subject&&<b className="message-subject">{message.subject}</b>}<p>{message.body}</p><MessageMedia active={active} messageId={message.id} mediaCount={"mediaCount" in message?message.mediaCount:0} attachments={message.attachments}/><small><time dateTime={message.sentAt}>{new Date(message.sentAt).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}</time> · {message.channel==="sms"?smsDeliveryLabel(message.status):message.status}</small>{(message.status==="failed"||message.status==="undelivered"||message.failureReason)&&<p className="message-failure">{message.channel==="sms"?smsFailureMessage(message.errorCode??message.failureReason?.match(/\b[1-9]\d{4}\b/)?.[0]):message.failureReason||"Pacifica CRM: This email could not be delivered. Check the email address before trying again."}</p>}{channel==="sms"&&message.direction==="inbound"&&<MessageReactions message={message} disabledReason={reactionDisabledReason} onReact={onReact}/>}</article>});
