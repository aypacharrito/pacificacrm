import {after} from "next/server";
import {applyInboundRequest,cleanInboundRequest,pageEvents,webAttribution,type InboundLanguage,type PageEvent} from "../../lib/inbound";
import {countPageEvent,readPublicPage} from "../../lib/inbound-store";
import {readStoredWorkspace,updateStoredWorkspace} from "../../lib/workspace-storage";
import {workspaceAutomationAccess} from "../../lib/clerk-access";
import {logEvent} from "../../lib/observability";

export const runtime="nodejs";
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});

/**
 * Public endpoint behind /go/<slug>. `event` view|call|text only counts (no personal data); `event: "request"` saves
 * the visitor's request as a contact. Rate limited per connection in proxy.ts (PUBLIC_WRITE_LIMITS).
 */
export async function POST(request:Request){
  if(Number(request.headers.get("content-length")||0)>8000)return json({error:"Request is too large."},413);
  const raw=await request.text();if(raw.length>8000)return json({error:"Request is too large."},413);
  let body:Record<string,unknown>;
  try{body=JSON.parse(raw)}catch{return json({error:"Invalid request."},400)}
  const language:InboundLanguage=body.lang==="es"?"es":"en";
  const unavailable=language==="es"?"Este formulario no está disponible. Llámanos directamente.":"This form is unavailable. Please call us directly.";
  const page=await readPublicPage(String(body.slug||""));
  if(!page||!page.enabled)return json({error:unavailable},404);
  const event=String(body.event||"") as PageEvent;
  if(!pageEvents.includes(event))return json({error:"Invalid request."},400);
  if(event!=="request"){await countPageEvent(page,event,language);return json({ok:true})}
  if(body.website)return json({ok:true});// honeypot: pretend it worked
  try{
    if(!await workspaceAutomationAccess(page.workspaceId,"crm"))throw Error("unavailable");
    const now=new Date(),details=cleanInboundRequest(body,page.offer,language,now);
    const attribution=webAttribution(body,page,details.language,details.heardAbout,now);
    let created=false,duplicate=false;
    await updateStoredWorkspace(page.workspaceId,current=>{
      // A double tap or a resend within ten minutes is the same request.
      const recent=(current.leads as Array<Record<string,unknown>>).find(lead=>String(lead.phone||"").replace(/\D/g,"").slice(-10)===details.phone&&now.getTime()-Date.parse(String(lead.inboundAt||""))<600_000);
      if(recent){duplicate=true;return current}
      const result=applyInboundRequest(current,details,page,attribution,now);created=result.created;return result.workspace;
    });
    if(!duplicate){
      await countPageEvent(page,"request",language,now);
      logEvent("inbound_request_saved",{workspaceId:page.workspaceId,created,source:attribution.source,language:details.language});
      try{after(async()=>{
        const workspace=await readStoredWorkspace(page.workspaceId).catch(()=>null);
        const {sendExpoPush}=await import("../../lib/expo-push");
        await sendExpoPush(workspace?.profile.expoPushToken,"New inbound request",`${details.name} · auto renewal review${details.language==="es"?" (Spanish)":""}`,{channel:"lead"}).catch(()=>undefined);
        await (await import("../../lib/cove-net/ping")).pingWorkspace(page.workspaceId,"lead").catch(()=>undefined);
      })}catch{/* outside a request (tests) */}
    }
    return json({ok:true});
  }catch(error){
    const message=error instanceof Error?error.message:"";
    return json({error:/^(Enter|Check|Confirm|Escribe|Revisa|Confirma)/.test(message)?message:language==="es"?"No se pudo enviar. Inténtalo otra vez o llámanos.":"Could not send. Please try again or call us."},400);
  }
}
