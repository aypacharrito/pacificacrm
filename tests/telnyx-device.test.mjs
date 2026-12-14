import test from 'node:test';
import assert from 'node:assert/strict';
import {TelnyxDevice} from '../app/lib/telnyx-device.ts';

function fakeSdk(){
  const state={client:null,calls:[]};
  class TelnyxRTC{
    constructor(options){this.options=options;this.handlers={};state.client=this}
    on(event,callback){this.handlers[event]=callback}
    async connect(){queueMicrotask(()=>this.handlers['telnyx.ready']?.())}
    async disconnect(){this.disconnected=true}
    newCall(options){const call=fakeCall('out-1','outbound',options);state.calls.push(call);return call}
    push(call){this.handlers['telnyx.notification']({type:'callUpdate',call})}
  }
  return {state,sdk:{TelnyxRTC}};
}
function fakeCall(id,direction,options={}){
  return {id,direction,state:'new',options,hangups:0,answered:0,digits:'',muted:false,
    answer(){this.answered+=1},hangup(){this.hangups+=1},dtmf(value){this.digits+=value},
    muteAudio(){this.muted=true},unmuteAudio(){this.muted=false},get isAudioMuted(){return this.muted}};
}

test('outgoing calls use the workspace number and report ringing, answer and hang-up like ordinary phone calls',async()=>{
  const {state,sdk}=fakeSdk();
  const device=new TelnyxDevice('a.b.c','+17477660422',sdk);
  const call=await device.connect({params:{To:'+18185550100'}});
  assert.equal(state.client.options.login_token,'a.b.c');
  assert.equal(state.calls[0].options.callerNumber,'+17477660422');
  assert.equal(state.calls[0].options.destinationNumber,'+18185550100');
  const events=[];for(const name of ['ringing','accept','disconnect','cancel','reject'])call.on(name,()=>events.push(name));
  assert.equal(call.status(),'connecting');
  state.calls[0].state='ringing';state.client.push(state.calls[0]);
  assert.equal(call.status(),'ringing');
  state.calls[0].state='active';state.client.push(state.calls[0]);
  assert.equal(call.status(),'open');
  call.mute(true);assert.equal(call.isMuted(),true);
  call.sendDigits('1');assert.equal(state.calls[0].digits,'1');
  state.calls[0].state='hangup';state.client.push(state.calls[0]);
  assert.deepEqual(events,['ringing','accept','disconnect']);
  assert.equal(call.status(),'closed');
});

test('incoming calls raise "incoming" with the caller, and a caller hang-up before answering is a missed call',async()=>{
  const {state,sdk}=fakeSdk();
  const device=new TelnyxDevice('a.b.c','+17477660422',sdk);
  const registered=[];device.on('registered',()=>registered.push(true));
  await device.register();
  assert.equal(registered.length,1);
  const incoming=[];device.on('incoming',call=>incoming.push(call));
  const raw=fakeCall('in-1','inbound',{remoteCallerNumber:'+18185550100'});raw.state='ringing';
  state.client.push(raw);
  assert.equal(incoming.length,1);
  const call=incoming[0];
  assert.equal(call.customParameters.get('From'),'+18185550100');
  assert.equal(call.status(),'pending');
  const events=[];call.on('cancel',()=>events.push('cancel'));call.on('reject',()=>events.push('reject'));
  raw.state='hangup';state.client.push(raw);
  assert.deepEqual(events,['cancel']);
  const second=fakeCall('in-2','inbound',{remoteCallerNumber:'+18185550101'});second.state='ringing';state.client.push(second);
  const declined=incoming[1];const declineEvents=[];declined.on('reject',()=>declineEvents.push('reject'));
  declined.reject();assert.equal(second.hangups,1);
  second.state='hangup';state.client.push(second);
  assert.deepEqual(declineEvents,['reject']);
});
