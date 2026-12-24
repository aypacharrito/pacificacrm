const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("pacificaDesktop",{
  isDesktop:true,
  pairArchon:code=>ipcRenderer.invoke("pacifica:archon-pair",code),
  researchArchon:text=>ipcRenderer.invoke("pacifica:archon-research",text),
  localWriting:{device:()=>ipcRenderer.invoke("pacifica:writing-device"),proofread:draft=>ipcRenderer.invoke("pacifica:proofread-local",draft)},
  getSystemAppearance:()=>ipcRenderer.invoke('pacifica:system-appearance'),
  onSystemAppearance:callback=>{if(typeof callback!=='function')return ()=>{};const handler=(_event,value)=>callback(value);ipcRenderer.on('pacifica:system-appearance',handler);return ()=>ipcRenderer.removeListener('pacifica:system-appearance',handler)},
  carrierTabs:{
    directNatGen:true,
    select:(id,scope,portal)=>ipcRenderer.invoke('pacifica:carrier-select',id,scope,portal),
    warm:(items,scope)=>ipcRenderer.invoke('pacifica:carrier-warm',items,scope),
    signIn:{
      directNatGen:true,
      status:(id,scope,portal)=>ipcRenderer.invoke('pacifica:carrier-signin',id,scope,portal),
      save:(id,scope,portal,login)=>ipcRenderer.invoke('pacifica:carrier-signin-save',id,scope,portal,login),
      remove:(id,scope,portal)=>ipcRenderer.invoke('pacifica:carrier-signin-remove',id,scope,portal),
    },
    bounds:(id,value)=>ipcRenderer.invoke('pacifica:carrier-bounds',id,value),
    action:(id,name)=>ipcRenderer.invoke('pacifica:carrier-action',id,name),
    // Reads the agent's own policies at these carriers, in a hidden page with the saved sign-in.
    watched:['national-general'],
    watch:(id,scope,portal,request)=>ipcRenderer.invoke('pacifica:carrier-watch',id,scope,portal,request),
    openBedrock:()=>ipcRenderer.invoke('pacifica:carrier-bedrock'),
    quote:(id,name,value)=>ipcRenderer.invoke('pacifica:carrier-quote-action',id,name,value),
    onState:callback=>{
      if(typeof callback!=='function')return ()=>{};
      const receive=(_event,state)=>callback(state);
      ipcRenderer.on('pacifica:carrier-state',receive);
      return ()=>ipcRenderer.removeListener('pacifica:carrier-state',receive);
    }
  },
  connectedBrowser:{
    onReturn:callback=>{
      if(typeof callback!=='function')return ()=>{};
      const handler=()=>callback();
      ipcRenderer.on('pacifica:page-return',handler);
      return ()=>ipcRenderer.removeListener('pacifica:page-return',handler);
    },
    open:(url,workspaceId)=>ipcRenderer.invoke('pacifica:page-open',url,workspaceId),
    bounds:value=>ipcRenderer.invoke('pacifica:page-bounds',value),
    action:name=>ipcRenderer.invoke('pacifica:page-action',name),
    capture:()=>ipcRenderer.invoke('pacifica:page-capture'),
    close:()=>ipcRenderer.invoke('pacifica:page-close'),
    onState:callback=>{if(typeof callback!=='function')return ()=>{};const handler=(_event,state)=>callback(state);ipcRenderer.on('pacifica:page-state',handler);return ()=>ipcRenderer.removeListener('pacifica:page-state',handler)},
  },
  socialSignIn:{
    start:provider=>ipcRenderer.invoke('pacifica:social-start',provider),
    bounds:value=>ipcRenderer.invoke('pacifica:social-bounds',value),
    cancel:()=>ipcRenderer.invoke('pacifica:social-cancel'),
  },
  localFiles:{find:input=>ipcRenderer.invoke("pacifica:files-find",input),open:id=>ipcRenderer.invoke("pacifica:files-open",id,false),reveal:id=>ipcRenderer.invoke("pacifica:files-open",id,true)},
  // Bedrock skill tools on this PC. The token goes to the main process once and is never readable from the page.
  bedrock:{
    status:()=>ipcRenderer.invoke("pacifica:bedrock-status"),
    connect:token=>ipcRenderer.invoke("pacifica:bedrock-connect",String(token||"")),
    disconnect:()=>ipcRenderer.invoke("pacifica:bedrock-disconnect"),
    tools:()=>ipcRenderer.invoke("pacifica:bedrock-tools"),
    call:(name,args)=>ipcRenderer.invoke("pacifica:bedrock-call",String(name||""),args&&typeof args==="object"?args:{}),
  },
  // Learn from links: videos go to Videos\\Cove Videos on this PC; the page gets the words and file names, never a path.
  links:{
    video:url=>ipcRenderer.invoke("pacifica:link-video",String(url||"")),
    page:url=>ipcRenderer.invoke("pacifica:link-page",String(url||"")),
    saveNote:(name,text)=>ipcRenderer.invoke("pacifica:link-note",String(name||""),String(text||"")),
    readNote:name=>ipcRenderer.invoke("pacifica:link-read-note",String(name||"")),
    open:name=>ipcRenderer.invoke("pacifica:link-open",String(name||""),false),
    reveal:name=>ipcRenderer.invoke("pacifica:link-open",String(name||""),true),
    openFolder:()=>ipcRenderer.invoke("pacifica:link-folder"),
    stop:()=>ipcRenderer.invoke("pacifica:link-stop"),
    onProgress:callback=>{if(typeof callback!=="function")return ()=>{};const handler=(_event,state)=>callback({url:String(state?.url||""),text:String(state?.text||"")});ipcRenderer.on("pacifica:link-progress",handler);return ()=>ipcRenderer.removeListener("pacifica:link-progress",handler)},
  },
  // One other Windows app at a time. The main process asks David for approvals; the page can't answer for him.
  apps:{
    status:()=>ipcRenderer.invoke("pacifica:apps-status"),
    tools:()=>ipcRenderer.invoke("pacifica:apps-tools"),
    call:(name,args)=>ipcRenderer.invoke("pacifica:apps-call",String(name||""),args&&typeof args==="object"?args:{}),
    stop:()=>ipcRenderer.invoke("pacifica:apps-stop"),
  },
  openInBrowser:url=>ipcRenderer.invoke("pacifica:open-in-browser",String(url||"")),
  openCalendarBrowser:()=>ipcRenderer.invoke("pacifica:open-calendar-browser"),
  supportsDesktopWrapUp:true,
  supportsAtomicCallState:true,
  onOverlayError:callback=>{if(typeof callback!=="function")return ()=>{};const handler=(_event,message)=>callback(String(message||""));ipcRenderer.on("pacifica:overlay-error",handler);return ()=>ipcRenderer.removeListener("pacifica:overlay-error",handler)},
  notifyMessage:message=>ipcRenderer.send("pacifica:message-state",message),
  onMessageAction:callback=>{if(typeof callback!=="function")return ()=>{};const handler=(_event,message)=>callback(message);ipcRenderer.on("pacifica:message-open",handler);return ()=>ipcRenderer.removeListener("pacifica:message-open",handler)},
  platform:process.platform,
  getVersion:()=>ipcRenderer.invoke("pacifica:desktop-version"),
  getUpdateStatus:()=>ipcRenderer.invoke("pacifica:update-status"),
  checkForUpdates:()=>ipcRenderer.invoke("pacifica:update-check"),
  installUpdate:()=>ipcRenderer.invoke("pacifica:update-install"),
  onUpdateState:callback=>{if(typeof callback!=="function")return ()=>{};const handler=(_event,state)=>callback(state);ipcRenderer.on("pacifica:update-state",handler);return ()=>ipcRenderer.removeListener("pacifica:update-state",handler)},
  syncCallState:state=>ipcRenderer.invoke("pacifica:sync-call-state",state),
  onOverlayStatus:callback=>{if(typeof callback!=="function")return ()=>{};const handler=(_event,state)=>callback(state);ipcRenderer.on("pacifica:overlay-status",handler);return ()=>ipcRenderer.removeListener("pacifica:overlay-status",handler)},
  setCallState:(state)=>ipcRenderer.send("pacifica:call-state",state),
  onCallAction:(callback)=>{
    if(typeof callback!=="function")return ()=>{};
    const handler=(_event,action)=>callback(action);
    ipcRenderer.on("pacifica:call-action",handler);
    return ()=>ipcRenderer.removeListener("pacifica:call-action",handler);
  },
  onWrapAction:(callback)=>{
    if(typeof callback!=="function")return ()=>{};
    const handler=(_event,action)=>callback(action);
    ipcRenderer.on("pacifica:wrap-action",handler);
    return ()=>ipcRenderer.removeListener("pacifica:wrap-action",handler);
  },
  enterCallOverlay:()=>ipcRenderer.invoke("pacifica:enter-call-overlay"),
  exitCallOverlay:()=>ipcRenderer.invoke("pacifica:exit-call-overlay"),
  showMainWindow:()=>ipcRenderer.invoke("pacifica:show-main-window"),
  // Always-on Cove: the floating bubble asks this signed-in page, which answers with its own Cove.
  cove:{
    ready:(value=true)=>ipcRenderer.send("pacifica:cove-ready",value!==false),
    activity:state=>ipcRenderer.send("pacifica:cove-activity",String(state||"idle")),
    reply:value=>ipcRenderer.send("pacifica:cove-reply",{id:String(value?.id||""),text:String(value?.text||"").slice(0,6000),review:value?.review===true,error:value?.error===true}),
    onAsk:callback=>{if(typeof callback!=="function")return ()=>{};const handler=(_event,value)=>callback({id:String(value?.id||""),text:String(value?.text||"")});ipcRenderer.on("pacifica:cove-ask",handler);return ()=>ipcRenderer.removeListener("pacifica:cove-ask",handler)},
    onBubble:callback=>{if(typeof callback!=="function")return ()=>{};const handler=(_event,value)=>callback(value===true);ipcRenderer.on("pacifica:cove-bubble",handler);return ()=>ipcRenderer.removeListener("pacifica:cove-bubble",handler)},
    onOpen:callback=>{if(typeof callback!=="function")return ()=>{};const handler=()=>callback();ipcRenderer.on("pacifica:cove-open",handler);return ()=>ipcRenderer.removeListener("pacifica:cove-open",handler)},
  },
});

// Native window controls share the CRM header. Auth screens get a quiet drag strip.
window.addEventListener("DOMContentLoaded",()=>{
  const style=document.createElement("style");
  style.textContent=`
    #pacifica-window-bar[hidden],#pacifica-desktop-update[hidden]{display:none!important}
    #pacifica-desktop-update{width:28px;height:28px;padding:4px!important;background:transparent!important}
    #pacifica-desktop-update img{width:20px;height:20px;object-fit:contain}
    #pacifica-desktop-update[data-working="true"] img{animation:pacifica-native-spin 2s linear infinite}
    @keyframes pacifica-native-spin{to{transform:rotate(360deg)}}
    @media(prefers-reduced-motion:reduce){#pacifica-desktop-update img{animation:none!important}}
    html[data-desktop-chrome="fallback"]{padding-top:60px!important}
    html[data-desktop-chrome="integrated"]{padding-top:0!important}
    #pacifica-window-bar{position:fixed;inset:0 0 auto;height:60px;z-index:2147483647;background:var(--ps-bg,#f3f5f1);color:var(--ps-text,#32423b);-webkit-app-region:drag;display:flex;align-items:center;gap:8px;padding:0 150px 0 16px;font:500 12px system-ui}
    html[data-desktop-chrome="integrated"][data-theme] .app-shell[data-pacifica-workspace] .workspace>.topbar{min-height:60px!important;height:60px!important;padding-right:var(--pacifica-caption-inset,154px)!important;background:var(--desk-bg)!important;-webkit-app-region:drag}
    #pacifica-window-bar{background:#f5f5f7}html[data-theme="dark"] #pacifica-window-bar{background:#000}
    html[data-desktop-chrome] .topbar :is(button,a,input,select,textarea,label,summary,[role="button"]),#pacifica-desktop-update{-webkit-app-region:no-drag}
    html[data-desktop-chrome="integrated"] .topbar .lead-line-switch{margin-inline:auto!important}
    html[data-desktop-chrome="integrated"] .topbar .top-actions{justify-content:flex-end}
  `;
  document.head.appendChild(style);
  const bar=document.createElement("div");bar.id="pacifica-window-bar";document.body.appendChild(bar);
  const update=document.createElement('button');update.id='pacifica-desktop-update';update.hidden=true;update.textContent='Update available';update.style.cssText='-webkit-app-region:no-drag;border:0;border-radius:8px;padding:8px 10px;background:rgba(148,174,158,.16);color:inherit;cursor:pointer;font:inherit';bar.appendChild(update);
  document.documentElement.dataset.captionSurface='workspace';
  const caption=window.navigator.windowControlsOverlay;
  const measureCaption=()=>{
    const area=caption?.getTitlebarAreaRect?.();
    const right=area&&area.width>0?Math.ceil(window.innerWidth-area.x-area.width):0;
    document.documentElement.style.setProperty('--pacifica-caption-inset',right>0?`${right+12}px`:'154px');
  };
  measureCaption();caption?.addEventListener('geometrychange',measureCaption);
  window.addEventListener('resize',measureCaption);
  let header=null;
  const syncChrome=()=>{
    if(document.querySelector('[data-quiet-update]'))update.hidden=true;
    const next=header?.isConnected?header:document.querySelector('.app-shell .workspace>.topbar');
    const mode=next?'integrated':'fallback';
    if(header===next&&document.documentElement.dataset.desktopChrome===mode&&update.isConnected)return;
    header=next;document.documentElement.dataset.desktopChrome=mode;bar.hidden=Boolean(header);
    (header?.querySelector('.top-actions')||header||bar).appendChild(update);
  };
  new MutationObserver(syncChrome).observe(document.body,{childList:true,subtree:true});syncChrome();
  let phase='idle';const render=state=>{if(!state)return;phase=state.phase;update.hidden=Boolean(document.querySelector('[data-quiet-update]'))||!['checking','downloading','ready','installing','error'].includes(phase)||(phase==='error'&&!state.version);update.disabled=['checking','downloading','installing'].includes(phase);update.dataset.working=String(['checking','downloading','ready','installing'].includes(phase));update.title=state.message||'Updating Pacifica quietly; workspace data is preserved';update.setAttribute('aria-label',phase==='error'?'Retry Pacifica update':'Pacifica update status');update.replaceChildren();const icon=document.createElement('img');icon.src='/pacifica-mark.png';icon.alt='';update.appendChild(icon);};
  ipcRenderer.on('pacifica:update-state',(_event,state)=>render(state));ipcRenderer.invoke('pacifica:update-status').then(render).catch(()=>{});
  update.onclick=()=>ipcRenderer.invoke(phase==='ready'?'pacifica:update-install':'pacifica:update-check').catch(()=>{});
  const syncTheme=()=>ipcRenderer.send("pacifica:theme",document.documentElement.dataset.theme==="dark"?"dark":"light");
  new MutationObserver(syncTheme).observe(document.documentElement,{attributes:true,attributeFilter:["data-theme"]});
  syncTheme();
});
