import {recordingFormat} from './instagram-render';
export type Span={start:number,end:number};
export type Take=Span&{id:string,file:File,duration:number,focus:number,suggestions:Span[],tighten:boolean};
export type Titles={opening:string,detail?:string,action:string,identity:string};
export const maxTakes=6;
export const toSeconds=(t:number)=>Math.round(t*100)/100;
export const runTime=(spans:Span[])=>toSeconds(spans.reduce((total,s)=>total+s.end-s.start,0));

// Fit two loudness clusters to this take only. Keep a little air around speech.
// A flat, noisy or ambiguous recording falls back to the entire take.
export function findCuts(samples:Float32Array,hz:number,duration:number):Span[]{
 const full=[{start:0,end:duration}];
 const block=Math.max(1,Math.round(hz*.02)),levels:number[]=[];
 for(let i=0;i<samples.length;i+=block){
  let power=0;
  const limit=Math.min(samples.length,i+block);
  for(let j=i;j<limit;j++)power+=samples[j]**2;
  levels.push(10*Math.log10(Math.max(1e-8,power/(limit-i))));
 }
 if(levels.length<20)return full;
 const sorted=[...levels].sort((a,b)=>a-b);
 let floor=sorted[0],voice=sorted[sorted.length-1];
 for(let pass=0;pass<12;pass++){
  const split=(floor+voice)/2;
  let a=0,b=0,n=0;
  for(const db of levels){if(db<split){a+=db;n++}else b+=db}
  if(!n||n===levels.length)return full;
  floor=a/n;voice=b/(levels.length-n);
 }
 if(voice-floor<12||voice< -55||floor> -33)return full;
 const threshold=Math.min((floor+voice)/2,voice-10,-31);
 const islands:Span[]=[];
 for(let i=0;i<levels.length;i++){
  if(levels[i]<threshold)continue;
  const start=i*block/hz,end=(i+1)*block/hz,last=islands[islands.length-1];
  if(last&&start-last.end<.9)last.end=end;
  else islands.push({start,end});
 }
 const ranges=islands.filter(s=>s.end-s.start>=.08).map(s=>({
  start:toSeconds(Math.max(0,s.start-.20)),end:Math.min(duration,toSeconds(s.end+.26))
 })).filter(s=>s.end-s.start>=.35);
 return ranges.length&&ranges.length<=12&&runTime(ranges)>=Math.min(.8,duration)?ranges:full;
}

export function selected(take:Take):Span[]{
 const {start,end,tighten,suggestions,duration}=take;
 if(!(Number.isFinite(duration)&&start>=0&&end<=duration&&end-start>=.3))return [];
 if(!tighten)return [{start,end}];
 return suggestions.map(s=>({start:Math.max(s.start,start),end:Math.min(s.end,end)}))
  .filter(s=>s.end-s.start>=.3);
}

export function plan(takes:Take[]){
 const shots=takes.flatMap((take,index)=>selected(take).map(range=>({...range,index})));
 const duration=runTime(shots);
 const ready=takes.length>0&&takes.length<=maxTakes&&takes.every(t=>selected(t).length>0)&&duration>=3&&duration<=60;
 return {shots,duration,ready};
}

function release(video:HTMLVideoElement){
 const url=video.src;video.pause();video.removeAttribute('src');video.load();URL.revokeObjectURL(url);
}
async function waitFor(video:HTMLVideoElement,event:'loadeddata'|'seeked',signal:AbortSignal,action:()=>void){
 signal.throwIfAborted();
 await new Promise<void>((resolve,reject)=>{
  const clear=()=>{
   clearTimeout(timer);signal.removeEventListener('abort',fail);
   video.removeEventListener('error',fail);video.removeEventListener(event,ok);
  };
  const fail=()=>{clear();reject(Error('This recording could not be read. Try H.264 MP4 with AAC sound.'))};
  const ok=()=>{clear();resolve()};
  const timer=setTimeout(fail,12000);
  video.addEventListener(event,ok);video.addEventListener('error',fail);signal.addEventListener('abort',fail);
  try{action()}catch{fail()}
 });
}
async function load(file:File,signal:AbortSignal){
 const video=document.createElement('video');
 video.playsInline=true;video.preload='auto';
 try{await waitFor(video,'loadeddata',signal,()=>{video.src=URL.createObjectURL(file)});return video}
 catch(error){release(video);throw error}
}
export async function inspectTake(file:File,signal:AbortSignal):Promise<Take>{
 if(!file.size||file.size>128*1024**2||!(file.type==='video/mp4'||(!file.type&&/\.mp4$/i.test(file.name))))
  throw Error('Choose an MP4 up to 128 MB per take.');
 const video=await load(file,signal);
 try{
  const duration=Math.floor(video.duration*100)/100;
  if(!video.videoWidth||!Number.isFinite(duration)||duration<.5||duration>180)
   throw Error('Choose a video between half a second and three minutes.');
  const audio=await new OfflineAudioContext(1,1,16000).decodeAudioData(await file.arrayBuffer())
   .catch(()=>{throw Error('No usable audio. Export the original as an MP4 with AAC sound.')});
  signal.throwIfAborted();
  if(!audio.numberOfChannels||audio.duration<.25)throw Error('Choose a take with recorded audio.');
  const suggestions=Math.abs(audio.duration-duration)<.25
    ?findCuts(audio.getChannelData(0),audio.sampleRate,duration):[{start:0,end:duration}];
  return {id:crypto.randomUUID(),file,start:0,end:duration,focus:50,duration,suggestions,tighten:true};
 }finally{release(video)}
}


export function paintTake(canvas:HTMLCanvasElement,video:HTMLVideoElement,focus:number,titles:Titles,t:number,total:number){
 const c=canvas.getContext('2d');
 if(!c||video.readyState<2||!video.videoWidth)return;
 const scale=Math.max(720/video.videoWidth,1280/video.videoHeight);
 const w=video.videoWidth*scale,h=video.videoHeight*scale;
 c.drawImage(video,(720-w)*focus/100,(1280-h)/2,w,h);
 const remaining=total-t;
 const line=(remaining<=Math.min(3.5,total*.5)?titles.action:t<3?titles.opening:titles.detail||'').trim();
 if(!line&&!titles.identity.trim())return;
 c.save();
 const shade=c.createLinearGradient(0,740,0,1120);
 shade.addColorStop(0,'rgba(6,18,30,0)');shade.addColorStop(1,'rgba(6,18,30,.9)');
 c.fillStyle=shade;c.fillRect(0,740,720,540);
 c.textBaseline='alphabetic';
 if(line){
  c.font='bold 44px Arial';
  const words=line.split(/\s+/);
  const left:string[]=[];
  while(words.length&&c.measureText([...left,words[0]].join(' ')).width<558)left.push(words.shift()!);
  const rows=[left.join(' '),words.join(' ')].filter(Boolean);
  c.fillStyle='#8ef5df';c.fillRect(58,976-rows.length*54,60,5);
  c.fillStyle='white';
  rows.forEach((s,i)=>c.fillText(s,57,1032-(rows.length-i)*54,566));
 }
 c.fillStyle='#fff';c.font='bold 25px Arial';
 c.fillText(titles.identity,58,1033,565);
 c.restore();
}

// Preload one decoder per take. Route only the playing clip into the encoder,
// never the microphone or the device speakers. There is no network transfer.
export async function exportTakes(takes:Take[],titles:Titles,signal:AbortSignal,progress:(n:number)=>void){
 const {shots,duration,ready}=plan(takes);
 if(!ready)throw Error('Choose 3–60 seconds in total and check every trim.');
 if(document.hidden)throw Error('Keep Vyra visible while exporting.');
 const canvas=document.createElement('canvas');canvas.width=720;canvas.height=1280;
 const mimeType=recordingFormat(document.createElement('video'),canvas);
 if(!mimeType)throw Error('MP4 export needs H.264 and AAC recording support.');
 const controller=new AbortController(),stop=()=>controller.abort(),hide=()=>{if(document.hidden)stop()};
 const cancel=controller.signal;
 signal.throwIfAborted();
 const audio=new AudioContext(),out=audio.createMediaStreamDestination();
 const videos:HTMLVideoElement[]=[];
 let writer:MediaRecorder|undefined,stream:MediaStream|undefined,frame=0;
 const parts:Blob[]=[];
 const timer=setTimeout(stop,(duration+35)*1000);
 signal.addEventListener('abort',stop);document.addEventListener('visibilitychange',hide);
 try{
  await audio.resume();
  for(const [index,take] of takes.entries()){
   const video=await load(take.file,cancel);
   videos.push(video);
   audio.createMediaElementSource(video).connect(out);
   await seek(video,shots.find(s=>s.index===index)!.start,cancel);
  }
  cancel.throwIfAborted();
  paintTake(canvas,videos[0],takes[0].focus,titles,0,duration);
  stream=canvas.captureStream(30);stream.addTrack(out.stream.getAudioTracks()[0]);
  const recorder=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:4000000,audioBitsPerSecond:160000});
  writer=recorder;
  let finished=false;
  const stopped=new Promise<void>(resolve=>{
   recorder.ondataavailable=e=>{if(e.data.size)parts.push(e.data)};
   recorder.onerror=stop;
   recorder.onstop=()=>{if(!finished)stop();resolve()};
  });
  recorder.start();
  let elapsed=0;
  for(const {index,start,end} of shots){
   const video=videos[index],focus=takes[index].focus;
   await seek(video,start,cancel);
   paintTake(canvas,video,focus,titles,elapsed,duration);
   await video.play();
   cancel.throwIfAborted();
   await new Promise<void>((resolve,reject)=>{
    function fail(){cancelAnimationFrame(frame);cancel.removeEventListener('abort',fail);reject(Error('Playback stopped. Try exporting again.'))}
    function update(){
     if(cancel.aborted||video.error)return fail();
     const now=video.currentTime;
     const time=elapsed+Math.max(0,now-start);
     paintTake(canvas,video,focus,titles,time,duration);
     progress(Math.min(99,Math.floor(time/duration*100)));
     if(now>=end||video.ended){
      video.pause();
      if(now<end-.15)return fail();
      cancel.removeEventListener('abort',fail);resolve();
     }else frame=requestAnimationFrame(update);
    }
    cancel.addEventListener('abort',fail);update();
   });
   elapsed+=end-start;
  }
  finished=true;recorder.stop();
  await Promise.race([stopped,new Promise<void>((_,fail)=>cancel.addEventListener('abort',()=>fail(Error('Export timed out.')),{once:true}))]);
  cancel.throwIfAborted();
  const file=new File(parts,'vyra-call-ad.mp4',{type:'video/mp4'});
  const header=new TextDecoder('latin1').decode(await file.slice(0,65536).arrayBuffer());
  if(!['ftyp','avcC','mp4a'].every(tag=>header.includes(tag))||file.size>128*1024**2)
   throw Error('Could not confirm a playable H.264 and AAC MP4 under 128 MB.');
  progress(100);return file;
 }catch(error){
  if(cancel.aborted)throw Error(signal.aborted?'Export cancelled.':'Export interrupted. Keep Vyra visible and try again.');
  throw error;
 }finally{
  clearTimeout(timer);cancelAnimationFrame(frame);
  signal.removeEventListener('abort',stop);document.removeEventListener('visibilitychange',hide);
  if(writer?.state==='recording')writer.stop();
  videos.forEach(release);
  for(const track of [...(stream?.getTracks()||[]),...out.stream.getTracks()])track.stop();
  void audio.close();
 }
}

async function seek(video:HTMLVideoElement,start:number,signal:AbortSignal){
 signal.throwIfAborted();
 if(video.seeking||Math.abs(video.currentTime-start)>.01)
  await waitFor(video,'seeked',signal,()=>{video.currentTime=start});
}
