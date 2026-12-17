"use client";
import {useEffect,useRef,useState} from "react";
import {offerCopy,type InboundLanguage,type InboundOffer} from "../lib/inbound";
import styles from "./inbound.module.css";

function send(slug:string,language:InboundLanguage,event:"view"|"call"|"text"){
  try{void fetch("/api/inbound",{method:"POST",keepalive:true,headers:{"Content-Type":"application/json"},body:JSON.stringify({slug,lang:language,event})}).catch(()=>undefined)}catch{/* counting is best effort */}
}

/** Call and Text buttons. A tap is counted (no personal data) before the phone app opens. */
export function InboundActions({slug,language,call,text}:{slug:string;language:InboundLanguage;call:{href:string;label:string;number:string}|null;text:{href:string;label:string}|null}){
  if(!call&&!text)return null;
  return <div className={styles.actions}>
    {call&&<a className={styles.primary} href={call.href} onClick={()=>send(slug,language,"call")}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.6 3.8l2.7-.3 1.4 4-1.9 1.4a11 11 0 005.3 5.3l1.4-1.9 4 1.4-.3 2.7A2 2 0 0117.3 18 14.3 14.3 0 014.9 5.6a2 2 0 011.7-1.8z"/></svg><span>{call.label}<small>{call.number}</small></span></a>}
    {text&&<a className={styles.secondary} href={text.href} onClick={()=>send(slug,language,"text")}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5h16v10H9l-4 3.5v-3.5H4z"/></svg><span>{text.label}</span></a>}
  </div>;
}

export default function InboundForm({slug,offer,language,business,textReady}:{slug:string;offer:InboundOffer;language:InboundLanguage;business:string;textReady:boolean}){
  const copy=offerCopy[offer][language],label=copy.labels;
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[done,setDone]=useState(false),[textOk,setTextOk]=useState(false);
  const viewed=useRef(false),thanks=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{if(viewed.current)return;viewed.current=true;send(slug,language,"view")},[slug,language]);
  useEffect(()=>{if(done)thanks.current?.focus()},[done]);
  async function submit(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();if(busy)return;setBusy(true);setError("");
    const form=new FormData(event.currentTarget),values=Object.fromEntries(form.entries()),query=new URLSearchParams(location.search);
    try{
      const response=await fetch("/api/inbound",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({
        ...values,slug,lang:language,event:"request",permission:form.get("permission")==="on",textOk:form.get("textOk")==="on",
        referrer:document.referrer,utm:{source:query.get("utm_source")||"",medium:query.get("utm_medium")||"",campaign:query.get("utm_campaign")||""},
      })});
      const data=await response.json().catch(()=>({}));
      if(!response.ok)throw Error(data.error||"");
      setDone(true);
    }catch(e){setError(e instanceof Error&&e.message?e.message:language==="es"?"No se pudo enviar. Inténtalo otra vez o llámanos.":"Could not send. Please try again or call us.")}
    finally{setBusy(false)}
  }
  if(done)return <section className={styles.card} aria-live="polite"><div className={styles.done}><svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="21"/><path d="M15 24.5l6 6L33 18"/></svg><h2 ref={thanks} tabIndex={-1}>{copy.thanksTitle}</h2><p>{copy.thanks}</p></div></section>;
  const optional=<small>{label.optional}</small>;
  return <section className={styles.card} aria-labelledby="inbound-form-title">
    <h2 id="inbound-form-title">{copy.formTitle}</h2>
    <p className={styles.note}>{copy.formNote}</p>
    <form onSubmit={submit} noValidate={false}>
      <fieldset disabled={busy} className={styles.fields}>
        <label className={styles.wide}>{label.reason}<select name="reason" defaultValue={copy.reasons[0]}>{copy.reasons.map(reason=><option key={reason}>{reason}</option>)}</select></label>
        <label className={styles.wide}>{label.name}<input name="name" autoComplete="name" required maxLength={100}/></label>
        <label>{label.phone}<input name="phone" type="tel" inputMode="tel" autoComplete="tel" required maxLength={20}/></label>
        <label>{label.zip}<input name="zip" inputMode="numeric" autoComplete="postal-code" pattern="[0-9]{5}" required maxLength={5}/></label>
        <label className={styles.wide}><span>{label.email} {optional}</span><input name="email" type="email" autoComplete="email" maxLength={180}/></label>
        <label><span>{label.carrier} {optional}</span><input name="carrier" maxLength={80}/></label>
        <label><span>{label.renewalDate} {optional}</span><input name="renewalDate" type="date"/></label>
        <fieldset className={`${styles.choice} ${styles.wide}`}><legend>{label.language}</legend>
          <label><input type="radio" name="language" value="en" defaultChecked={language==="en"}/>English</label>
          <label><input type="radio" name="language" value="es" defaultChecked={language==="es"}/>Español</label>
        </fieldset>
        <label>{label.contactBy}<select name="contactBy" defaultValue={copy.contactBy[0]}>{copy.contactBy.filter((_,index)=>index!==1||textOk).map(option=><option key={option}>{option}</option>)}</select></label>
        <label><span>{label.heardAbout} {optional}</span><select name="heardAbout" defaultValue=""><option value="">—</option>{copy.heardAbout.map(option=><option key={option}>{option}</option>)}</select></label>
        <label className={styles.wide}><span>{label.details} {optional}</span><textarea name="details" rows={3} maxLength={1200}/></label>
        <label className={styles.trap} aria-hidden="true">Website<input name="website" tabIndex={-1} autoComplete="off"/></label>
        <label className={`${styles.consent} ${styles.wide}`}><input type="checkbox" name="permission" required/><span>{copy.consent(business)}</span></label>
        {textReady&&<label className={`${styles.consent} ${styles.wide}`}><input type="checkbox" name="textOk" checked={textOk} onChange={event=>setTextOk(event.target.checked)}/><span>{copy.textConsent(business)}</span></label>}
        {error&&<p role="alert" className={`${styles.error} ${styles.wide}`}>{error}</p>}
        <button type="submit" className={`${styles.submit} ${styles.wide}`}>{busy?copy.sending:copy.submit}</button>
        <p className={`${styles.fine} ${styles.wide}`}>{copy.fine}</p>
      </fieldset>
    </form>
  </section>;
}
