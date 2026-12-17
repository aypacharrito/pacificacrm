import type {Metadata} from "next";
import {notFound} from "next/navigation";
import {offerCopy,type InboundLanguage,type PublicInboundPage} from "../lib/inbound";
import {readPublicPage} from "../lib/inbound-store";
import {phoneAssignmentForWorkspace} from "../lib/phone-assignments";
import InboundForm,{InboundActions} from "./InboundForm";
import styles from "./inbound.module.css";

/** The live number (and whether it can text) comes from the phone assignment, so the page follows a number change or 10DLC approval. */
async function livePage(slug:string){
  const page=await readPublicPage(slug);
  if(!page||!page.enabled)return null;
  const assignment=await phoneAssignmentForWorkspace(page.workspaceId).catch(()=>null);
  return {...page,phone:assignment?.phoneNumber||page.phone,textReady:assignment?assignment.smsStatus==="registered":page.textReady} satisfies PublicInboundPage;
}

export async function inboundMetadata(slug:string,language:InboundLanguage):Promise<Metadata>{
  const page=await readPublicPage(slug);
  if(!page||!page.enabled)return {title:"Page not found",robots:{index:false}};
  const copy=offerCopy[page.offer][language];
  return {
    title:`${copy.title} | ${page.business}`,description:copy.lead,
    alternates:{canonical:language==="es"?`/go/${page.slug}/es`:`/go/${page.slug}`,languages:{en:`/go/${page.slug}`,es:`/go/${page.slug}/es`}},
    openGraph:{title:copy.headline,description:copy.lead,locale:language==="es"?"es_US":"en_US"},
  };
}

export function displayPhone(phone:string){
  const d=phone.replace(/\D/g,"").replace(/^1(?=\d{10}$)/,"");
  return d.length===10?`(${d.slice(0,3)}) ${d.slice(3,6)}-${d.slice(6)}`:phone;
}

export default async function InboundLanding({slug,language}:{slug:string;language:InboundLanguage}){
  const page=await livePage(slug);
  if(!page)notFound();
  const copy=offerCopy[page.offer][language],e164=page.phone?`+1${page.phone.replace(/\D/g,"").slice(-10)}`:"";
  const smsBody=language==="es"?`${copy.keyword} - Quiero una revisión de mi seguro de auto`:`${copy.keyword} - I'd like an auto renewal review`;
  const schema={"@context":"https://schema.org","@type":"InsuranceAgency",name:page.business,...(e164?{telephone:e164}:{}),areaServed:"CA",knowsLanguage:["en","es"]};
  return <div className={styles.page} lang={language}>
    <script type="application/ld+json" dangerouslySetInnerHTML={{__html:JSON.stringify(schema).replace(/</g,"\\u003c")}}/>
    <header className={styles.bar}>
      <span className={styles.agency}>{page.business}</span>
      <a className={styles.switch} href={language==="es"?`/go/${page.slug}`:`/go/${page.slug}/es`} hrefLang={language==="es"?"en":"es"} lang={language==="es"?"en":"es"}>{copy.switchLabel}</a>
    </header>
    <main className={styles.main}>
      <section className={styles.hero}>
        <span className={styles.eyebrow}>{copy.title}</span>
        <h1>{copy.headline}</h1>
        <p className={styles.lead}>{copy.lead}</p>
        <ul className={styles.points}>{copy.points.map(point=><li key={point}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 10.5l3.2 3.2L15 7"/></svg>{point}</li>)}</ul>
        <InboundActions slug={page.slug} language={language} call={e164?{href:`tel:${e164}`,label:copy.call,number:displayPhone(page.phone)}:null} text={e164&&page.textReady?{href:`sms:${e164}?&body=${encodeURIComponent(smsBody)}`,label:copy.text}:null}/>
        <p className={styles.promise}>{copy.promise}</p>
      </section>
      <InboundForm slug={page.slug} offer={page.offer} language={language} business={page.business} textReady={page.textReady}/>
    </main>
    <footer className={styles.footer}>
      <span>{page.business} · {copy.license} {page.licenseNumber}</span>
      <span>{language==="es"?"Usamos tus datos solo para responder a tu solicitud. No los vendemos.":"We use your details only to answer your request. We don't sell them."}</span>
    </footer>
  </div>;
}
