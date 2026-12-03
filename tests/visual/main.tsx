import React from 'react';import {createRoot} from 'react-dom/client';
import CRMClient from '../../app/CRMClient';
import {LanguageProvider} from '../../app/components/LanguageProvider';
import './performance';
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

// Review harness only: synthetic records, isolated browser storage, no real API,
// authentication, calling, messages, AI billing, or production mutations.
const workspaceId='visual-review-'+(new URLSearchParams(location.search).get('scenario')||'default');
const names=['Alex Morgan','Jamie Rivera','Taylor Brooks','Jordan Ellis','Casey Park','Sam Wilson'];
const recordCount=Math.max(6,Math.min(5000,Number(new URLSearchParams(location.search).get('records'))||6));
const leads=Array.from({length:recordCount},(_,i)=>({id:i+1,name:names[i%names.length]+(i>=names.length?` ${i+1}`:''),line:'home-auto',phone:String(2025550100+i),email:'',city:['Pasadena','Long Beach','Burbank'][i%3],state:'CA',source:i%2?'Referral':'Website',product:i%2?'Auto Insurance':'Home Insurance',leadCost:i%2?0:19,stage:i%3?'New lead':'Follow-up',status:'New lead',outcome:'Not contacted',received:new Date().toISOString(),followUp:i%3?'':new Date(Date.now()-3600000).toISOString(),attempts:0,notes:'Synthetic visual-review record; calls and external requests are disabled.'}));
localStorage.setItem(`pacifica:${workspaceId}:leads`,JSON.stringify(leads));
// Reproduce the cramped pre-update arrangement without reading private storage.
if(new URLSearchParams(location.search).has('cramped'))localStorage.setItem(`pacifica:dialer-layout:v3:${workspaceId}`,JSON.stringify({version:2,hidden:['calls','conversations','phone','queue'],collapsed:[],panels:{contact:{x:0,y:0,width:300,height:260},mode:{x:0,y:310,width:280,height:86},keypad:{x:320,y:0,width:250,height:460}},showQueueLabel:true}));
localStorage.setItem(`pacifica:${workspaceId}:profile`,JSON.stringify({appearance:new URLSearchParams(location.search).get('theme')==='light'?'light':'dark',displaySize:new URLSearchParams(location.search).get('size')==='extra-large'?'extra-large':'comfortable',onboardingCompleted:true,mode:'insurance'}));
const originalFetch=window.fetch.bind(window);
window.fetch=async(input,init)=>{
 const url=new URL(typeof input==='string'?input:input instanceof Request?input.url:input.toString(),location.href);
 if(url.origin!==location.origin)throw Error('External requests are disabled in the design preview.');
 if(!url.pathname.startsWith('/api/'))return originalFetch(input,init);
 if(url.pathname==='/api/crm/office'&&(!init?.method||init.method==='GET')){
  const now=new Date(),time=(offset:number,hour:number,minute=0)=>new Date(now.getFullYear(),now.getMonth(),now.getDate()+offset,hour,minute).toISOString();
  return Response.json({items:[
   {id:'review-appointment',leadId:0,title:'Coverage review',kind:'appointment',dueAt:time(0,10),durationMinutes:60,status:'open',amount:0,reminderState:'off',staffReminderMinutes:15},
   {id:'review-overlap',leadId:0,title:'Team check-in',kind:'appointment',dueAt:time(0,10,30),durationMinutes:30,status:'open',amount:0,reminderState:'off',staffReminderMinutes:15},
   {id:'review-payment',leadId:0,title:'Policy renewal',kind:'payment',dueAt:time(1,14),durationMinutes:30,status:'open',amount:100,reminderState:'off',staffReminderMinutes:15},
   {id:'review-next',leadId:0,title:'Follow-up call',kind:'appointment',dueAt:time(2,9),durationMinutes:30,status:'open',amount:0,reminderState:'off',staffReminderMinutes:15}
  ]});
 }
 if(url.pathname==='/api/calendar/external')return Response.json({events:[],errors:[]});
 if(url.pathname.includes('note-reminders'))return Response.json({configured:true,items:[{id:'sample',leadId:1,title:'Follow up on the coverage question',evidence:'Synthetic review note.',status:'open',dueAt:new Date().toISOString()}],documents:[]});
 if(url.pathname.includes('workspace'))return Response.json({leads,callLogs:[],profile:{appearance:'dark',displaySize:'comfortable'}});
 return Response.json({configured:false,items:[],numbers:[],error:'Disabled in local design review'},{status:404});
};
createRoot(document.getElementById('root')!).render(<LanguageProvider><CRMClient workspaceId={workspaceId} isOwner currentUserName="Design review"/></LanguageProvider>);
