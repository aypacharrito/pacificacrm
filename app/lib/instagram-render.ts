type CaptureVideo=HTMLVideoElement&{captureStream?:()=>MediaStream};
const formats=['avc1.42E01F','avc1.42E028','avc1'].map(v=>'video/mp4;codecs='+v+',mp4a.40.2');
export function recordingFormat(video:CaptureVideo,canvas:HTMLCanvasElement){
 return typeof video.captureStream==='function'&&typeof canvas.captureStream==='function'&&typeof MediaRecorder!=='undefined'
  ? formats.find(f=>MediaRecorder.isTypeSupported(f)):undefined;
}
export function drawVertical(video:HTMLVideoElement,canvas:HTMLCanvasElement,hook:string,offset:number){
 const ctx=canvas.getContext('2d',{willReadFrequently:true});
 if(!ctx||!video.videoWidth||video.readyState<2)return;
 const scale=Math.max(canvas.width/video.videoWidth,canvas.height/video.videoHeight);
 const w=video.videoWidth*scale,h=video.videoHeight*scale;
 ctx.drawImage(video,(canvas.width-w)/2,(canvas.height-h)/2,w,h);
 const words=hook.trim().split(/\s+/);
 if(!hook.trim()||offset>=3)return;
 ctx.save();ctx.scale(canvas.width/1080,canvas.height/1920);const lines:string[]=[];
 ctx.font='bold 66px Arial';ctx.textAlign='center';ctx.textBaseline='middle';
 let line='';
 for(const word of words){
  const next=line?line+' '+word:word;
  if(line&&ctx.measureText(next).width>890){lines.push(line);line=word}
  else line=next;
 }
 lines.push(line);
 ctx.fillStyle='rgba(0,0,0,.76)';
 ctx.fillRect(54,340,972,lines.length*78+54);
 ctx.fillStyle='white';
 lines.forEach((l,i)=>ctx.fillText(l,540,406+i*78,890));ctx.restore();
}

/** Encode only original playback sound and the composited image, never microphone input. */
export async function renderVertical(video:CaptureVideo,canvas:HTMLCanvasElement,hook:string,start:number,end:number,signal:AbortSignal,progress:(percent:number)=>void){
 const mimeType=recordingFormat(video,canvas);
 if(!mimeType||!video.captureStream)throw Error('This browser needs MP4 H.264 and AAC recording support.');
 if(!(start>=0&&end<=video.duration&&end-start>=3&&end-start<=60))throw Error('Choose 3 to 60 seconds within this clip.');
 if(document.hidden)throw Error('Keep the editor in front while exporting.');
 video.pause();
 if(video.seeking||Math.abs(video.currentTime-start)>0.01){
  await new Promise<void>((resolve,reject)=>{
   const stop=()=>{clearTimeout(timer);video.removeEventListener('seeked',done);signal.removeEventListener('abort',cancel)};
   const cancel=()=>{stop();reject(Error('Could not seek to this time.'))};
   const done=()=>{stop();resolve()};
   const timer=setTimeout(cancel,10000);
   video.addEventListener('seeked',done);signal.addEventListener('abort',cancel);video.currentTime=start;
  });
 }
 signal.throwIfAborted();
 const original=video.captureStream();
 drawVertical(video,canvas,hook,0); const output=canvas.captureStream(25);
 let recorder:MediaRecorder|undefined,frame=0,timeout=0;
 try{
  const audio=original.getAudioTracks()[0];
  if(!audio)throw Error('No playable source audio. Choose a clip with an audio track.');
  output.addTrack(audio);
  const parts:Blob[]=[];
  const writer=new MediaRecorder(output,{mimeType,videoBitsPerSecond:4000000,audioBitsPerSecond:160000});
  recorder=writer;
  await new Promise<void>((resolve,reject)=>{
   let finishing=false;
   const fail=(message:string)=>{cleanup();reject(Error(message))};
   const cancel=()=>fail('Export cancelled.');
   const background=()=>{if(document.hidden)fail('Export stopped because the editor was hidden. Keep it in front and retry.')};
   const cleanup=()=>{
    clearTimeout(timeout);cancelAnimationFrame(frame);
    document.removeEventListener('visibilitychange',background);
    signal.removeEventListener('abort',cancel);
   };
   const update=()=>{
    if(finishing)return;
    if(video.error)return fail('Source playback failed.');
    const t=video.currentTime;
    drawVertical(video,canvas,hook,t-start);
    progress(Math.max(0,Math.min(100,Math.round((t-start)*100/(end-start)))));
    if(t>=end||video.ended){
     finishing=true;
     if(t<end-.15||writer.state!=='recording')return fail('Unexpected end of recording.');
     video.pause();writer.stop();
    }else frame=requestAnimationFrame(update);
   };
   writer.ondataavailable=e=>{if(e.data.size)parts.push(e.data)};
   writer.onerror=()=>fail('MP4 encoding failed. Try another supported browser or a shorter clip.');
   writer.onstop=()=>{cleanup();if(finishing)resolve();else reject(Error('Recording stopped early.'))};
   signal.addEventListener('abort',cancel);
   document.addEventListener('visibilitychange',background);
   timeout=window.setTimeout(()=>fail('Playback stalled. Retry with a local clip.'),(end-start+12)*1000);
   drawVertical(video,canvas,hook,0);
   try{
    writer.start();
    const warmup=performance.now();
    const begin=()=>{
     drawVertical(video,canvas,hook,0);
     (output.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack).requestFrame?.();
     if(performance.now()-warmup<50){frame=requestAnimationFrame(begin);return}
     video.play().then(()=>{if(!signal.aborted&&writer.state==='recording')update()}).catch(()=>fail('Allow playback to export this clip.'));
    };
    frame=requestAnimationFrame(begin);
   }catch{fail('Cannot start MP4 capture.')}
  });
  signal.throwIfAborted();
  const file=new File(parts,'cove-reel.mp4',{type:'video/mp4'});
  const header=new TextDecoder('latin1').decode(await file.slice(0,65536).arrayBuffer());
  if(!header.includes('ftyp')||!header.includes('avcC')||!header.includes('mp4a'))throw Error('Missing H.264 video or AAC audio. No file attached.');
  if(file.size>128*1024*1024)throw Error('Choose a shorter clip for export.');
  return file;
 }finally{
  clearTimeout(timeout);cancelAnimationFrame(frame);video.pause();
  if(recorder?.state==='recording')recorder.stop();
  for(const track of [...original.getTracks(),...output.getTracks()])track.stop();
 }
}
