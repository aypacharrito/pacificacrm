import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import React,{act,useCallback,useState} from 'react';
import {createRoot} from 'react-dom/client';
import AssistantLauncher from '../../app/components/connected/AssistantLauncher.tsx';
import VoiceDictation from '../../app/components/VoiceDictation.tsx';
import AiCommandCenter from '../../app/components/AiCommandCenter.tsx';
import {defaultWorkspaceProfile} from '../../app/lib/workspace-profile.ts';
import {DeveloperToolsContext} from '../../app/components/DeveloperTools.tsx';
import MinerStudio from '../../app/components/MinerStudio.tsx';
import CloudAutomationStatus from '../../app/components/CloudAutomationStatus.tsx';
import ConnectedMail from '../../app/components/connected/ConnectedMail.tsx';
import CarrierWorkspace from '../../app/components/CarrierWorkspace.tsx';
import {saveWorksheet,worksheetFields,worksheetSummary} from '../../app/lib/auto-worksheet.ts';
import PrivateWorkspace from '../../app/dashboard/archon/PrivateWorkspace.tsx';

async function setup(){
  const dom=new JSDOM('<div id="root"></div>',{url:'https://preview.example.test/dashboard',pretendToBeVisual:true});
  const {window}=dom;
  const original=Object.fromEntries(['window','document','HTMLElement','Event','KeyboardEvent','requestAnimationFrame','cancelAnimationFrame','fetch','MediaRecorder','SpeechSynthesisUtterance','speechSynthesis','IS_REACT_ACT_ENVIRONMENT'].map(key=>[key,globalThis[key]]));
  const navigatorDescriptor=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  Object.assign(globalThis,{window,document:window.document,HTMLElement:window.HTMLElement,Event:window.Event,
    KeyboardEvent:window.KeyboardEvent,requestAnimationFrame:window.requestAnimationFrame.bind(window),cancelAnimationFrame:window.cancelAnimationFrame.bind(window),IS_REACT_ACT_ENVIRONMENT:true});
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:window.navigator});
  const root=createRoot(document.getElementById('root'));
  return {
    window,
    async render(Component){await act(async()=>root.render(Component));},
    async close(){await act(async()=>root.unmount());dom.window.close();Object.assign(globalThis,original);Object.defineProperty(globalThis,'navigator',navigatorDescriptor);},
  };
}
const button=(name)=>[...document.querySelectorAll('button')].find(item=>item.textContent.trim()===name||item.getAttribute('aria-label')===name);
const idle=()=>new Promise(resolve=>setTimeout(resolve,28));

test('Archon retains a verified timestamp on refresh failure and removes activity after access is lost',async()=>{
  const ui=await setup();
  try{
    let status=200;
    globalThis.fetch=async()=>status===200?Response.json({paired:true,receivedAt:Date.now(),
      report:{sources:{events:true,jobs:true},events:[],jobs:[{id:'j1',title:'Review sample source',at:Date.now(),detail:'',state:'running'}]}}):
      Response.json({error:status===503?'Try again.':'Workspace unavailable.'},{status});
    await ui.render(React.createElement(PrivateWorkspace,{workspaceUrl:null}));
    // The feed's first load is scheduled with setTimeout(0); let it settle before asserting.
    await act(async()=>{await new Promise(resolve=>setTimeout(resolve,20))});
    assert.match(document.body.textContent,/Review sample source/);
    const refresh=button('Refresh'); refresh.focus(); status=503;
    await act(async()=>refresh.click());
    assert.match(document.body.textContent,/Last received/);
    assert.match(document.body.textContent,/Review sample source/);
    assert.equal(document.activeElement,refresh);
    status=404; await act(async()=>refresh.click());
    assert.doesNotMatch(document.body.textContent,/Review sample source|Last received/);
  }finally{await ui.close();}
});

test('Cove captures a comparison once, preserves the dated question and opens its saved Dot answer',async()=>{
  const ui=await setup();
  try{
    let runs=0;
    const trial={id:'d27f8dea-959d-4924-bdd7-e4c8d144da8b',kind:'mail',at:Date.now(),elapsedMs:620,
      prompt:'Read starred mail for example@test.invalid, 1–7 December. Make no changes.',rows:[],warnings:['One account needs reconnection.'],dot:'',accounts:['example@test.invalid']};
    globalThis.fetch=async(path,init)=>{
      if(init?.body){assert.equal(JSON.parse(init.body).action,'compare');runs++;return Response.json(trial);}
      if(String(path).includes('?run='))return Response.json({...trial,dot:'One message missing from the comparison.'});
      return Response.json({paired:false,receivedAt:0,report:null});
    };
    await ui.render(React.createElement(PrivateWorkspace,{workspaceUrl:null}));
    await act(async()=>button('Compare with Dot').click());
    const compare=button('Check starred mail');
    await act(async()=>{compare.click();compare.click();});
    assert.equal(runs,1);assert.equal(new URL(ui.window.location.href).searchParams.get('run'),trial.id);
    assert.equal(document.querySelector('textarea[readonly]').value,trial.prompt);
    assert.match(document.body.textContent,/needs reconnection/);
    await ui.render(React.createElement(PrivateWorkspace,{key:'fresh',workspaceUrl:null,initialRun:trial.id}));
    assert.equal([...document.querySelectorAll('textarea')].at(-1).value,'One message missing from the comparison.');
  }finally{await ui.close();}
});

test('Quoter opens carrier portals from the quote and closes carrier tabs',async()=>{
  const ui=await setup();
  try{
    await ui.render(React.createElement(CarrierWorkspace,{scope:'fixture/member',request:null,visible:true}));
    assert.ok(document.querySelector('input[placeholder="Customer name"]'));
    assert.equal(document.body.textContent.includes('Rate references'),false);
    assert.ok(document.querySelector('[aria-label="Carrier portals"] button[type=button]'),'carrier portals sit above the saved quotes');
    assert.equal(document.querySelector('[aria-label="Requested coverage"]'),null,'no summary before any coverage is chosen');
    await ui.render(React.createElement(CarrierWorkspace,{scope:'fixture/member',request:{id:'mercury',serial:1},visible:true}));
    assert.equal(document.querySelector('section[aria-label="Mercury portal"] a[target="_blank"]').href,'https://www.mercuryfirst.com/');
    assert.equal(document.querySelector('iframe'),null);
    assert.ok(button('Close Mercury tab'));
    await act(async()=>button('Close Mercury tab').click());
    assert.equal(document.querySelector('section[aria-label="Mercury portal"]'),null);
    assert.ok(document.querySelector('input[placeholder="Customer name"]'));
  }finally{await ui.close();}
});

test('connected mail starts Starred, saves the chosen view and opens an unread message without writing',async()=>{
  const ui=await setup();
  const requests=[];
  const now=Date.now();
  const row={id:'id',thread:'thread',sender:'You',recipients:['me@example.test'],subject:'Calendar follow-up',
    at:now,preview:'Example',unread:true,starred:true,folders:[],inbox:true,sent:false,hasAttachments:false,connection:'google-account',
    source:'private-signed-source',account:'me@example.test',provider:'google'};
  globalThis.fetch=async(path,options)=>{
    requests.push({path, method:options?.method||'GET'});
    if(path==='/api/connected/accounts')return Response.json(options?.method==='POST'?JSON.parse(options.body):{
      accounts:[{id:'google-account',provider:'google',email:'me@example.test',enabled:{mail:true},actions:[],folders:[]}],
      preferences:{view:'starred',selected:[]},providers:{storage:true,google:true,microsoft:false,icloud:{mail:false,calendar:false}},
    });
    if(path.includes('?source='))return Response.json({...row,text:'Private message text',attachments:[],related:[]});
    return Response.json({rows:[row],coverage:[{connection:'google-account',account:'me@example.test',status:'searched'}]});
  };
  try{
    await ui.render(React.createElement(ConnectedMail,{onSettings(){}}));
    assert.ok(document.querySelector('aside[aria-label="Mailboxes"] nav[aria-label="Mail folders"]'));
    assert.ok(button('Inbox'));assert.ok(button('Sent'));assert.ok(button('Drafts'));
    assert.equal(button('Starred').getAttribute('aria-pressed'),'true');
    await act(async()=>button('All Mail').click());
    assert.equal(button('All Mail').getAttribute('aria-pressed'),'true');
    assert.equal(requests.filter(request=>request.method==='POST').length,1);
    const message=document.querySelector('[aria-label="Messages"] button');
    await act(async()=>message.click());
    assert.match(document.querySelector('[aria-label="Reading pane"]').textContent,/Private message text/);
    assert.match(message.textContent,/Unread/);
    assert.equal(requests.filter(request=>request.method==='POST').length,1);
  }finally{await ui.close();}
});

test('Email hides search reports for two mailboxes, including after a developer turns them off',async()=>{
  const ui=await setup();
  const accounts=['work','office'].map(id=>({id,provider:'google',email:id+'@example.test',enabled:{mail:true},actions:[],folders:[]}));
  const preferences={view:'inbox',selected:accounts.map(a=>a.id)};
  let lookups=0;
  globalThis.fetch=async path=>{
    if(path==='/api/connected/accounts')return Response.json({accounts,preferences,providers:{storage:true}});
    lookups++;
    return Response.json({rows:[],coverage:accounts.map(a=>({connection:a.id,account:a.email,status:'searched'}))});
  };
  const render=enabled=>ui.render(React.createElement(DeveloperToolsContext.Provider,{value:enabled},React.createElement(ConnectedMail,{onSettings(){}})));
  try{
    await render(false);
    assert.match(document.body.textContent,/2 selected accounts/);
    assert.doesNotMatch(document.body.textContent,/Search coverage|Searched|No mapping|Updates sources/);
    const loaded=lookups;
    await render(true);
    const summary=[...document.querySelectorAll('summary')].find(s=>s.textContent==='Search coverage');
    assert.ok(summary);
    summary.click();
    assert.equal(summary.parentElement.querySelectorAll('li').length,2);
    await render(false);
    assert.equal(summary.isConnected,false);
    assert.equal(lookups,loaded);
    assert.ok(button('Filters'));
    assert.ok(button('Inbox'));
  }finally{await ui.close()}
});

test('Email keeps partial results, actionable folder setup and outage warnings without diagnostic reasons',async()=>{
  const ui=await setup();
  let opened=0;
  const accounts=['work','office'].map((id,i)=>({id,provider:i?'microsoft':'google',email:id+'@example.test',enabled:{mail:true},actions:[],folders:[]}));
  const preferences={view:'inbox',selected:[]};
  let outage=false;
  globalThis.fetch=async(path,opts)=>{
    if(path==='/api/connected/accounts')return Response.json(opts?.method==='POST'?JSON.parse(opts.body):{accounts,preferences,providers:{storage:true}});
    return Response.json({rows:outage?[]:[{id:'1',source:'signed',account:'work@example.test',sender:'Test',subject:'Renewal reminder',at:Date.now(),connection:'work',preview:'Reminder'}],
      coverage:accounts.map((a,i)=>({connection:a.id,account:a.email,status:i||outage?'unavailable':'searched',reason:'Debug trace'}))});
  };
  const render=enabled=>ui.render(React.createElement(DeveloperToolsContext.Provider,{value:enabled},React.createElement(ConnectedMail,{onSettings(){opened++}})));
  try{
    await render(false);
    assert.match(document.body.textContent,/Messages may be missing/);
    assert.match(document.body.textContent,/Renewal reminder/);
    await act(async()=>button('Updates').click());
    assert.doesNotMatch(document.body.textContent,/Debug trace|Search coverage|No mapping|Updates sources/);
    await act(async()=>button('Choose folder').click());
    assert.equal(opened,1);
    await render(true);
    assert.match(document.body.textContent,/Updates sources/);
    assert.match(document.body.textContent,/Debug trace/);
    await render(false);
    outage=true;
    await act(async()=>button('Inbox').click());
    assert.match(document.body.textContent,/Couldn’t load mail/);
    assert.doesNotMatch(document.body.textContent,/No messages in this view|Search coverage|Debug trace|Renewal reminder/);
    outage=false;
    await act(async()=>button('Retry').click());
    assert.match(document.body.textContent,/Renewal reminder/);
    assert.doesNotMatch(document.body.textContent,/Couldn’t load mail|Debug trace/);
  }finally{await ui.close()}
});

test('Miner and follow-ups keep actionable warnings when source and scheduler diagnostics are hidden',async()=>{
  const ui=await setup();
  globalThis.fetch=async(path,options)=>{
    if(path==='/api/automation/run')return Response.json({healthy:false,serverSchedule:'Scheduler v4',attention:[{leadId:1,name:'Taylor',channel:'SMS',error:'Service diagnostic'}]});
    if(options?.method==='POST')return Response.json({records:[],partial:true,sourceStatus:[{available:false,name:'Source diagnostic',count:0}]});
    return Response.json({prospects:[],campaigns:[],searches:[],inquiries:[]});
  };
  const render=enabled=>ui.render(React.createElement(DeveloperToolsContext.Provider,{value:enabled},React.createElement(MinerStudio),React.createElement(CloudAutomationStatus)));
  try{
    await render(false);
    await act(idle);
    await act(async()=>document.querySelector('.miner-card form').dispatchEvent(new ui.window.Event('submit',{bubbles:true,cancelable:true})));
    assert.match(document.body.textContent,/Results may be incomplete/);
    assert.match(document.body.textContent,/Taylor · SMS/);
    assert.doesNotMatch(document.body.textContent,/Scheduler v4|diagnostic|sources searched/);
    await render(true);
    assert.match(document.body.textContent,/Scheduler v4/);
    assert.match(document.body.textContent,/Source diagnostic/);
    assert.match(document.body.textContent,/Service diagnostic/);
    await render(false);
    assert.doesNotMatch(document.body.textContent,/Scheduler v4|diagnostic|sources searched/);
  }finally{await ui.close()}
});

test('the floating assistant keeps its session and releases the microphone on Escape',async()=>{
  const ui=await setup();
  let considered=0,stops=0;
  const track={addEventListener(){},stop(){stops++;}};
  Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>{considered++;return {getTracks:()=>[track]};}}});
  globalThis.MediaRecorder=class{
    static isTypeSupported(){return true;}
    state='inactive';mimeType='audio/webm';
    start(){this.state='recording';}
    stop(){this.state='inactive';this.onstop?.();}
  };
  function Fixture(){
    const [open,setOpen]=useState(false),[notes,setNotes]=useState(0),[activity,setActivity]=useState('idle');
    const close=useCallback(()=>setOpen(false),[]);
    return React.createElement(AssistantLauncher,{open,activity,onOpen:()=>setOpen(true),onClose:close,away:false,blocked:false},
      React.createElement(React.Fragment,null,
        React.createElement('button',{onClick:()=>setNotes(value=>value+1)},'Session '+notes),
        open&&React.createElement(VoiceDictation,{disabled:false,onText(){},onStatus:state=>setActivity(state==='listening'?'listening':'idle')})));
  }
  try{
    await ui.render(React.createElement(Fixture));
    const launcher=button('Open Cove. Ready');
    launcher.focus();
    assert.equal(document.activeElement,launcher);
    await act(async()=>launcher.click());
    assert.equal(considered,0);
    await act(async()=>button('Session 0').click());
    await act(async()=>button('Voice input').click());
    assert.equal(considered,1);
    assert.match(document.getElementById('pacifica-assistant').textContent,/Listening/);
    await act(async()=>{document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));});
    await act(async()=>idle());
    assert.equal(stops,1);
    assert.equal(document.getElementById('pacifica-assistant').hidden,true);
    assert.equal(document.activeElement,launcher);
    await act(async()=>launcher.click());
    assert.ok(button('Session 1'));
    assert.equal(considered,1);
  }finally{await ui.close();}
});

for (const {browser, supportedType, blobType, filename} of [
  {browser: 'Android Chrome', supportedType: 'audio/webm;codecs=opus', blobType: 'audio/webm;codecs=opus', filename: 'dictation.webm'},
  {browser: 'iOS Safari', supportedType: 'audio/mp4', blobType: 'audio/mp4;codecs=mp4a.40.2', filename: 'dictation.mp4'},
]) {
  test(browser + ' microphone adds an editable transcript and submits only after review', async () => {
    const ui = await setup();
    const oldStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: ui.window.localStorage});
    let stops = 0;
    Object.defineProperty(navigator, 'mediaDevices', {value: {getUserMedia: async ({audio}) => {
      assert.equal(audio, true);
      return {getTracks: () => [{stop() { stops++; }}]};
    }}});
    globalThis.MediaRecorder = class {
      static isTypeSupported(type) { return type === supportedType; }
      state = 'inactive';
      mimeType = '';
      constructor(_stream, {mimeType}) { assert.equal(mimeType, supportedType); }
      start() { this.state = 'recording'; }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({data: new Blob(['synthetic audio'], {type: blobType})});
        void this.onstop?.();
      }
    };
    const spoken = [];
    let playbackStops = 0;
    globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    globalThis.speechSynthesis = {speak: audio => spoken.push(audio.text), cancel: () => playbackStops++};
    const requests = [];
    globalThis.fetch = async (path, options) => {
      if (options?.method === 'POST') requests.push({path, body: options.body});
      if (path === '/api/ai/transcribe') return Response.json({text: 'Prepare a follow-up for Taylor'});
      if (path === '/api/ai/crm') return Response.json({summary: 'Draft ready', priorities: [], actions: [],
        draft: 'Hi Taylor, are you free for a quick call?', channel: 'sms', recipientIds: [5]});
      return Response.json({providerConfigured: true, configured: true, rules: []});
    };
    const props = {assistantName: 'Cove', visible: true, workspaceId: 'test', profile: defaultWorkspaceProfile,
      leads: [{id: 5, name: 'Taylor', phone: '8185550105', smsConsent: true}], recentCalls: [],
      onActivity(){}, onApply(){}, onCreateLead(){}, onOpen(){}, onCall(){}};
    try {
      function VoiceAssistant({callBusy}) {
        const [activity,onActivity]=useState('idle');
        return React.createElement(AssistantLauncher, {
          open: true, activity, onOpen(){}, onClose(){}, away: false, blocked: false,
        }, React.createElement(AiCommandCenter, {...props, callBusy, onActivity}));
      }
      const assistant = callBusy => React.createElement(VoiceAssistant,{callBusy});
      let sample=128, frame;
      if (browser==='Android Chrome') {
        globalThis.requestAnimationFrame=callback=>{frame=callback;return 1};
        ui.window.AudioContext=class {
          createAnalyser(){return {getByteTimeDomainData(buffer){buffer.fill(sample)}}}
          createMediaStreamSource(){return {connect(){}}}
          async close(){}
        };
      }
      await ui.render(assistant(false));
      assert.equal(document.getElementById('assistant-label').textContent, 'Cove');
      await act(async () => button('Voice input').click());
      assert.equal(button('Send to Cove').disabled, true);
      const mark=document.querySelector('#pacifica-assistant [data-cove-mark]');
      assert.equal(mark.dataset.coveActivity,'listening');
      if (browser==='Android Chrome') {
        frame(60);
        assert.equal(mark.style.getPropertyValue('--cove-level'),'0');
        sample=170;
        frame(120);
        assert.ok(Number(mark.style.getPropertyValue('--cove-level'))>0.8);
      }
      await act(async () => button('Finish recording').click());
      assert.equal(mark.style.getPropertyValue('--cove-level'),'');
      assert.equal(mark.dataset.coveActivity,'idle');
      assert.equal(stops, 1);
      assert.deepEqual(requests.map(request => request.path), ['/api/ai/transcribe']);
      const audio = requests[0].body.get('audio');
      assert.equal(audio.type, blobType.split(';')[0]);
      assert.equal(audio.name, filename);
      const input = document.querySelector('[aria-label="Message Cove"]');
      assert.equal(input.value, 'Prepare a follow-up for Taylor');
      await act(async () => {
        Object.getOwnPropertyDescriptor(ui.window.HTMLTextAreaElement.prototype, 'value').set.call(input, 'Draft a text for Taylor');
        input.dispatchEvent(new ui.window.Event('input', {bubbles: true}));
      });
      await act(async () => button('Send to Cove').click());
      assert.deepEqual(requests.map(request => request.path), ['/api/ai/transcribe', '/api/ai/crm']);
      assert.match(requests[1].body, /Draft a text for Taylor/);
      assert.equal(document.querySelector('.ai-assistant-message header b').textContent, 'Cove');
      assert.match(document.querySelector('[aria-label="Review message before sending"]').value, /Hi Taylor/);
      assert.deepEqual(spoken, []);
      await act(async () => button('Read aloud').click());
      assert.deepEqual(spoken, [document.querySelector('.ai-assistant-message p').textContent]);
      assert.ok(button('Stop playback'));
      assert.equal(mark.dataset.coveActivity,'speaking');
      await act(async () => button('Voice input').click());
      assert.equal(playbackStops, 1);
      assert.ok(button('Finish recording'));
      await ui.render(assistant(true));
      assert.equal(stops, 2);
      assert.equal(button('Voice input').disabled, true);
      assert.equal(button('Read aloud').disabled, true);
      assert.equal(requests.length, 2);
      await ui.render(assistant(false));
      navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Permission denied', 'NotAllowedError'); };
      await act(async () => button('Voice input').click());
      assert.equal(playbackStops, 1);
      assert.ok(button('Read aloud'));
      assert.match(document.querySelector('[role="alert"]').textContent, /Allow microphone access/);
      assert.equal(requests.length, 2);
    } finally {
      await ui.close();
      if (oldStorage) Object.defineProperty(globalThis, 'localStorage', oldStorage);
      else delete globalThis.localStorage;
    }
  });
}

test('Cove keeps what it is told as follow-ups without a model call', async () => {
  const ui = await setup();
  const visits = [];
  const requests = [];
  globalThis.fetch = async (url, options = {}) => {if (options.method === "POST") requests.push(String(url));return Response.json({});};
  Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: ui.window.localStorage});
  try {
    await ui.render(React.createElement(AiCommandCenter, {workspaceId:'test-workspace',activeLine:'life',leads:[],recentCalls:[],profile:defaultWorkspaceProfile,visible:true,
      onNavigate:view=>visits.push(view),onQuoter:id=>visits.push(id),onActivity(){},onApply(){},onCreateLead(){},onCall(){},onOpen(){}}));
    assert.ok(document.querySelector('.cove-list'), 'opens on the follow-ups board, not a chat');
    const field = document.querySelector('textarea[aria-label="Message Cove"]');
    await act(async()=>{Object.getOwnPropertyDescriptor(ui.window.HTMLTextAreaElement.prototype,'value').set.call(field,'Remind me to send Dan the Hartford PDF tomorrow at 2');field.dispatchEvent(new ui.window.Event('input',{bubbles:true}));});
    await act(async()=>button('Send to Cove').click());
    assert.match(document.querySelector('.cove-notice').textContent, /Added to your follow-ups: Send Dan the Hartford PDF · tomorrow at 2:00/);
    await act(async()=>[...document.querySelectorAll('.cove-tabs button')].find(node=>node.textContent==='Later').click());
    assert.ok([...document.querySelectorAll('.cove-card strong')].some(node=>node.textContent==='Send Dan the Hartford PDF'));
    assert.equal(JSON.parse(ui.window.localStorage.getItem('pacifica:cove-tasks:test-workspace'))[0].due.endsWith('T14:00'), true, 'kept on this device until secure storage is set up');
    await act(async()=>button('Open AI tools').click());
    await act(async()=>button('Open quoter').click());
    assert.deepEqual(visits,['quoter']);
    assert.equal(requests.filter(path=>path==='/api/ai/crm').length,0);
  } finally {await ui.close();}
});

test('the floating assistant keeps an explicit display name', async () => {
  const ui = await setup();
  try {
    await ui.render(React.createElement(AssistantLauncher, {
      name: 'Custom Assistant', open: true, activity: 'idle', onOpen(){}, onClose(){}, away: false, blocked: false,
    }));
    assert.equal(document.getElementById('assistant-label').textContent, 'Custom Assistant');
    assert.ok(button('Close Custom Assistant'));
  } finally {
    await ui.close();
  }
});
test('Quoter opens contact details, accepts customer limits and reopens the same saved draft',async()=>{
  const ui=await setup();let rows=[];
  const render=(request,key='stable')=>ui.render(React.createElement(CarrierWorkspace,{key,scope:'test/agent',visible:true,
    contacts:[{id:4,name:'Sample Person',phone:'2025550104'}],request}));
  const select=async(element,value)=>{await act(async()=>{element.value=value;element.dispatchEvent(new ui.window.Event('change',{bubbles:true}));});};
  const control=label=>document.querySelector(`select[aria-label="${label}"]`);
  try{
    globalThis.fetch=async(url,options)=>{
      const id=new URL(url,'https://example.test').searchParams.get('id');
      if(options?.method==='PUT'){
        const item=JSON.parse(options.body);
        rows=saveWorksheet(rows,item.id,item.revision,worksheetFields(item.fields),new Date().toISOString());
        return Response.json(rows.find(row=>row.id===item.id));
      }
      return Response.json(id?rows.find(row=>row.id===id):{rows:rows.map(worksheetSummary)});
    };
    await render({id:'quoter',serial:1,leadId:4});
    assert.equal(document.querySelector('input[type=tel]').value,'2025550104');
    for(const [label,value] of [['Bodily injury','$100,000 / $300,000'],['Property damage','$50,000'],['Comprehensive','$250'],['Collision','$500'],['Towing and labor','$50'],['Medical payments','$5,000']])await select(control(label),value);
    assert.match(document.querySelector('[aria-label="Requested coverage"]').textContent,/100,000 \/ \$300,000/);
    await act(async()=>button('Save quote draft').click());
    assert.equal(rows.length,1);assert.equal(rows[0].fields.contactId,4);assert.equal(rows[0].revision,1);
    await render(null,'reloaded');
    await act(async()=>[...document.querySelectorAll('aside[aria-label="Saved quotes"] nav button')].find(item=>item.textContent.includes('Sample Person')).click());
    assert.equal(control('Property damage').value,'$50,000');assert.equal(control('Towing and labor').value,'$50');
    assert.equal(document.querySelector('input[placeholder="Customer name"]').value,'Sample Person');
    await select(control('Bodily injury'),'$250,000 / $500,000');
    await act(async()=>button('New quote').click());await act(async()=>button('Keep editing').click());
    assert.equal(control('Bodily injury').value,'$250,000 / $500,000');
    await act(async()=>button('Save quote draft').click());assert.equal(rows[0].revision,2);
  }finally{await ui.close();}
});

test('on a computer Cove docks on the left (resizable), opens as a full page, and pops out to a movable window that minimizes to a corner',async()=>{
  const ui=await setup();
  function Fixture(){
    const [open,setOpen]=useState(false);
    return React.createElement(React.Fragment,null,
      React.createElement('button',{type:'button'},'Page button'),
      React.createElement(AssistantLauncher,{open,activity:'idle',onOpen:()=>setOpen(true),onClose:useCallback(()=>setOpen(false),[]),away:false,blocked:false},
        React.createElement('textarea',{'aria-label':'Message Cove'})));
  }
  const pointer=(target,type,x,y)=>target.dispatchEvent(new ui.window.MouseEvent(type,{bubbles:true,clientX:x,clientY:y,button:0}));
  try{
    ui.window.innerWidth=1440;ui.window.innerHeight=900;
    await ui.render(React.createElement(Fixture));
    await act(async()=>button('Open Cove. Ready').click());
    const panel=document.getElementById('pacifica-assistant');
    assert.equal(panel.hidden,false);
    assert.equal(panel.getAttribute('aria-modal'),'false','not a modal: the page behind stays usable');
    assert.equal(document.querySelector('[class*="scrim"]'),null);
    assert.notEqual(document.body.style.overflow,'hidden');
    assert.equal(document.activeElement.getAttribute('aria-label'),'Message Cove');
    // Opens docked on the left, full height, and pushes the page over by its width.
    assert.equal(panel.dataset.mode,'dock');
    assert.equal(document.documentElement.dataset.cove,'dock');
    assert.deepEqual([panel.style.left,panel.style.top,panel.style.bottom,panel.style.width],['12px','12px','12px','480px']);
    assert.equal(document.documentElement.style.getPropertyValue('--cove-push'),'490px');
    // Drag the right edge to resize; the width is remembered.
    const edge=panel.querySelector('[role="separator"][data-cove-grip]');
    await act(async()=>{pointer(edge,'pointerdown',492,400);pointer(edge,'pointermove',692,400);pointer(edge,'pointerup',692,400);});
    assert.equal(panel.style.width,'680px');
    assert.equal(ui.window.localStorage.getItem('pacifica.cove.dock.width'),'680');
    assert.equal(document.documentElement.style.getPropertyValue('--cove-push'),'690px');
    // Full page fills the work area.
    await act(async()=>button('Open Cove as a full page').click());
    assert.equal(panel.dataset.mode,'page');
    assert.deepEqual([panel.style.left,panel.style.right,panel.style.width],['12px','12px','auto']);
    assert.equal(panel.querySelector('[role="separator"]'),null);
    // Pop out: the old movable window, docked on the right, follows a drag of its top bar.
    await act(async()=>button('Pop out Cove').click());
    assert.equal(panel.dataset.mode,'float');
    assert.equal(document.documentElement.dataset.cove,undefined,'a floating window does not push the page');
    assert.deepEqual([panel.style.left,panel.style.top,panel.style.width,panel.style.height],['766px','12px','662px','876px']);
    const bar=panel.querySelector('h2').closest('div').parentElement;
    await act(async()=>{pointer(bar,'pointerdown',1100,210);pointer(bar,'pointermove',700,110);pointer(bar,'pointerup',700,110);});
    assert.deepEqual([panel.style.left,panel.style.top],['366px','12px']);
    assert.deepEqual(JSON.parse(ui.window.localStorage.getItem('pacifica.cove.frame.v2')),{x:366,y:12,w:662,h:876});
    // Resize from the corner grip, never smaller than the minimum.
    const grip=panel.querySelector('[data-cove-grip]');
    await act(async()=>{pointer(grip,'pointerdown',1000,770);pointer(grip,'pointermove',600,500);pointer(grip,'pointerup',600,500);});
    assert.deepEqual([panel.style.width,panel.style.height],['340px','606px']);
    // Clicking the page leaves Cove open.
    await act(async()=>button('Page button').click());
    assert.equal(panel.hidden,false);
    // Minimize keeps the chat (still mounted) as a small bar in the corner; clicking the bar restores it.
    await act(async()=>button('Minimize Cove').click());
    assert.equal(panel.dataset.minimized,'true');assert.equal(panel.style.right,'24px');
    assert.ok(panel.querySelector('textarea'));
    await act(async()=>{pointer(bar,'pointerdown',1300,860);pointer(bar,'pointerup',1300,860);});
    assert.equal(panel.dataset.minimized,'false');assert.equal(panel.style.left,'366px');
    assert.equal(ui.window.localStorage.getItem('pacifica.cove.mode'),'float','the last mode is remembered');
  }finally{await ui.close();}
});

test('mail opens with the last inbox from this device, then refreshes it', async () => {
  const ui = await setup();
  const {readMailCache, clearMailCache} = await import('../../app/components/connected/mail-cache.ts');
  const now = Date.now();
  const row = (id, subject) => ({id, subject, sender: 'Ana <ana@example.test>', at: now, preview: '', unread: false, starred: false, folders: [], inbox: true, sent: false,
    hasAttachments: false, connection: 'google-account', source: 'src-' + id, account: 'me@example.test', provider: 'google'});
  let release;
  const gate = new Promise(resolve => {release = resolve;});
  globalThis.fetch = async (path) => {
    if (path === '/api/connected/accounts') return Response.json({
      accounts: [{id: 'google-account', provider: 'google', email: 'me@example.test', enabled: {mail: true}, actions: [], folders: []}],
      preferences: {view: 'inbox', selected: []}, providers: {storage: true, google: true, microsoft: false, icloud: {mail: false, calendar: false}},
    });
    await gate;
    return Response.json({rows: [row('2', 'Fresh mail')], coverage: []});
  };
  const scope = '["ws","member"]';
  try {
    // First visit: placeholders, not an empty panel.
    await ui.render(React.createElement(ConnectedMail, {onSettings() {}, cacheScope: scope}));
    assert.ok(document.querySelector('[aria-label="Loading mail"]'));
    assert.doesNotMatch(document.body.textContent, /Loading mail…/);
    await act(async () => {release(); await gate; await idle();});
    assert.match(document.querySelector('[aria-label="Messages"]').textContent, /Fresh mail/);
    assert.equal(readMailCache(scope).page.rows[0].subject, 'Fresh mail');
    await ui.render(React.createElement('div'));

    // Next visit: the saved inbox shows at once while the network is still pending.
    let hold;
    const pending = new Promise(resolve => {hold = resolve;});
    const before = globalThis.fetch;
    globalThis.fetch = async (path, options) => path === '/api/connected/accounts' ? before(path, options) : (await pending, Response.json({rows: [row('3', 'Newest mail')], coverage: []}));
    await ui.render(React.createElement(ConnectedMail, {onSettings() {}, cacheScope: scope}));
    assert.match(document.querySelector('[aria-label="Messages"]').textContent, /Fresh mail/);
    assert.equal(document.querySelector('[aria-label="Loading mail"]'), null);
    assert.equal(button('Inbox').getAttribute('aria-pressed'), 'true');
    await act(async () => {hold(); await pending; await idle();});
    assert.match(document.querySelector('[aria-label="Messages"]').textContent, /Newest mail/);

    // Another person's scope never sees it, and log out wipes it.
    assert.equal(readMailCache('["ws","other"]'), null);
    clearMailCache();
    assert.equal(readMailCache(scope), null);
  } finally {await ui.close();}
});

test('coming back to Email asks only for mail newer than the list on screen and adds it on top', async () => {
  const ui = await setup();
  const now = Date.now();
  const row = (id, subject, at) => ({id, subject, sender: 'Ana <ana@example.test>', at, preview: '', unread: false, starred: false, folders: [], inbox: true, sent: false,
    hasAttachments: false, connection: 'google-account', source: 'src-' + id, account: 'me@example.test', provider: 'google'});
  const requests = [];
  let answer = {rows: [row('1', 'Older mail', now - 3600e3), row('2', 'Recent mail', now - 600e3)], coverage: [], next: 'more'};
  globalThis.fetch = async (path) => {
    if (path === '/api/connected/accounts') return Response.json({
      accounts: [{id: 'google-account', provider: 'google', email: 'me@example.test', enabled: {mail: true}, actions: [], folders: []}],
      preferences: {view: 'inbox', selected: []}, providers: {storage: true, google: true, microsoft: false, icloud: {mail: false, calendar: false}},
    });
    requests.push(String(path));
    return Response.json(answer);
  };
  const props = {onSettings() {}, cacheScope: '["ws","incremental"]'};
  const subjects = () => [...document.querySelectorAll('[aria-label="Messages"] button')].map(item => item.textContent).join(' | ');
  try {
    await ui.render(React.createElement(ConnectedMail, {...props, visible: true}));
    await act(async () => {await idle();});
    assert.equal(requests.length, 1);
    assert.doesNotMatch(requests[0], /since=/, 'the first read is a full one');
    await ui.render(React.createElement(ConnectedMail, {...props, visible: false}));
    answer = {rows: [row('3', 'Brand new mail', now)], coverage: []};
    await ui.render(React.createElement(ConnectedMail, {...props, visible: true}));
    await act(async () => {await idle();});
    assert.equal(requests.length, 2);
    assert.match(requests[1], new RegExp('since=' + (now - 600e3)), 'asks only for mail after the newest row');
    const text = subjects();
    assert.ok(text.indexOf('Brand new mail') >= 0 && text.indexOf('Brand new mail') < text.indexOf('Recent mail'), 'new mail on top');
    assert.match(text, /Older mail/, 'rows already shown stay');
  } finally {await ui.close();}
});

test('the mail list query turns since into an after-date with a minute of overlap', async () => {
  const {makeQuery} = await import('../../app/lib/connected/service.ts');
  const since = Date.now() - 3600e3;
  assert.equal(makeQuery(new URLSearchParams({view: 'inbox', since: String(since)})).after, since - 60000);
  assert.equal(makeQuery(new URLSearchParams({view: 'inbox', since: '1'})).after, undefined, 'ancient values are ignored');
  assert.equal(makeQuery(new URLSearchParams({view: 'inbox'})).after, undefined);
});

test('Life and Home & Auto show distinct questions and retain edits across line changes',async()=>{
 const ui=await setup();
 const render=line=>ui.render(React.createElement(CarrierWorkspace,{scope:'fixture/lines',line,visible:true,request:null}));
 const desk=()=>[...document.querySelectorAll('[data-auto-worksheet]')].find(el=>!el.closest('[hidden]'));
 const select=async(label,value)=>{const el=desk().querySelector('select[aria-label="'+label+'"]');await act(async()=>{el.value=value;el.dispatchEvent(new ui.window.Event('change',{bubbles:true}));});};
 try{
  const calls=[];
  globalThis.fetch=async(url,init)=>{if(init?.method==='POST'){calls.push(JSON.parse(init.body));return Response.json({status:'no-match',results:[]});}return Response.json({rows:[]});};
  await render('life');assert.match(desk().textContent,/Life coverage/);assert.doesNotMatch(desk().textContent,/Street address|ZIP code|Bodily injury|Vehicle & term/);
  assert.doesNotMatch(desk().textContent,/Insurance Toolkits/);assert.match(desk().textContent,/Compare life rates/);
  await select('Product','Term life');await select('Quote by','Premium budget');
  assert.match(desk().textContent,/premium budget \(\$\)/i);assert.match(desk().textContent,/Return of premium/);
  await act(async()=>button('Open review notes').click());
  const notes=desk().querySelector('[data-private-review] textarea');notes.value='Synthetic private review text';
  assert.equal(notes.getAttribute('spellcheck'),'false');assert.equal(notes.name,'');
  await act(async()=>button('Check rates').click());assert.equal(calls.length,1);assert.doesNotMatch(JSON.stringify(calls),/Synthetic private review text/);
  await act(async()=>button('Clear and close review').click());await act(async()=>button('Open review notes').click());
  assert.equal(desk().querySelector('[data-private-review] textarea').value,'');assert.equal(calls[0].life.product,'Term life');
  assert.match(desk().textContent,/No approved rate matches/);assert.doesNotMatch(desk().textContent,/\$[0-9]/);
  await act(async()=>button('Add carrier quote').click());assert.ok(desk().querySelector('input[aria-label="Rate sheet or illustration reference"]'));
  await render('home-auto');assert.match(desk().textContent,/Street address.*ZIP code.*Driver.*Get quote/);assert.doesNotMatch(desk().textContent,/Life coverage/);
  await select('Collision','$500');
  await render('life');assert.equal(desk().querySelector('[aria-label="Product"]').value,'Term life');
  await render('home-auto');assert.equal(desk().querySelector('[aria-label="Collision"]').value,'$500');
 }finally{await ui.close();}
});

test('an open Cove meeting gains its Join action in place and reports resolved scheduling work',async()=>{
  const ui=await setup();
  try{
    const {useCoveFollowups,CoveFollowupList,countsFor}=await import('../../app/components/CoveFollowups.tsx');
    let stage=0;
    const queries=[];
    const now=Date.now();
    const event={id:'fixture',connection:'work',calendar:'primary',title:'Oak Group meeting',response:'needsAction',
      start:new Date(now-1000).toISOString(),end:new Date(now+3600000).toISOString()};
    const task={id:'net-id',source:'email',kind:'meeting',level:'action',title:'Find Oak Group meeting link',at:now-3600000,
      summary:'Check the invitation',evidence:'Find a link',from:'Lee',createdAt:now-3600000,updatedAt:now,status:'open'};
    globalThis.fetch=async input=>{
      const url=new URL(String(input),ui.window.location.href);
      if(url.pathname==='/api/ai/tasks')return Response.json({ready:true,tasks:[]});
      if(url.pathname==='/api/ai/net')return Response.json(stage?{enabled:true,items:[],closed:[{...task,status:'done',resolution:{reason:'link',start:event.start}}]}:{enabled:true,items:[task],closed:[]});
      if(url.pathname==='/api/connected/calendars'){
        queries.push(url.searchParams.get('since'));
        if(stage===2)return Response.json({unchanged:true});
        return Response.json({revision:stage?'two':'one',events:[{...event,source:'rotated-'+stage,
          ...(stage?{meeting:'https://meet.google.com/aaa-bbbb-ccc',linkChangedAt:now}:{})}]});
      }
      throw Error('Unexpected request');
    };
    function Board(){
      const state=useCoveFollowups({visible:true,workspaceId:'work',calendar:true});
      return React.createElement('div',{'data-count':countsFor(state).meetings},React.createElement(CoveFollowupList,
        {view:'meetings',state,handlers:{},language:'en-US',working:[],onOpenSource:()=>{},onAsk:()=>{}}));
    }
    await ui.render(React.createElement(Board));
    await act(idle);
    const meeting=[...document.querySelectorAll('.cove-card')].find(node=>node.querySelector('strong')?.textContent===event.title);
    await act(async()=>meeting.click());
    assert.equal(document.querySelector('.cove-inspector a'),null);
    assert.equal(document.querySelector('[data-count]').dataset.count,'2');
    const back=()=>act(async()=>{document.dispatchEvent(new ui.window.Event('visibilitychange'));await idle();});
    stage=1;await back();
    assert.equal(document.querySelector('.cove-inspector a').href,'https://meet.google.com/aaa-bbbb-ccc');
    assert.match(document.body.textContent,/Join link updated/);
    assert.match(document.body.textContent,/RSVP pending/);
    assert.equal(document.querySelector('[data-count]').dataset.count,'1');
    assert.match(document.querySelector('[role=status]').textContent,/Moved to Done/);
    stage=2;await back();
    assert.deepEqual(queries,[null,'one','two']);
    assert.ok(document.querySelector('.cove-inspector a'));
    await act(async()=>button('View').click());
    assert.match(document.querySelector('.cove-inspector').textContent,/Join link available/);
    assert.ok(button('Reopen'));
  }finally{await ui.close();}
});

test('Follow-ups open on one thing to start with; finishing it saves every combined email and can be undone',async()=>{
  const ui=await setup();
  try{
    const {useCoveFollowups,CoveFollowupList}=await import('../../app/components/CoveFollowups.tsx');
    const now=Date.now(),posts=[];
    const item=(id,title,days,extra={})=>({id:'email:'+id,source:'email',kind:'reply',level:'action',title,summary:'',evidence:'',from:'Sam',at:now-days*86400000,mailSource:id,status:'open',createdAt:now,updatedAt:now,...extra});
    let items=[item('one','Newest',0),item('two','Oldest',12),item('three','Oldest',13),item('four','Middle',3)],closed=[];
    globalThis.fetch=async(input,options={})=>{
      const url=new URL(String(input),ui.window.location.href);
      if(url.pathname==='/api/ai/tasks')return Response.json({ready:true,tasks:[]});
      if(url.pathname!=='/api/ai/net')throw Error('Unexpected request');
      if(options.method==='POST'){
        const {id,status}=JSON.parse(options.body);posts.push([id,status]);
        const all=[...items,...closed].map(row=>row.id===id?{...row,status}:row);
        items=all.filter(row=>row.status==='open');closed=all.filter(row=>row.status!=='open');
      }
      return Response.json({enabled:true,items,closed});
    };
    function Board(){
      const state=useCoveFollowups({visible:true,workspaceId:'work',calendar:false});
      return React.createElement(CoveFollowupList,{view:'followups',state,handlers:{},language:'en-US',working:[],onOpenSource:()=>{},onAsk:()=>{}});
    }
    await ui.render(React.createElement(Board));await act(idle);
    const hero=()=>document.querySelector('.cove-hero h2').textContent;
    const cards=()=>[...document.querySelectorAll('.cove-card strong')].map(node=>node.textContent);
    assert.equal(hero(),'Oldest');
    assert.deepEqual(cards(),['Middle','Newest']);
    assert.match(document.querySelector('.cove-hero').textContent,/Waiting 13 days/);
    await act(async()=>button('Not now').click());
    assert.equal(hero(),'Middle');
    await act(async()=>{button('Mark “Oldest” done').click();await idle();});
    assert.deepEqual(posts,[['email:two','done'],['email:three','done']]);
    assert.ok(!document.querySelector('.cove-list').textContent.includes('Start hereOldest'));
    assert.equal(document.querySelector('.cove-ring b')?.textContent??'2','2');
    await act(async()=>{button('Undo').click();await idle();});
    assert.deepEqual(posts.slice(2),[['email:two','open'],['email:three','open']]);
    assert.ok(cards().includes('Oldest'));
  }finally{await ui.close();}
});
