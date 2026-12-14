/**
 * Pacifica's browser phone on Telnyx WebRTC. It keeps the small Device/Call
 * surface the dialer was written against (on, register, connect, accept,
 * disconnect, mute, sendDigits, status, getRemoteStream, audio devices and
 * audio processors). Browser only; the SDK is loaded on demand.
 */
type Listener=(...args:never[])=>void;
type TelnyxCall={id:string;state:string;direction:string;cause?:string;options?:{remoteCallerNumber?:string;destinationNumber?:string;localStream?:MediaStream};telnyxIDs?:{telnyxCallControlId?:string;telnyxSessionId?:string;telnyxLegId?:string};remoteStream?:MediaStream;answer:(params?:Record<string,unknown>)=>Promise<void>|void;hangup:()=>Promise<void>|void;dtmf:(digits:string)=>void;muteAudio:()=>void;unmuteAudio:()=>void;isAudioMuted?:boolean};
type TelnyxClient={on:(event:string,callback:(payload:never)=>void)=>unknown;off?:(event:string,callback?:(payload:never)=>void)=>unknown;connect:()=>Promise<void>;disconnect:()=>Promise<void>;newCall:(options:Record<string,unknown>)=>TelnyxCall};
type TelnyxSdk={TelnyxRTC:new(options:Record<string,unknown>)=>TelnyxClient};

/** Turns one audio stream into another (ClearVoice on the microphone, silent playback for AI calls). */
export type AudioProcessor={
  createProcessedStream(stream:MediaStream):Promise<MediaStream>;
  destroyProcessedStream(stream:MediaStream):Promise<void>;
};

class Emitter{
  private listeners=new Map<string,Set<Listener>>();
  on(event:string,listener:(...args:never[])=>void){if(!this.listeners.has(event))this.listeners.set(event,new Set());this.listeners.get(event)!.add(listener);return this}
  removeListener(event:string,listener:(...args:never[])=>void){this.listeners.get(event)?.delete(listener);return this}
  off(event:string,listener:(...args:never[])=>void){return this.removeListener(event,listener)}
  protected emit(event:string,...args:unknown[]){for(const listener of [...(this.listeners.get(event)||[])])try{(listener as (...values:unknown[])=>void)(...args)}catch(error){console.error("[telnyx-device] listener failed",event,error)}}
}

type SinkElement=HTMLAudioElement&{setSinkId?:(id:string)=>Promise<void>};

/** Output device picker for one role (call audio or ringer). */
class OutputDevices{
  private id="default";
  constructor(private readonly audio:PhoneAudio){}
  get(){return this.id}
  async set(id:string|string[]){this.id=Array.isArray(id)?id[0]||"default":id||"default";await this.audio.applySpeaker()}
  /** A short tone on this output, so the owner can hear which device it is. */
  async test(){
    if(typeof window==="undefined"||!("AudioContext" in window))return;
    const context=new AudioContext();
    try{
      const element=document.createElement("audio") as SinkElement;
      const destination=context.createMediaStreamDestination();
      const tone=context.createOscillator();tone.frequency.value=660;
      const gain=context.createGain();gain.gain.value=0.15;
      tone.connect(gain);gain.connect(destination);element.srcObject=destination.stream;
      if(this.id!=="default"&&element.setSinkId)await element.setSinkId(this.id).catch(()=>undefined);
      tone.start();await element.play().catch(()=>undefined);
      await new Promise(resolve=>setTimeout(resolve,500));
      tone.stop();element.srcObject=null;
    }finally{void context.close().catch(()=>undefined)}
  }
}

/** Microphone, speaker and audio-processing choices for calls. */
export class PhoneAudio extends Emitter{
  availableInputDevices=new Map<string,MediaDeviceInfo>();
  availableOutputDevices=new Map<string,MediaDeviceInfo>();
  readonly speakerDevices=new OutputDevices(this);
  readonly ringtoneDevices=new OutputDevices(this);
  readonly isOutputSelectionSupported=typeof HTMLMediaElement!=="undefined"&&"setSinkId" in HTMLMediaElement.prototype;
  private input="default";
  private constraints:MediaTrackConstraints={echoCancellation:true,autoGainControl:true,noiseSuppression:true,channelCount:1};
  private localProcessor:AudioProcessor|null=null;
  private remoteProcessor:AudioProcessor|null=null;
  private elements=new Set<SinkElement>();
  private ready:Promise<void>|null=null;
  private made=new Map<MediaStream,{raw:MediaStream|null;processor:AudioProcessor}>();
  constructor(){
    super();
    const media=typeof navigator!=="undefined"?navigator.mediaDevices:undefined;
    media?.addEventListener?.("devicechange",()=>{void this.refresh().then(()=>this.emit("deviceChange"))});
  }
  async refresh(){
    const media=typeof navigator!=="undefined"?navigator.mediaDevices:undefined;
    if(!media?.enumerateDevices)return;
    const devices=await media.enumerateDevices().catch(()=>[] as MediaDeviceInfo[]);
    this.availableInputDevices=new Map(devices.filter(item=>item.kind==="audioinput").map(item=>[item.deviceId,item]));
    this.availableOutputDevices=new Map(devices.filter(item=>item.kind==="audiooutput").map(item=>[item.deviceId,item]));
  }
  /** Device lists load once before they are first used. */
  load(){this.ready??=this.refresh();return this.ready}
  async setInputDevice(id:string){this.input=id||"default"}
  async setAudioConstraints(constraints:MediaTrackConstraints){this.constraints={...constraints}}
  async addProcessor(processor:AudioProcessor,remote=false){if(remote)this.remoteProcessor=processor;else this.localProcessor=processor}
  async removeProcessor(processor:AudioProcessor,remote=false){if(remote&&this.remoteProcessor===processor)this.remoteProcessor=null;if(!remote&&this.localProcessor===processor)this.localProcessor=null}
  /** Telnyx plays no ringtones or call sounds of its own, so these switches have nothing to turn off. */
  incoming(enabled?:boolean){void enabled}
  outgoing(enabled?:boolean){void enabled}
  disconnect(enabled?:boolean){void enabled}

  /** The microphone stream a call sends, after any processor (ClearVoice) has worked on it. */
  async localStream(){
    if(typeof navigator==="undefined"||!navigator.mediaDevices?.getUserMedia)return undefined;
    const audio:MediaTrackConstraints={...this.constraints,...(this.input!=="default"?{deviceId:{exact:this.input}}:{})};
    const raw=await navigator.mediaDevices.getUserMedia({audio});
    if(!this.localProcessor)return raw;
    const processor=this.localProcessor;
    try{const processed=await processor.createProcessedStream(raw);this.made.set(processed,{raw,processor});return processed}catch{return raw}
  }
  /** What the speaker plays for a call's remote audio. */
  async remoteStream(stream:MediaStream){
    if(!this.remoteProcessor)return stream;
    const processor=this.remoteProcessor;
    try{const processed=await processor.createProcessedStream(stream);this.made.set(processed,{raw:null,processor});return processed}catch{return stream}
  }
  /** Ends a stream this object made: stops the microphone behind it and frees its processor. */
  release(stream:MediaStream|null|undefined){
    if(!stream)return;
    const made=this.made.get(stream);
    if(!made){return}
    this.made.delete(stream);
    made.raw?.getTracks().forEach(track=>track.stop());
    void made.processor.destroyProcessedStream(stream).catch(()=>undefined);
  }
  track(element:SinkElement){this.elements.add(element);void this.applySpeaker()}
  untrack(element:SinkElement){this.elements.delete(element)}
  async applySpeaker(){
    const id=this.speakerDevices.get();
    for(const element of this.elements)if(element.setSinkId)await element.setSinkId(id==="default"?"":id).catch(()=>undefined);
  }
}

const ended=new Set(["hangup","destroy","purge"]);
const ringingStates=new Set(["ringing","early"]);

/** Errors carry a SIP or Telnyx code when there is one. */
export type PhoneError=Error&{code?:number|string};

export class TelnyxCallAdapter extends Emitter{
  override on(event:"error",listener:(error:PhoneError)=>void):this;
  override on(event:string,listener:(...args:never[])=>void):this;
  override on(event:string,listener:(...args:never[])=>void){return super.on(event,listener)}
  readonly parameters:Record<string,string>;
  readonly customParameters:Map<string,string>;
  private muted=false;
  private answered=false;
  private finished=false;
  private rejectedLocally=false;
  private speaker=true;
  private element:SinkElement|null=null;
  private playing:MediaStream|null=null;
  constructor(readonly call:TelnyxCall,readonly direction:"incoming"|"outgoing",private readonly audio:PhoneAudio|null=null,options:{speaker?:boolean}={}){
    super();
    this.speaker=options.speaker!==false;
    const from=direction==="incoming"?String(call.options?.remoteCallerNumber||""):"";
    this.parameters={CallSid:call.telnyxIDs?.telnyxCallControlId||call.id,From:from,To:String(call.options?.destinationNumber||"")};
    this.customParameters=new Map(from?[["From",from]]:[]);
  }
  /** Fed from the client's callUpdate notifications. */
  update(){
    const state=String(this.call.state||"").toLowerCase();
    if(this.call.telnyxIDs?.telnyxCallControlId)this.parameters.CallSid=this.call.telnyxIDs.telnyxCallControlId;
    if(ringingStates.has(state)&&!this.answered){
      const early=state==="early";
      if(early)void this.playRemote();
      if(this.direction==="outgoing")this.emit("ringing",early);
      return;
    }
    if(state==="active"&&!this.answered){this.answered=true;void this.playRemote();this.emit("accept",this);return}
    if(ended.has(state)&&!this.finished){
      this.finished=true;this.stopRemote();
      if(this.direction==="incoming"&&!this.answered)this.emit(this.rejectedLocally?"reject":"cancel");
      else this.emit("disconnect",this);
    }
  }
  private async playRemote(){
    const stream=this.call.remoteStream;
    if(!stream||typeof document==="undefined"||this.finished)return;
    if(!this.element){
      this.element=document.createElement("audio");
      this.element.autoplay=true;
      this.element.setAttribute("playsinline","");
      this.element.style.display="none";
      this.element.muted=!this.speaker;
      document.body.appendChild(this.element);
      this.audio?.track(this.element);
      this.emit("audio",this.element);
    }
    if(this.playing===stream)return;
    this.playing=stream;
    const output=this.audio?await this.audio.remoteStream(stream):stream;
    if(this.element&&this.element.srcObject!==output){this.element.srcObject=output;void this.element.play().catch(()=>undefined)}
  }
  private stopRemote(){
    if(this.element){this.audio?.untrack(this.element);this.audio?.release(this.element.srcObject as MediaStream|null);this.element.srcObject=null;this.element.remove();this.element=null}
    this.playing=null;
    this.audio?.release(this.call.options?.localStream);
  }
  /** Turns this call's speaker playback on or off; the remote audio stream itself is untouched. */
  setSpeaker(on:boolean){this.speaker=on;if(this.element)this.element.muted=!on}
  status(){
    const state=String(this.call.state||"").toLowerCase();
    if(ended.has(state)||this.finished)return "closed";
    if(state==="active")return "open";
    if(this.direction==="incoming")return "pending";
    if(ringingStates.has(state))return "ringing";
    return "connecting";
  }
  accept(){
    void (async()=>{
      // Telnyx answers with the stream already on the call, so ClearVoice applies to answered calls too.
      const stream=await this.audio?.localStream().catch(()=>undefined);
      if(stream&&this.call.options)this.call.options.localStream=stream;
      await this.call.answer({audio:true,video:false});
    })().catch(error=>this.emit("error",error instanceof Error?error:new Error("The call couldn't be answered.")));
  }
  reject(){this.rejectedLocally=true;void Promise.resolve(this.call.hangup()).catch(()=>undefined)}
  ignore(){this.reject()}
  disconnect(){void Promise.resolve(this.call.hangup()).catch(()=>undefined)}
  mute(value=true){this.muted=value;if(value)this.call.muteAudio();else this.call.unmuteAudio()}
  isMuted(){return this.call.isAudioMuted??this.muted}
  sendDigits(digits:string){this.call.dtmf(digits)}
  getRemoteStream(){return this.call.remoteStream}
  fail(error:Error){if(this.finished)return;this.finished=true;this.stopRemote();this.emit("error",error)}
}

export type ConnectOptions={
  params?:Record<string,string>;
  /** Send this audio instead of the microphone (AI calls feed the assistant's voice here). */
  localStream?:MediaStream;
  /** false keeps the other side silent on this computer until setSpeaker(true). */
  speaker?:boolean;
  /** Tag carried on Telnyx's call events. */
  clientState?:string;
};

export class TelnyxDevice extends Emitter{
  override on(event:"error",listener:(error:PhoneError)=>void):this;
  override on(event:"incoming",listener:(call:TelnyxCallAdapter)=>void):this;
  override on(event:string,listener:(...args:never[])=>void):this;
  override on(event:string,listener:(...args:never[])=>void){return super.on(event,listener)}
  readonly audio:PhoneAudio|undefined;
  private client:TelnyxClient|null=null;
  private ready:Promise<void>|null=null;
  private calls=new Map<string,TelnyxCallAdapter>();
  private pendingToken="";
  private registered=false;
  private destroyed=false;
  constructor(private token:string,private readonly callerNumber:string,private readonly sdk:TelnyxSdk,options:{audio?:boolean}={}){
    super();
    this.audio=options.audio===false||typeof window==="undefined"?undefined:new PhoneAudio();
    void this.audio?.load();
  }

  private start(){
    if(this.ready)return this.ready;
    const client=new this.sdk.TelnyxRTC({login_token:this.token});
    this.client=client;
    this.ready=new Promise<void>((resolve,reject)=>{
      let settled=false;
      client.on("telnyx.ready",()=>{if(!settled){settled=true;resolve()}this.registered=true;this.emit("registered")});
      client.on("telnyx.error",(event:never)=>{
        const detail=event as {error?:{message?:string;code?:number}};
        const error=Object.assign(new Error(detail?.error?.message||"Telnyx calling hit an error."),{code:detail?.error?.code});
        if(!settled){settled=true;reject(error)}
        this.emit("error",error);
      });
      client.on("telnyx.socket.close",()=>{if(this.registered){this.registered=false;this.emit("unregistered")}});
      client.on("telnyx.warning",(event:never)=>{const warning=event as {warning?:{code?:number}};if(warning?.warning?.code===34001)this.emit("tokenWillExpire",this)});
      client.on("telnyx.notification",(event:never)=>this.notification(event as {type?:string;call?:TelnyxCall}));
    });
    void client.connect().catch(error=>this.emit("error",error instanceof Error?error:new Error("Telnyx calling couldn't connect.")));
    this.ready.catch(()=>{this.ready=null;this.client=null});
    return this.ready;
  }

  private notification(event:{type?:string;call?:TelnyxCall}){
    if(event.type!=="callUpdate"||!event.call)return;
    const call=event.call;
    let adapter=this.calls.get(call.id);
    if(!adapter){
      if(call.direction!=="inbound"||ended.has(String(call.state).toLowerCase()))return;
      adapter=new TelnyxCallAdapter(call,"incoming",this.audio||null);
      this.calls.set(call.id,adapter);
      adapter.on("disconnect",()=>this.forget(call.id));adapter.on("cancel",()=>this.forget(call.id));adapter.on("reject",()=>this.forget(call.id));
      this.emit("incoming",adapter);
    }
    adapter.update();
  }

  private forget(id:string){
    this.calls.delete(id);
    if(!this.calls.size&&this.pendingToken)void this.reconnect();
  }

  private async reconnect(){
    const token=this.pendingToken;this.pendingToken="";
    if(!token||this.destroyed)return;
    const wasRegistered=this.registered;
    await this.client?.disconnect().catch(()=>undefined);
    this.client=null;this.ready=null;this.token=token;this.registered=false;
    if(wasRegistered)await this.start().catch(()=>undefined);
  }

  async register(){await this.start()}
  async unregister(){
    await this.client?.disconnect().catch(()=>undefined);
    this.client=null;this.ready=null;
    if(this.registered){this.registered=false;this.emit("unregistered")}
  }
  updateToken(token:string){
    if(!token||token===this.token)return;
    this.pendingToken=token;
    if(!this.calls.size)void this.reconnect();
  }

  async connect(options:ConnectOptions={}){
    if(this.destroyed)throw new Error("Calling was turned off. Reload Pacifica.");
    const destination=String(options.params?.To||"").trim();
    if(!/^\+?[1-9]\d{7,14}$/.test(destination.replace(/[^\d+]/g,"")))throw new Error("Enter a valid phone number.");
    await this.start();
    const localStream=options.localStream||await this.audio?.localStream();
    const call=this.client!.newCall({destinationNumber:destination,callerNumber:this.callerNumber,audio:true,video:false,...(localStream?{localStream}:{}),...(options.clientState?{clientState:options.clientState}:{})});
    const adapter=new TelnyxCallAdapter(call,"outgoing",this.audio||null,{speaker:options.speaker});
    this.calls.set(call.id,adapter);
    adapter.on("disconnect",()=>this.forget(call.id));
    adapter.on("error",()=>this.forget(call.id));
    return adapter;
  }

  disconnectAll(){for(const call of this.calls.values())call.disconnect()}
  destroy(){
    this.destroyed=true;this.disconnectAll();this.calls.clear();
    void this.client?.disconnect().catch(()=>undefined);
    this.client=null;this.ready=null;this.registered=false;
  }
}

/** The dialer's names for the browser phone and one call on it. */
export type PhoneDevice=TelnyxDevice;
export type PhoneCall=TelnyxCallAdapter;

export async function createTelnyxDevice(token:string,callerNumber:string,options:{audio?:boolean}={}){
  const sdk=await import("@telnyx/webrtc") as unknown as TelnyxSdk;
  return new TelnyxDevice(token,callerNumber,sdk,options);
}
