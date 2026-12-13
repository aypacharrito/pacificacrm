/**
 * Telnyx WebRTC behind the small part of Twilio's Device/Call surface that
 * Pacifica's dialer uses (on, register, connect, accept, disconnect, mute,
 * sendDigits, status, getRemoteStream). Browser only; loaded on demand.
 */
type Listener=(...args:never[])=>void;
type TelnyxCall={id:string;state:string;direction:string;cause?:string;options?:{remoteCallerNumber?:string;destinationNumber?:string};telnyxIDs?:{telnyxCallControlId?:string;telnyxSessionId?:string;telnyxLegId?:string};remoteStream?:MediaStream;answer:(params?:Record<string,unknown>)=>Promise<void>|void;hangup:()=>Promise<void>|void;dtmf:(digits:string)=>void;muteAudio:()=>void;unmuteAudio:()=>void;isAudioMuted?:boolean};
type TelnyxClient={on:(event:string,callback:(payload:never)=>void)=>unknown;off?:(event:string,callback?:(payload:never)=>void)=>unknown;connect:()=>Promise<void>;disconnect:()=>Promise<void>;newCall:(options:Record<string,unknown>)=>TelnyxCall};
type TelnyxSdk={TelnyxRTC:new(options:Record<string,unknown>)=>TelnyxClient};

class Emitter{
  private listeners=new Map<string,Set<Listener>>();
  on(event:string,listener:(...args:never[])=>void){if(!this.listeners.has(event))this.listeners.set(event,new Set());this.listeners.get(event)!.add(listener);return this}
  removeListener(event:string,listener:(...args:never[])=>void){this.listeners.get(event)?.delete(listener);return this}
  off(event:string,listener:(...args:never[])=>void){return this.removeListener(event,listener)}
  protected emit(event:string,...args:unknown[]){for(const listener of [...(this.listeners.get(event)||[])])try{(listener as (...values:unknown[])=>void)(...args)}catch(error){console.error("[telnyx-device] listener failed",event,error)}}
}

const ended=new Set(["hangup","destroy","purge"]);
const ringingStates=new Set(["ringing","early"]);

export class TelnyxCallAdapter extends Emitter{
  readonly parameters:Record<string,string>;
  readonly customParameters:Map<string,string>;
  private muted=false;
  private answered=false;
  private finished=false;
  private rejectedLocally=false;
  private element:HTMLAudioElement|null=null;
  constructor(readonly call:TelnyxCall,readonly direction:"incoming"|"outgoing"){
    super();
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
      if(early)this.playRemote();
      if(this.direction==="outgoing")this.emit("ringing",early);
      return;
    }
    if(state==="active"&&!this.answered){this.answered=true;this.playRemote();this.emit("accept",this);return}
    if(ended.has(state)&&!this.finished){
      this.finished=true;this.stopRemote();
      if(this.direction==="incoming"&&!this.answered)this.emit(this.rejectedLocally?"reject":"cancel");
      else this.emit("disconnect",this);
    }
  }
  private playRemote(){
    const stream=this.call.remoteStream;
    if(!stream||typeof document==="undefined")return;
    if(!this.element){
      this.element=document.createElement("audio");
      this.element.autoplay=true;
      this.element.setAttribute("playsinline","");
      this.element.style.display="none";
      document.body.appendChild(this.element);
      this.emit("audio",this.element);
    }
    if(this.element.srcObject!==stream){this.element.srcObject=stream;void this.element.play().catch(()=>undefined)}
  }
  private stopRemote(){if(this.element){this.element.srcObject=null;this.element.remove();this.element=null}}
  status(){
    const state=String(this.call.state||"").toLowerCase();
    if(ended.has(state)||this.finished)return "closed";
    if(state==="active")return "open";
    if(this.direction==="incoming")return "pending";
    if(ringingStates.has(state))return "ringing";
    return "connecting";
  }
  accept(){void Promise.resolve(this.call.answer({audio:true,video:false})).catch(error=>this.emit("error",error instanceof Error?error:new Error("The call couldn't be answered.")))}
  reject(){this.rejectedLocally=true;void Promise.resolve(this.call.hangup()).catch(()=>undefined)}
  ignore(){this.reject()}
  disconnect(){void Promise.resolve(this.call.hangup()).catch(()=>undefined)}
  mute(value=true){this.muted=value;if(value)this.call.muteAudio();else this.call.unmuteAudio()}
  isMuted(){return this.call.isAudioMuted??this.muted}
  sendDigits(digits:string){this.call.dtmf(digits)}
  getRemoteStream(){return this.call.remoteStream}
  fail(error:Error){if(this.finished)return;this.finished=true;this.stopRemote();this.emit("error",error)}
}

export class TelnyxDevice extends Emitter{
  /** The dialer checks `device.audio?.…`; Telnyx manages its own audio, so there is none. */
  readonly audio=undefined;
  private client:TelnyxClient|null=null;
  private ready:Promise<void>|null=null;
  private calls=new Map<string,TelnyxCallAdapter>();
  private pendingToken="";
  private registered=false;
  private destroyed=false;
  constructor(private token:string,private readonly callerNumber:string,private readonly sdk:TelnyxSdk){super()}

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
      adapter=new TelnyxCallAdapter(call,"incoming");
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

  async connect(options:{params?:Record<string,string>}={}){
    if(this.destroyed)throw new Error("Calling was turned off. Reload Pacifica.");
    await this.start();
    const destination=String(options.params?.To||"").trim();
    if(!/^\+?[1-9]\d{7,14}$/.test(destination.replace(/[^\d+]/g,"")))throw new Error("Enter a valid phone number.");
    const call=this.client!.newCall({destinationNumber:destination,callerNumber:this.callerNumber,audio:true,video:false});
    const adapter=new TelnyxCallAdapter(call,"outgoing");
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

export async function createTelnyxDevice(token:string,callerNumber:string){
  const sdk=await import("@telnyx/webrtc") as unknown as TelnyxSdk;
  return new TelnyxDevice(token,callerNumber,sdk);
}
