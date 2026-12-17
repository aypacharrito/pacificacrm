import test from "node:test";
import assert from "node:assert/strict";
import {
  applyInboundCall,applyInboundRequest,cleanInboundRequest,cleanInboundState,cleanSlug,inboundSummary,leadAttribution,
  sumPageStats,textKeywordAttribution,validSlug,webAttribution,UNATTRIBUTED,
} from "../app/lib/inbound.ts";

const now=new Date("2026-12-17T18:00:00Z");
const page={slug:"davids-insurance",offer:"auto-renewal",business:"David's Insurance"};
const form={name:"Ana Ruiz",phone:"(818) 555-0142",zip:"91331",email:"",permission:true,reason:"Me subió el precio al renovar",contactBy:"Mándame un texto",textOk:true,heardAbout:"Instagram o Facebook",language:"es"};
const workspace=(leads=[])=>({leads,callLogs:[],profile:{businessName:"David's Insurance"}});

test("web addresses are cleaned to lowercase words and reserved names are refused",()=>{
  assert.equal(cleanSlug("  David’s Insurance!! "),"david-s-insurance");
  assert.equal(cleanSlug("Seguros Pérez"),"seguros-perez");
  assert.equal(validSlug("davids-insurance"),true);
  assert.equal(validSlug("es"),false);
  assert.equal(validSlug("a"),false);
  assert.deepEqual(cleanInboundState({pages:[{id:"p",slug:"BAD SLUG",offer:"auto-renewal"},{id:"q",slug:"ok-page",offer:"auto-renewal",licenseNumber:"0k12 345"}]}).pages.map(p=>[p.slug,p.licenseNumber]),[["ok-page","0K12345"]]);
});

test("a Spanish request is checked, and its answers are saved in English so reports group them",()=>{
  const request=cleanInboundRequest(form,"auto-renewal","es",now);
  assert.equal(request.phone,"8185550142");
  assert.equal(request.reason,"My renewal price went up");
  assert.equal(request.contactBy,"Text me");
  assert.equal(request.heardAbout,"Instagram or Facebook");
  assert.equal(request.language,"es");
  assert.throws(()=>cleanInboundRequest({...form,permission:false},"auto-renewal","es",now),/Confirma/);
  assert.throws(()=>cleanInboundRequest({...form,phone:"123"},"auto-renewal","en",now),/10-digit/);
  assert.throws(()=>cleanInboundRequest({...form,zip:"9133"},"auto-renewal","en",now),/ZIP/);
  // "Text me" without permission to text falls back to a call.
  assert.equal(cleanInboundRequest({...form,textOk:false},"auto-renewal","es",now).contactBy,"Call me");
});

test("the technical source comes from UTM tags, then the referring site, and is otherwise Unattributed",()=>{
  assert.equal(webAttribution({utm:{source:"instagram",campaign:"renewal-dec"},referrer:"https://www.google.com/"},page,"es","",now).source,"instagram");
  const google=webAttribution({referrer:"https://www.google.com/search?q=seguro"},page,"en","",now);
  assert.deepEqual([google.source,google.medium,google.referrer],["Google","referral","google.com"]);
  assert.equal(webAttribution({referrer:"https://l.instagram.com/"},page,"en","",now).source,"Facebook / Instagram");
  const direct=webAttribution({referrer:"https://pacificacrm.com/go/davids-insurance"},page,"en","Google search",now);
  assert.equal(direct.source,UNATTRIBUTED);
  assert.equal(direct.heardAbout,"Google search","the visitor's own answer is kept separately");
  assert.equal(webAttribution({utm:{source:"<script>x"}},page,"en","",now).source,"scriptx");
});

test("a new request becomes a contact with its route, consent and a follow-up due now",()=>{
  const request=cleanInboundRequest(form,"auto-renewal","es",now),attribution=webAttribution({utm:{source:"instagram"}},page,"es",request.heardAbout,now);
  const result=applyInboundRequest(workspace(),request,page,attribution,now),lead=result.workspace.leads[0];
  assert.equal(result.created,true);
  assert.equal(lead.id,result.leadId);
  assert.equal(lead.source,"Website · Auto renewal review");
  assert.equal(lead.stage,"New lead");
  assert.equal(lead.followUp,now.toISOString());
  assert.equal(lead.smsConsent,true);
  assert.equal(lead.attribution.source,"instagram");
  assert.equal(lead.extraFields["Preferred language"],"Spanish");
  assert.match(lead.extraFields["Contact request"],/mensajes de texto/);
  assert.match(lead.notes,/Came from: instagram · told us "Instagram or Facebook"/);
});

test("a request from a known number updates that contact and keeps its first source",()=>{
  const existing={id:7,name:"Ana R",phone:"+1 818 555 0142",stage:"Closed",outcome:"Not interested",notes:"Old note",attribution:{channel:"call",source:UNATTRIBUTED,firstAt:"2026-11-01T00:00:00Z"}};
  const request=cleanInboundRequest(form,"auto-renewal","es",now);
  const result=applyInboundRequest(workspace([existing]),request,page,webAttribution({},page,"es","",now),now);
  assert.equal(result.created,false);
  assert.equal(result.workspace.leads.length,1);
  const lead=result.workspace.leads[0];
  assert.equal(lead.attribution.channel,"call");
  assert.equal(lead.stage,"New lead","a closed contact asking again is reopened");
  assert.match(lead.notes,/^Inbound request: Auto renewal review[\s\S]*Old note$/);
});

test("an unknown caller becomes a contact; known callers and anonymous numbers don't",()=>{
  const missed=applyInboundCall(workspace(),"+18185550199",false,now);
  assert.equal(missed.created,true);
  const lead=missed.workspace.leads[0];
  assert.deepEqual([lead.name,lead.source,lead.attribution.channel,lead.followUp],["Inbound call · 0199","Inbound call","call",now.toISOString()]);
  const known=applyInboundCall(missed.workspace,"8185550199",true,new Date(now.getTime()+120000));
  assert.equal(known.created,false);
  assert.equal(known.workspace.leads.length,1);
  assert.equal(known.workspace.leads[0].lastInboundCallAt,new Date(now.getTime()+120000).toISOString());
  const anonymous=workspace();
  assert.equal(applyInboundCall(anonymous,"anonymous",false,now).workspace,anonymous);
});

test("texts that open with the page keyword are credited to the page",()=>{
  assert.deepEqual(textKeywordAttribution("REVIEW - I'd like an auto renewal review"),{offer:"auto-renewal",language:"en"});
  assert.deepEqual(textKeywordAttribution("revisión por favor"),{offer:"auto-renewal",language:"es"});
  assert.equal(textKeywordAttribution("Can you review my policy?"),null);
});

test("Reports group inbound contacts by route with reach, reply time, quotes and wins",()=>{
  const at=t=>new Date(now.getTime()-t*60000).toISOString();
  const leads=[
    {id:1,name:"A",phone:"8185550001",stage:"Quoted",outcome:"Interested",attribution:{channel:"web",source:"instagram",firstAt:at(600)},communications:[{direction:"outbound",sentAt:at(590)}]},
    {id:2,name:"B",phone:"8185550002",stage:"Closed",outcome:"Sold / Won",attribution:{channel:"web",source:"instagram",firstAt:at(300)}},
    {id:3,name:"C",phone:"8185550003",stage:"New lead",outcome:"Not contacted",source:"Inbound SMS",received:at(30)},
    {id:4,name:"D",phone:"8185550004",stage:"New lead",outcome:"Not contacted",attribution:{channel:"call",source:UNATTRIBUTED,firstAt:at(120)}},
    {id:5,name:"Old",phone:"8185550005",stage:"New lead",outcome:"Not contacted",attribution:{channel:"web",source:"google",firstAt:at(60*24*40)}},
    {id:6,name:"Gone",phone:"8185550006",stage:"New lead",outcome:"Not contacted",deletedAt:at(1),attribution:{channel:"web",source:"google",firstAt:at(10)}},
    {id:7,name:"Imported",phone:"8185550007",stage:"New lead",outcome:"Not contacted",source:"CSV"},
  ];
  const calls=[{phone:"+18185550004",startedAt:at(100),direction:"outbound"},{phone:"8185550003",startedAt:at(20),direction:"inbound"}];
  const summary=inboundSummary(leads,calls,now.getTime());
  assert.equal(summary.total,4);
  assert.deepEqual([summary.reached,summary.quoted,summary.won,summary.waiting],[3,2,1,1]);
  const instagram=summary.rows.find(row=>row.key==="web:instagram");
  assert.deepEqual([instagram.leads,instagram.reached,instagram.quoted,instagram.won,instagram.medianMinutes],[2,2,2,1,10]);
  assert.equal(summary.rows.find(row=>row.key==="call:"+UNATTRIBUTED).medianMinutes,20,"an outgoing call after the inbound call counts as the first reply");
  assert.equal(summary.rows.find(row=>row.key==="text:"+UNATTRIBUTED).reached,0,"their own inbound call is not a reply");
  assert.equal(summary.recent[0].name,"C");
  assert.equal(leadAttribution({source:"CSV"}),null);
});

test("page counters sum the last 30 days from Redis' HGETALL reply",()=>{
  const reply=["2026-12-17:view:en","5","2026-12-17:view:es","3","2026-12-16:request:es","1","2026-12-15:call:en","2","2026-10-01:view:en","99","junk","4"];
  assert.deepEqual(sumPageStats(reply,now.getTime()),{view:8,call:2,text:0,request:1,es:3});
  assert.deepEqual(sumPageStats(null),{view:0,call:0,text:0,request:0,es:0});
});
