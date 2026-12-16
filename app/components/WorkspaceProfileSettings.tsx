"use client";

import {useState} from "react";
import {COVE_INSTRUCTIONS_MAX, type WorkspaceProfile} from "../lib/workspace-profile";
import WorkspaceGallery, {type PreviewType} from "./WorkspaceGallery";
import {industryLabels} from "../lib/business-context";

function ListInput({values,onChange,placeholder}:{values:string[];onChange:(values:string[])=>void;placeholder:string}){
  const [draft,setDraft]=useState<string|null>(null);
  return <input value={draft??values.join(", ")} placeholder={placeholder} onFocus={event=>setDraft(event.target.value)} onChange={event=>{setDraft(event.target.value);onChange(event.target.value.split(",").map(value=>value.trim()).filter(Boolean))}} onBlur={()=>setDraft(null)}/>;
}

export default function WorkspaceProfileSettings({profile,onChange,onPreview}:{onPreview?:(type:PreviewType)=>void;profile:WorkspaceProfile;onChange:(profile:WorkspaceProfile)=>void}){
  function update(patch:Partial<WorkspaceProfile>){onChange({...profile,...patch})}
  return <section className="workspace-profile-settings">
    <header><div><span>{profile.businessTypeLabel||industryLabels[profile.industry]}</span><h2>{profile.businessName||"Account profile"}</h2></div></header>

    {onPreview&&<WorkspaceGallery select={onPreview}/>}
    <div className="workspace-profile-fields">
      <label>Industry<select value={profile.industry} onChange={event=>{const industry=event.target.value as WorkspaceProfile["industry"];update({industry,businessTypeLabel:industryLabels[industry],mode:industry==="insurance"?"insurance":"sales"})}}>{Object.entries(industryLabels).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
      <label>Representative name<input value={profile.agentName} onChange={event=>update({agentName:event.target.value})} placeholder="David"/></label>
      <label>Customer callback number<input value={profile.callbackNumber} onChange={event=>update({callbackNumber:event.target.value})} placeholder="(818) 555-0123"/></label>
      <label>Email reply-to address<input type="email" value={profile.replyToEmail} onChange={event=>update({replyToEmail:event.target.value})} placeholder="sales@yourbusiness.com"/></label>
      <label>Email signature<input value={profile.emailSignature} onChange={event=>update({emailSignature:event.target.value})} placeholder="David · Your Business"/></label>
      <label className="wide-field">Business mailing address<input value={profile.businessAddress} onChange={event=>update({businessAddress:event.target.value})} placeholder="Required footer address for commercial email"/></label>
      <label>Sales team members<ListInput values={profile.teamMembers||[]} onChange={values=>update({teamMembers:values})} placeholder="Alejandro, David, Maria"/></label>
      <label>Automation timezone<select value={profile.automationTimezone} onChange={event=>update({automationTimezone:event.target.value})}><option value="America/Los_Angeles">Pacific</option><option value="America/Denver">Mountain</option><option value="America/Chicago">Central</option><option value="America/New_York">Eastern</option></select></label>
      <label className="wide-field cove-instructions">Standing instructions for Cove<textarea rows={10} maxLength={COVE_INSTRUCTIONS_MAX} value={profile.customAiInstructions} onChange={event=>update({customAiInstructions:event.target.value})} placeholder="How Cove should work for you: tone, what to check before sending, what never to do."/><small>{profile.customAiInstructions.length.toLocaleString()} of {COVE_INSTRUCTIONS_MAX.toLocaleString()} characters</small></label>
      <label>Max automatic outreach / lead / day<input type="number" min="1" max="3" value={profile.maxAutomatedTouchesPerLeadPerDay} onChange={event=>update({maxAutomatedTouchesPerLeadPerDay:Math.min(3,Math.max(1,Number(event.target.value)||1))})}/></label>
    </div>

    <section className="lead-form-permissions" aria-label="Lead-form permissions"><h3>Lead-form permissions</h3><div className="workspace-profile-fields"><label>Sources with SMS consent<ListInput values={profile.smsConsentSources||[]} onChange={values=>update({smsConsentSources:values,smsConsentPolicyVersion:1})} placeholder="SmartFinancial, Website"/></label><label>Sources with email permission<ListInput values={profile.emailConsentSources||[]} onChange={values=>update({emailConsentSources:values})} placeholder="SmartFinancial, Website"/></label></div></section>

    <label className="server-automation-toggle"><input type="checkbox" checked={profile.aiPersonalizationEnabled} onChange={event=>update({aiPersonalizationEnabled:event.target.checked})}/><span><b>Personalize automatic follow-ups</b><small>Uses your business profile and each contact&apos;s details.</small></span></label>
    <label className="server-automation-toggle"><input type="checkbox" checked={profile.serverAutomationEnabled} onChange={event=>update({serverAutomationEnabled:event.target.checked})}/><span><b>Background follow-ups</b><small>Runs your saved outreach sequences while Pacifica is closed.</small></span></label>




    <div className="workspace-safety-toggles"><label><input type="checkbox" checked={profile.callRecordingEnabled} onChange={event=>update({callRecordingEnabled:event.target.checked,callAiSummaryEnabled:event.target.checked?profile.callAiSummaryEnabled:false})}/><span><b>Record every call</b><small>Starts when the call connects, with a beep. Tell callers the call is recorded: California requires their consent.</small></span></label><label><input type="checkbox" checked={profile.callAiSummaryEnabled} disabled={!profile.callRecordingEnabled} onChange={event=>update({callAiSummaryEnabled:event.target.checked})}/><span><b>AI transcript and call summary</b><small>Emails you a review after each recorded call.</small></span></label></div>
  </section>;
}
