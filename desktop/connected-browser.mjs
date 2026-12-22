import {createHash} from 'node:crypto';
export function pageUrl(value,appOrigin=''){
 try{const url=new URL(String(value));const host=url.hostname.toLowerCase();
  if(url.protocol!=='https:'||url.username||url.password||url.origin===appOrigin||!host.includes('.')||host==='localhost'||host.endsWith('.localhost')||host.endsWith('.local')||/^[\d.:\[\]]+$/.test(host))return null;
  return url.href;
 }catch{return null}
}
export function pageCitation(value){const url=new URL(value);url.search='';url.hash='';return url.href}
export function pageBounds(value,size,zoom=1){
 if(!value||![value.x,value.y,value.width,value.height,zoom].every(Number.isFinite)||zoom<=0)return null;
 // The page reports CSS pixels. Electron places child views in window coordinates.
 const x=value.x*zoom,y=value.y*zoom,width=value.width*zoom,height=value.height*zoom;
 const left=Math.max(0,Math.min(size[0],Math.round(x))),top=Math.max(68,Math.min(size[1],Math.round(y)));
 return {x:left,y:top,width:Math.max(0,Math.min(Math.round(width),size[0]-left)),height:Math.max(0,Math.min(Math.round(height),size[1]-top))};
}
// Only visible page text is shared. Credentials, inputs, scripts, cookies and
// storage are never read. This script is fixed; the renderer cannot supply code.
export const visiblePageText=`(()=>{const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);const parts=[];let total=0,node;while((node=walker.nextNode())&&total<24000){const el=node.parentElement;if(!el||el.closest('script,style,noscript,input,textarea,select,[contenteditable], [aria-hidden="true"]'))continue;const style=getComputedStyle(el);if(style.visibility==='hidden'||style.display==='none'||!el.getClientRects().length)continue;const text=node.textContent.trim();if(text){parts.push(text);total+=text.length}}return {title:document.title.slice(0,180),text:parts.join('\\n').slice(0,24000),url:location.href}})()`;
export function createConnectedBrowser({getWindow,WebContentsView,session,shell,appOrigin,onState,onReturn}){
 let view=null,host=null,workspace='',error='',requestedUrl='',activeSession=null;
 const state=()=>({url:view?.webContents.getURL()||requestedUrl,title:view?.webContents.getTitle()||'',loading:view?.webContents.isLoading()||false,error,canGoBack:view?.webContents.navigationHistory.canGoBack()||false,canGoForward:view?.webContents.navigationHistory.canGoForward()||false});
 const publish=()=>onState(state());
 // A hidden WebContentsView can still replace the dashboard in Windows accessibility.
 // Keep the live page and its session, but attach it only while its viewport is visible.
 function detach(){
  if(!host)return;
  if(!host.isDestroyed())host.contentView.removeChildView(view);
  host=null;
 }
 function close(){
  if(view){detach();if(!view.webContents.isDestroyed())view.webContents.close();view=null}
  workspace='';error='';requestedUrl='';publish();
 }
 function bound(value){
  if(!view||view.webContents.isDestroyed())return false;
  const window=getWindow();
  const box=window&&!window.isDestroyed()?pageBounds(value?.bounds,window.getContentSize(),window.webContents?.getZoomFactor()):null;
  if(!value?.visible||!box||box.width<=20||box.height<=20){
   view.setVisible(false);
   detach();
   return true;
  }
  if(host!==window){
   detach();
   window.contentView.addChildView(view);
   host=window;
  }
  view.setBounds(box);
  view.setVisible(true);
  return true;
 }
 async function open(value,id){
  const url=pageUrl(value,appOrigin);if(!url)throw Error('Use a public HTTPS website address.');
  if(typeof id!=='string'||!id.trim()||id.length>200)throw Error('Workspace required.');
  const window=getWindow();if(!window||window.isDestroyed())throw Error('Open Pacifica first.');
  if(!view||workspace!==id){close();workspace=id;activeSession=session.fromPartition('persist:pacifica-pages-'+createHash('sha256').update(id).digest('hex').slice(0,24));
   activeSession.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
   activeSession.setPermissionCheckHandler(()=>false);
   view=new WebContentsView({webPreferences:{session:activeSession,contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true,allowRunningInsecureContent:false,webviewTag:false,spellcheck:true}});
   view.setVisible(false);view.setBackgroundColor('#ffffff');
   const contents=view.webContents;
   contents.on('before-input-event',(_event,input)=>{
    if(host&&view?.webContents===contents&&input.type==='keyDown'&&input.key==='Escape'&&!input.isAutoRepeat)onReturn?.();
   });
   contents.setWindowOpenHandler(()=>{error='This site opened another window. Use Open in browser to continue there.';publish();return {action:'deny'}});
   const guard=(event,target)=>{if(!pageUrl(target,appOrigin)){event.preventDefault();error='This destination cannot open in the page panel.';publish()}};
   contents.on('will-navigate',guard);contents.on('will-redirect',guard);
   for(const event of ['did-start-loading','did-stop-loading','did-navigate','did-navigate-in-page','page-title-updated'])contents.on(event,()=>{if(view?.webContents===contents)publish()});
   contents.on('did-fail-load',(_event,code,_description,_url,isMainFrame)=>{if(isMainFrame&&code!==-3){error='The page could not load. Retry or open it in your browser.';publish()}});
   contents.on('render-process-gone',()=>{error='The page stopped responding. Reload to continue.';publish()});
   contents.on('will-attach-webview',event=>event.preventDefault());
  }
  error='';requestedUrl=url;const opened=view;void opened.webContents.loadURL(url).catch(()=>{if(view===opened){error='The page could not load. Retry or open it in your browser.';publish()}});publish();return state();
 }
 async function action(name){
  if(name==='disconnect'){const saved=activeSession;close();await saved?.clearStorageData();activeSession=null;return state()}
  if(!view)return state();const contents=view.webContents;error='';
  if(name==='back'&&contents.navigationHistory.canGoBack())contents.navigationHistory.goBack();
  else if(name==='forward'&&contents.navigationHistory.canGoForward())contents.navigationHistory.goForward();
  else if(name==='reload')contents.reload();
  else if(name==='external'){const url=pageUrl(contents.getURL()||requestedUrl,appOrigin);if(url)await shell.openExternal(url)}
  publish();return state();
 }
 async function capture(){
  if(!view||view.webContents.isLoading())throw Error('Wait for the page to finish loading.');
  const before=pageUrl(view.webContents.getURL(),appOrigin);if(!before)throw Error('Open a website first.');
  if(/(?:\/|\.)(?:login|signin|sign-in|oauth|authorize|accounts)(?:[./?]|$)/i.test(before))throw Error('Finish signing in before adding this page.');
  const contents=view.webContents;const result=await contents.executeJavaScript(visiblePageText);
  if(view?.webContents!==contents||contents.getURL()!==before||result.url!==before)throw Error('The page changed. Try adding it again.');
  if(typeof result.text!=='string'||!result.text.trim())throw Error('No readable page text. You can paste details into the panel instead.');
  return {title:String(result.title||new URL(before).hostname).slice(0,180),url:pageCitation(before),text:result.text.slice(0,24000)};
 }
 return {open,bound,action,capture,close,state};
}
