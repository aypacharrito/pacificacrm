import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createCove,supportsAcrylic,panelBesideBubble,clampToArea,readCoveSettings,COVE_HOTKEYS} from '../../desktop/cove.mjs';

class Contents extends EventEmitter{sent=[];send(...args){this.sent.push(args)}setWindowOpenHandler(){}isLoading(){return false}}
class Win extends EventEmitter{
 static all=[];
 constructor(options){super();this.options=options;this.webContents=new Contents();this.visible=false;this.bounds={x:options.x||0,y:options.y||0,width:options.width,height:options.height};Win.all.push(this)}
 loadFile(file,{query}={}){this.surface=query?.surface;return Promise.resolve()}
 setAlwaysOnTop(){} setVisibleOnAllWorkspaces(){} isDestroyed(){return false}
 show(){this.visible=true;this.emit('show')} showInactive(){this.visible=true} hide(){this.visible=false} focus(){this.focused=true} isFocused(){return Boolean(this.focused)} isVisible(){return this.visible}
 getBounds(){return {...this.bounds}} getSize(){return [this.bounds.width,this.bounds.height]} getPosition(){return [this.bounds.x,this.bounds.y]}
 setPosition(x,y){this.bounds.x=x;this.bounds.y=y} setBounds(b){Object.assign(this.bounds,b)}
}
const area={x:0,y:0,width:1440,height:900};
const screen={getPrimaryDisplay:()=>({workArea:area}),getDisplayMatching:()=>({workArea:area}),getDisplayNearestPoint:()=>({workArea:area}),getCursorScreenPoint:()=>({x:10,y:10}),on(){}};

function harness(settings){
 const storage=mkdtempSync(path.join(tmpdir(),'pacifica-cove-test-'));
 if(settings)writeFileSync(path.join(storage,'cove-settings.json'),JSON.stringify(settings));
 const ipcMain=new EventEmitter(),handlers=new Map();ipcMain.handle=(name,fn)=>handlers.set(name,fn);
 const shortcuts=new Map(),main=new Win({width:1000,height:800});let shown=0;
 Win.all=[];
 const cove=createCove({app:{getPath:()=>storage,setLoginItemSettings(){},quit(){}},BrowserWindow:Win,screen,
  globalShortcut:{register:(key,fn)=>{if(key==='Alt+Space'&&settings?.altTaken)return false;shortcuts.set(key,fn);return true},unregister:key=>shortcuts.delete(key),unregisterAll:()=>shortcuts.clear()},
  Tray:class{on(){}setToolTip(){}setContextMenu(menu){this.menu=menu}isDestroyed(){return false}destroy(){}},Menu:{buildFromTemplate:template=>({template})},
  nativeImage:{createFromPath:()=>({isEmpty:()=>true}),createEmpty:()=>({})},ipcMain,dir:'/app',getMainWindow:()=>main,showMainWindow:()=>{shown++},getTheme:()=>'dark'});
 return {cove,ipcMain,handlers,shortcuts,main,storage,shown:()=>shown,cleanup:()=>rmSync(storage,{recursive:true,force:true})};
}

test('Cove geometry keeps the bubble on screen and opens the panel on the side with room',()=>{
 assert.deepEqual(clampToArea({x:5000,y:-50},{width:64,height:64},area),{x:1376,y:0});
 const corner=panelBesideBubble({x:1360,y:820,width:64,height:64},area,{width:400,height:560});
 assert.equal(corner.x,1024);assert.equal(corner.y,250);
 const top=panelBesideBubble({x:16,y:16,width:64,height:64},area,{width:400,height:560});
 assert.deepEqual(top,{x:16,y:90});
 assert.equal(supportsAcrylic('win32','10.0.22631'),true);assert.equal(supportsAcrylic('win32','10.0.19045'),false);assert.equal(supportsAcrylic('darwin','23.0.0'),false);
});

test('Cove settings default to always on and ignore invalid values',()=>{
 const missing=readCoveSettings('/nope/cove.json');assert.equal(missing.enabled,true);assert.equal(missing.bubble,true);assert.equal(missing.hotkey,COVE_HOTKEYS[0]);
 const dir=mkdtempSync(path.join(tmpdir(),'cove-settings-'));const file=path.join(dir,'s.json');
 writeFileSync(file,JSON.stringify({enabled:false,hotkey:'Control+Q',position:{x:'a'}}));
 const read=readCoveSettings(file);assert.equal(read.enabled,false);assert.equal(read.hotkey,COVE_HOTKEYS[0]);assert.equal(read.position,null);
 rmSync(dir,{recursive:true,force:true});
});

test('the bubble and hotkey start, a taken shortcut falls back, and the panel toggles',()=>{
 const h=harness({altTaken:true});
 try{
  h.cove.start();
  const bubble=Win.all.find(w=>w.surface==='bubble');assert.ok(bubble);assert.equal(bubble.options.alwaysOnTop,true);assert.equal(bubble.options.skipTaskbar,true);
  assert.equal(bubble.options.webPreferences.sandbox,true);assert.equal(bubble.options.webPreferences.nodeIntegration,false);
  assert.ok(!h.shortcuts.has('Alt+Space'));assert.ok(h.shortcuts.has('Control+Alt+Space'));
  h.shortcuts.get('Control+Alt+Space')();
  const panel=Win.all.find(w=>w.surface==='panel');assert.ok(panel);assert.equal(panel.visible,true);
  assert.equal(h.cove.keepRunning(),true);
 }finally{h.cove.dispose();h.cleanup()}
});

test('questions go to the signed-in Pacifica window only, and replies come back to the panel',async()=>{
 const h=harness();
 try{
  h.cove.start();h.shortcuts.get('Alt+Space')();
  const panel=Win.all.find(w=>w.surface==='panel'),bubble=Win.all.find(w=>w.surface==='bubble');
  const fromPanel={sender:panel.webContents},fromMain={sender:h.main.webContents},stranger={sender:new Contents()};
  // Not signed in yet: Cove says so instead of sending anything.
  assert.equal(await h.handlers.get('cove:ask')(fromPanel,'Who first?'),true);
  assert.equal(h.main.webContents.sent.length,0);
  let state=await h.handlers.get('cove:state')(fromPanel);assert.equal(state.messages.at(-1).error,true);
  // Strangers can't ask, mark the CRM ready, or inject replies.
  assert.equal(await h.handlers.get('cove:ask')(stranger,'x'),false);
  h.ipcMain.emit('pacifica:cove-ready',stranger,true);state=await h.handlers.get('cove:state')(fromPanel);assert.equal(state.connected,false);
  h.ipcMain.emit('pacifica:cove-ready',fromMain,true);
  await h.handlers.get('cove:ask')(fromPanel,'  Plan my calls  ');
  const [channel,ask]=h.main.webContents.sent.at(-1);assert.equal(channel,'pacifica:cove-ask');assert.equal(ask.text,'Plan my calls');
  h.ipcMain.emit('pacifica:cove-reply',stranger,{id:ask.id,text:'fake'});
  state=await h.handlers.get('cove:state')(fromPanel);assert.equal(state.activity,'working');assert.notEqual(state.messages.at(-1).text,'fake');
  h.ipcMain.emit('pacifica:cove-reply',fromMain,{id:ask.id,text:'Call Ana first.',review:true});
  state=await h.handlers.get('cove:state')(fromPanel);
  assert.deepEqual(state.messages.slice(-2).map(m=>[m.role,m.text]),[['you','Plan my calls'],['cove','Call Ana first.']]);
  assert.equal(state.messages.at(-1).review,true);assert.equal(state.activity,'idle');
  // A second reply for the same question is ignored.
  h.ipcMain.emit('pacifica:cove-reply',fromMain,{id:ask.id,text:'again'});
  assert.equal((await h.handlers.get('cove:state')(fromPanel)).messages.length,state.messages.length);
  // "Review in Pacifica" brings the CRM forward with Cove open.
  h.ipcMain.emit('cove:open-main',fromPanel);assert.equal(h.shown(),1);assert.equal(h.main.webContents.sent.at(-1)[0],'pacifica:cove-open');
  // Navigation answers anything still waiting so the panel never spins forever.
  await h.handlers.get('cove:ask')(fromPanel,'Another');h.cove.mainNavigated();
  state=await h.handlers.get('cove:state')(fromPanel);assert.equal(state.connected,false);assert.equal(state.messages.at(-1).error,true);
  // Dragging only moves the bubble when the bubble asks.
  h.ipcMain.emit('cove:drag',fromPanel,{x:5,y:5});assert.notEqual(bubble.getPosition()[0],5);
  h.ipcMain.emit('cove:drag',{sender:bubble.webContents},{x:300,y:400});assert.deepEqual(bubble.getPosition(),[300,400]);
  h.ipcMain.emit('cove:drag-end',{sender:bubble.webContents});assert.equal(bubble.getPosition()[0],16);
 }finally{h.cove.dispose();h.cleanup()}
});

test('Cove keeps one entry point on screen and draws its panel as a smooth rounded card',()=>{
 const h=harness({enabled:true,bubble:true});
 try{
  h.cove.start();
  h.ipcMain.emit('pacifica:cove-ready',{sender:h.main.webContents},true);
  const bubbleNotes=()=>h.main.webContents.sent.filter(([name])=>name==='pacifica:cove-bubble').map(([,value])=>value);
  assert.deepEqual(bubbleNotes(),[true],'the CRM is told to hide its own Cove pill while the bubble shows');
  const bubble=Win.all.find(win=>win.surface==='bubble');
  h.ipcMain.emit('cove:hide-bubble',{sender:bubble.webContents});
  assert.deepEqual(bubbleNotes(),[true,false],'hiding the bubble brings the CRM pill back');
  h.ipcMain.emit('cove:toggle',{sender:bubble.webContents});
  const panel=Win.all.find(win=>win.surface==='panel');
  assert.equal(panel.options.transparent,true);
  assert.equal(panel.options.backgroundMaterial,undefined,'no acrylic rectangle behind the rounded card');
  // Pressing the bubble focuses the bubble window, so the open panel is not focused: a second click still closes it.
  panel.visible=true;panel.focused=false;
  h.ipcMain.emit('cove:toggle',{sender:bubble.webContents});
  assert.equal(panel.visible,false,'second bubble click closes Cove even when the panel lost focus');
 }finally{h.cove.dispose();h.cleanup()}
});
