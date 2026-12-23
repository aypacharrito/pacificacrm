import React from 'react';import {createRoot} from 'react-dom/client';
import CRMClient from '../../app/CRMClient';
import {LanguageProvider} from '../../app/components/LanguageProvider';
import AppleMenus from '../../app/components/AppleMenus';
import GlassLight from '../../app/components/GlassLight';
import './performance';
import {saveWorksheet,worksheetFields,worksheetSummary,WorksheetError,type AutoWorksheet} from '../../app/lib/auto-worksheet';
import '../../app/typography.css';
import '../../app/globals.css';
import '../../app/professional-polish.css';
import '../../app/professional-v2.css';
import '../../app/product-system.css';
import '../../app/workspace-layout.css';
import '../../app/video-finish.css';
import '../../app/pacifica-minimal.css';
import '../../app/assistant.css';
import '../../app/viewport-quote.css';
import '../../app/message-attachments.css';
import '../../app/frontier-theme.css';
import '../../app/scrollbars.css';
import '../../app/refined-workspace.css';
import '../../app/responsive-workspace.css';
import '../../app/v47-experience.css';
import '../../app/v48-experience.css';
import '../../app/v49-experience.css';
import '../../app/v50-experience.css';
import '../../app/polished-workspace.css';
import '../../app/luxury-workspace.css';
import '../../app/daily-workspace.css';
import '../../app/phone-workspace.css';
import '../../app/floating-workspace.css';
import '../../app/palette-workspace.css';
import '../../app/branding.css';
import '../../app/conversation-materials.css';
import '../../app/conversation-phone.css';
import '../../app/workspace-shell.css';
import '../../app/workspace-content.css';
import '../../app/apple-finish.css';
import '../../app/liquid-glass.css';
import '../../app/detail-polish.css';
import '../../app/client-cases.css';
import '../../app/finance.css';
import '../../app/view-skeleton.css';
import '../../app/public-site.css';
import '../../app/pro-finish.css';
import '../../app/motion.css';

// Review harness only: synthetic records, isolated browser storage, no real API,
// authentication, calling, messages, AI billing, or production mutations.
const workspaceId='visual-review-'+(new URLSearchParams(location.search).get('scenario')||'default');
localStorage.setItem(`pacifica:${workspaceId}:tour-v1`,'done');
const names=['Alex Morgan','Jamie Rivera','Taylor Brooks','Jordan Ellis','Casey Park','Sam Wilson'];
const recordCount=Math.max(6,Math.min(5000,Number(new URLSearchParams(location.search).get('records'))||6));
const leads=Array.from({length:recordCount},(_,i)=>({id:i+1,name:names[i%names.length]+(i>=names.length?` ${i+1}`:''),line:'home-auto',phone:String(2025550100+i),email:'',city:['Pasadena','Long Beach','Burbank'][i%3],state:'CA',source:i%2?'Referral':'Website',product:i%2?'Auto Insurance':'Home Insurance',leadCost:i%2?0:19,stage:i%3?'New lead':'Follow-up',status:'New lead',outcome:'Not contacted',received:new Date().toISOString(),followUp:i%3?'':new Date(Date.now()-3600000).toISOString(),attempts:0,clientStatus:i<2?'active':'inactive',renewalDate:i<2?new Date(Date.now()+(i?90:14)*86400000).toISOString().slice(0,10):'',policyNumber:i<2?'DEMO-10'+i:'',dateOfBirth:i===1?'1992'+new Date(Date.now()+7*86400000).toISOString().slice(4,10):'',notes:i===0?'Prefers email after work. Asked to compare the revised limits before renewal.':i===1?'Available after 3 p.m. for the renewal call.':''}));
localStorage.setItem(`pacifica:${workspaceId}:leads`,JSON.stringify(leads));
const callLogs=leads.slice(0,2).map((l,i)=>({id:'review-call-'+i,name:l.name,phone:l.phone,startedAt:new Date(Date.now()-(i+1)*3600000).toISOString(),duration:i?8:123,outcome:i?'No answer':'Interested',status:'completed',campaign:'Auto follow-up',source:'Manual'}));
localStorage.setItem(`pacifica:${workspaceId}:call-logs`,JSON.stringify(callLogs));
// Reproduce the cramped pre-update arrangement without reading private storage.
if(new URLSearchParams(location.search).has('cramped'))localStorage.setItem(`pacifica:dialer-layout:v3:${workspaceId}`,JSON.stringify({version:2,hidden:['calls','conversations','phone','queue'],collapsed:[],panels:{contact:{x:0,y:0,width:300,height:260},mode:{x:0,y:310,width:280,height:86},keypad:{x:320,y:0,width:250,height:460}},showQueueLabel:true}));
// ?layout=demo: a sidebar Cove arranged (Instagram and Facebook added, Quoter first, Contacts renamed, Reports hidden).
const sidebarLayout=new URLSearchParams(location.search).get('layout')==='demo'?{items:[{id:'quoter',label:'',hidden:false},{id:'today',label:'',hidden:false},{id:'dialer',label:'',hidden:false},{id:'leads',label:'Leads',hidden:false},{id:'app-instagram',label:'',hidden:false},{id:'app-facebook',label:'',hidden:false},{id:'activity',label:'',hidden:true}],apps:[{id:'app-instagram',name:'Instagram',url:'https://www.instagram.com/'},{id:'app-facebook',name:'Facebook',url:'https://www.facebook.com/'}]}:undefined;
localStorage.setItem(`pacifica:${workspaceId}:profile`,JSON.stringify({sidebarLayout,appearance:new URLSearchParams(location.search).get('theme')==='light'?'light':'dark',displaySize:new URLSearchParams(location.search).get('size')==='extra-large'?'extra-large':'comfortable',onboardingCompleted:true,mode:'insurance'}));
const options=new URLSearchParams(location.search);
if(document.documentElement.dataset.designRole==='owner')options.set('tools','1');
const dueAt=new Date(Date.now()-3600000).toISOString();
const reviewTasks=[
 {id:'sample',leadId:1,title:'Email the revised coverage limits',evidence:'Alex asked for the revised coverage limits before the renewal.',sourceLabel:'Call notes',status:'open',snoozedUntil:'',dueAt},
 {id:'sample-renewal',leadId:2,title:'Confirm the renewal date',evidence:'Jamie wants a callback after 3 p.m. to confirm the renewal date.',sourceLabel:'Message',status:'open',snoozedUntil:'',dueAt},
];
// ?followups=N fills Today with N follow-ups (checks that the board scrolls when there are many).
const extraFollowups=Number(new URLSearchParams(location.search).get('followups')||0);
for(let i=0;i<extraFollowups;i++)reviewTasks.push({id:'extra-'+i,leadId:(i%Math.max(1,leads.length))+1,title:['Call back with a quote','Prepare a quote','Send an email','Confirm the renewal date'][i%4],evidence:'Fixture follow-up.',sourceLabel:'Call notes',status:'open',snoozedUntil:'',dueAt});
const inboxMessage={id:'review-inbound',direction:'inbound',from:'+12025550100',to:'+12025550188',body:'Could you send me the revised coverage limits?',status:'received',sentAt:'2026-12-03T17:24:00Z'};
const originalFetch=window.fetch.bind(window);
let mailPreferences={view:'inbox',selected:[]};
let features={miner:false,industryTools:false,trading:true,arbitrage:true,vyra:true,finance:true};
window.fetch=async(input,init)=>{
 const base=location.protocol==='file:'?'https://preview.invalid/':location.href;
 const url=new URL(typeof input==='string'?input:input instanceof Request?input.url:input.toString(),base);
 if(url.origin!==new URL(base).origin)throw Error('External requests are disabled in the design preview.');
 if(!url.pathname.startsWith('/api/'))return originalFetch(input,init);
 // VIN decode fixture (the real route asks NHTSA vPIC).
 if(url.pathname==='/api/vin')return Response.json({vin:'WBA5R1C06MFK55877',vehicle:'2021 BMW 330i',details:{modelYear:'2021',make:'BMW',model:'330i',trim:'',bodyClass:'Sedan/Saloon'},warning:'',source:'NHTSA vPIC'});
 if(url.pathname==='/api/crm/quote-worksheet'){
  const key=workspaceId+':worksheets';
  const rows:AutoWorksheet[]=JSON.parse(sessionStorage.getItem(key)||'[]');
  if(init?.method==='PUT'){
   try{const {id,revision,fields}=JSON.parse(String(init.body));
    const saved=saveWorksheet(rows,id,revision,worksheetFields(fields),new Date().toISOString());
    sessionStorage.setItem(key,JSON.stringify(saved));return Response.json(saved.find(row=>row.id===id));}
   catch(error){return Response.json({error:error instanceof Error?error.message:'Invalid quote'},{status:error instanceof WorksheetError?error.status:400});}
  }
  const id=url.searchParams.get('id');
  const filtered=rows.filter(item=>Boolean(item.fields.life)===(url.searchParams.get('line')==='life'));
  const row=filtered.find(item=>item.id===id);
  return !id?Response.json({rows:filtered.map(worksheetSummary)}):row?Response.json(row):Response.json({error:'Draft unavailable'},{status:404});
 }
 if(url.pathname==='/api/admin/features'){
  if(init?.method==='POST')features=JSON.parse(String(init.body)).features;
  return Response.json({features});
 }
 if(url.pathname==='/api/connected/accounts'){
  if(init?.method==='POST'){mailPreferences=JSON.parse(String(init.body));return Response.json(mailPreferences);}
  return Response.json({providers:{storage:true,google:true,microsoft:false,icloud:{mail:false,calendar:false}},preferences:mailPreferences,accounts:[{id:'sample-agency',email:'agency@example.test',provider:'google',enabled:{mail:true,calendar:false,mailWrite:false},granted:{mail:true,calendar:false,mailWrite:false},actions:[],folders:[{id:'Label_1',name:'Renewals',kind:'label'}]}]});
 }
 if(url.pathname==='/api/connected/mail')return Response.json({rows:[],coverage:[]});
 if(url.pathname==='/api/crm/office'&&(!init?.method||init.method==='GET')){
  const now=new Date(),time=(offset:number,hour:number,minute=0)=>new Date(now.getFullYear(),now.getMonth(),now.getDate()+offset,hour,minute).toISOString();
  return Response.json({items:[
   {id:'review-appointment',leadId:0,title:'Coverage review',kind:'appointment',dueAt:time(0,10),durationMinutes:60,status:'open',amount:0,reminderState:'off',staffReminderMinutes:15},
   {id:'review-overlap',leadId:0,title:'Team check-in',kind:'appointment',dueAt:time(0,10,30),durationMinutes:30,status:'open',amount:0,reminderState:'off',staffReminderMinutes:15},
   {id:'review-payment',leadId:0,title:'Policy renewal',kind:'payment',dueAt:time(1,14),durationMinutes:30,status:'open',amount:100,reminderState:'off',staffReminderMinutes:15},
   {id:'review-next',leadId:0,title:'Follow-up call',kind:'appointment',dueAt:time(2,9),durationMinutes:30,status:'open',amount:0,reminderState:'off',staffReminderMinutes:15}
  ]});
 }
 // Vyra fixtures: ?instagram=none shows it before Instagram is connected.
 if(url.pathname==='/api/instagram/reels'){
  const linked=options.get('instagram')!=='none',reel=(id:string,state:string,caption:string,views?:number)=>({id,account:'1',state,caption,hash:id.repeat(64),size:9e6,created:Date.now()-864e5,metrics:views===undefined?undefined:{views,likes:Math.round(views/40)}});
  return Response.json({ready:true,storage:true,account:linked?{id:'1',username:'sample.agency',expires:Date.now()+4e9}:null,quota:{used:1,total:50},items:linked?[
   reel('a','ready','Renewal coming up? Compare the details.\nCheck the limits side by side.\nCall us to review your options.'),
   reel('b','published','Two auto quotes, two different prices?\nCheck the deductibles.\nCall us to compare.',4210),
   reel('c','published','Buying a car? Read both quotes first.\nHave the VIN ready.\nCall us for a quote.',1180)]:[]});
 }
 if(url.pathname==='/api/vyra/inbound')return Response.json({name:'Sample Insurance',license:'0000000',phone:'+18005550101',url:'https://example.test/contact',line:{route:'assigned',answered:11,missed:2}});
 if(url.pathname==='/api/ai/studio'&&init?.method==='POST'&&JSON.parse(String(init.body)).action==='ask'){
  await new Promise(done=>setTimeout(done,900));
  return Response.json({answer:'Did your renewal jump this year?\nSame car, same driver, higher price?\nBefore you pay that renewal…\nRates change even when you don’t file a claim.\nCall us and we’ll compare it with you.'});
 }
 if(url.pathname==='/api/calendar/external')return Response.json({events:[],errors:[]});
 if(url.pathname.includes('note-reminders')){
  const action=init?.body?JSON.parse(String(init.body)):{};
  const task=reviewTasks.find(row=>row.id===action.id);
  if(task){if(action.action==='done')task.status='done';if(action.action==='reopen')task.status='open';if(action.action==='dismiss')task.status='dismissed';if(action.action==='snooze')task.snoozedUntil=new Date(Date.now()+3600000*action.hours).toISOString()}
  return Response.json({configured:true,items:reviewTasks,documents:[]});
 }
 if(!init?.method||init.method==='GET'){
  if(url.pathname==='/api/phone/messages')return Response.json({phone:'+12025550188',messages:[inboxMessage],sending:{configured:false,message:'Delivery is disabled in this fixture.'}});
  if(url.pathname==='/api/email/messages')return Response.json({configured:false,provider:'none',from:'',message:'Delivery is disabled in this fixture.'});
  if(url.pathname==='/api/conversations')return Response.json({messages:[],nextCursor:null,providerCursor:null});
 }
 // Cove proposes a sidebar change (the real planner checks it, as the server does).
 if(url.pathname==='/api/ai/crm'){
  const {planCoveChanges}=await import('../../app/lib/cove-settings');
  const {cleanWorkspaceProfile}=await import('../../app/lib/workspace-profile');
  const none={setting:null,value:null,carrierAction:null,carrierId:null,carrierName:null,url:null,templateAction:null,templateId:null,name:null,channel:null,subject:null,body:null,sequenceId:null,active:null,stopOnReply:null,layoutAction:null,target:null,position:null};
  const changes=[{...none,kind:'sidebar' as const,layoutAction:'add-app' as const,name:'Instagram',position:2},{...none,kind:'sidebar' as const,layoutAction:'hide' as const,target:'Miner'}];
  const plan=planCoveChanges(cleanWorkspaceProfile(JSON.parse(localStorage.getItem(`pacifica:${workspaceId}:profile`)||'{}')),changes);
  return Response.json({summary:'Here’s your new sidebar. Press Save and it changes right away; Undo puts it back.',priorities:[],actions:[],draft:'',subject:'',channel:'sms',recipientIds:[],createLead:null,coveChanges:plan.ready.map(item=>item.change),covePlan:plan.ready,coveErrors:plan.errors,mode:'ai'});
 }
 if(url.pathname.includes('workspace'))return Response.json({leads,callLogs,profile:{appearance:'dark',displaySize:'comfortable',sidebarLayout}});
 return Response.json({configured:false,items:[],numbers:[],error:'Disabled in local design review'},{status:404});
};
createRoot(document.getElementById('root')!).render(<LanguageProvider><AppleMenus/><GlassLight/><CRMClient workspaceId={workspaceId} isOwner={options.get("role")!=="agent"} isPlatformOwner={options.has("tools")&&options.get("role")!=="agent"} featureAccess={{miner:options.has("tools"),industryTools:options.has("tools"),trading:true,arbitrage:true,vyra:true,finance:true}} memberId={options.get("member")||"design-review"} currentUserName="Design review"/></LanguageProvider>);
