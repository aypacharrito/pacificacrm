import test from 'node:test';import assert from 'node:assert/strict';import {EventEmitter} from 'node:events';import {createDesktopUpdater} from '../desktop/updater.mjs';
test('packaged checks never write to a disconnected launcher console and still report failures',async()=>{
 const updater=new EventEmitter(),writes=[],phases=[];
 // electron-updater defaults to console. A failed pipe can emit its error after checkForUpdates resolves.
 updater.logger={info:()=>writes.push('stdout'),error:()=>writes.push('stderr')};
 let attempts=0;
 updater.checkForUpdates=async()=>{
  updater.logger?.info('Checking for update');
  updater.emit('checking-for-update');
  if(++attempts===1){
   updater.logger?.error('offline');
   updater.emit('error',Error('offline'));
  }else updater.emit('update-not-available');
 };
 const api=createDesktopUpdater({updater,supported:true,onState:s=>phases.push(s.phase),isBusy:()=>false});
 await api.check();
 assert.equal(api.status().phase,'error');
 await api.check({manual:true});
 assert.deepEqual(phases,['checking','error','checking','idle']);
 assert.deepEqual(writes,[]);
 assert.equal(updater.autoDownload,true);
});
test('updates in place and refuses restart during a call or unsaved wrap up',async()=>{const updater=new EventEmitter();let busy=true,installed=0;updater.checkForUpdates=async()=>updater.emit('update-available',{version:'0.2.25'});updater.quitAndInstall=()=>installed++;const api=createDesktopUpdater({updater,supported:true,onState:()=>{},isBusy:()=>busy});await api.check();assert.equal(api.status().phase,'downloading');updater.emit('update-downloaded',{version:'0.2.25'});assert.equal(api.install(),false);busy=false;assert.equal(api.install(),true);assert.equal(installed,1);assert.equal(updater.autoInstallOnAppQuit,true)});
test('checks without a release never retain a stale version; a failed download can retry immediately',async()=>{
 const updater=new EventEmitter();let checks=0;updater.checkForUpdates=async()=>{checks++;updater.emit('checking-for-update')};updater.quitAndInstall=()=>{};
 const api=createDesktopUpdater({updater,supported:true,onState(){},isBusy:()=>false});
 await api.check();updater.emit('error',Error('offline'));assert.equal(api.status().version,'');
 await api.check();assert.equal(checks,2);updater.emit('update-available',{version:'0.2.26'});updater.emit('error',Error('download failed'));assert.equal(api.status().version,'0.2.26');
 await api.check();assert.equal(checks,3);updater.emit('update-not-available');assert.equal(api.status().phase,'idle');assert.equal(api.status().version,'');assert.equal(api.status().percent,0);
});
test('verified native update uses silent installation without an installer popup',()=>{
 const updater=new EventEmitter();let argumentsUsed;
 updater.checkForUpdates=async()=>{};updater.quitAndInstall=(...args)=>argumentsUsed=args;
 const api=createDesktopUpdater({updater,supported:true,onState(){},isBusy:()=>false});
 updater.emit('update-downloaded',{version:'0.2.99'});assert.equal(api.install(),true);
 assert.deepEqual(argumentsUsed,[true,true]);
});
test('a check the owner asks for is not swallowed by the automatic check that just ran',async()=>{
 const updater=new EventEmitter();let checks=0;updater.checkForUpdates=async()=>{checks++;updater.emit('update-not-available')};updater.quitAndInstall=()=>{};
 const api=createDesktopUpdater({updater,supported:true,onState(){},isBusy:()=>false,current:'0.2.43'});
 await api.check();await api.check();assert.equal(checks,1);
 const realNow=Date.now;Date.now=()=>realNow()+6000;
 try{await api.check({manual:true});}finally{Date.now=realNow;}
 assert.equal(checks,2);assert.equal(api.status().current,'0.2.43');assert.ok(api.status().checkedAt>0);assert.equal(api.status().message,'You are up to date.');
});
