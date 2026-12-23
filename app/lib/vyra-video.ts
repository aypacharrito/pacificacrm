export const seconds=12;
export const messageLimit=84;

export function downloadClip(file:File){
 const url=URL.createObjectURL(file),link=document.createElement('a');
 link.href=url;link.download=file.name;link.click();
 setTimeout(()=>URL.revokeObjectURL(url),30000);
}
export function scenesFor(text:string){
 const rows=text.trim().split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
 // A writer may use more than one sentence within a single scene.
 if(rows.length===3)return rows;
 const parts=rows.flatMap(s=>s.split(/(?<=[.!?])\s+/));
 return [parts[0]||'',parts[1]||'',parts.slice(2).join(' ')];
}

function wrap(ctx:CanvasRenderingContext2D,text:string){
 const lines:string[]=[];
 let line='';
 for(const word of text.trim().split(/\s+/)){
  const candidate=line+word;
  if(line&&ctx.measureText(candidate).width>562){lines.push(line);line=''}
  for(const char of word){
   if(ctx.measureText(line+char).width>562){lines.push(line);line=''}
   line+=char;
  }
  line+=' ';
 }
 lines.push(line.trim());
 return lines.map(s=>s.trim());
}

// All artwork and sound are produced locally. No microphone, remote font or stock media.
export function paintScene(canvas:HTMLCanvasElement,lines:string[],brand:string,elapsed:number,tone=0){
 const c=canvas.getContext('2d');
 if(!c)return;
 const t=Math.min(seconds-.001,Math.max(0,elapsed));
 const scene=Math.floor(t/4),phase=t%4;
 const ease=1-Math.pow(1-Math.min(1,phase/.55),3);
 const colors=['#8ef5df','#fed998','#99c5ff'];
 // Each video in a set starts on its own color, so they are easy to tell apart.
 const hue=(scene+tone)%3,accent=colors[hue];
 c.save();
 c.scale(canvas.width/720,canvas.height/1280);
 const bg=c.createLinearGradient(90,0,600,1170);
 bg.addColorStop(0,'#0b1828');bg.addColorStop(1,['#0b4250','#432f40','#183e71'][hue]);
 c.fillStyle=bg;c.fillRect(0,0,720,1280);
 for(let i=0;i<22;i++){
  c.beginPath();
  for(let x=-12;x<=740;x+=8){
   const y=1050+i*11+Math.sin(x/121+t*.82+i*.063)*74+Math.cos(x/215-t*.7+i*.04)*46;
   c.lineTo(x,y);
  }
  c.lineWidth=2;c.strokeStyle=accent;c.globalAlpha=.14+i*.016;c.stroke();
 }
 c.globalAlpha=1;
 c.font='600 31px Arial';c.fillStyle='white';
 c.fillText(brand,70,179,555);
 for(let i=0;i<3;i++){
  c.fillStyle='#ffffff35';c.fillRect(70+i*186,225,174,5);
  c.fillStyle=accent;c.fillRect(70+i*186,225,174*Math.min(1,Math.max(0,t/4-i)),5);
 }
 c.translate(0,(1-ease)*36);c.globalAlpha=Math.min(1,.24+ease);
 c.fillStyle=accent;c.font='bold 40px Arial';c.fillText('0'+(scene+1),70,385);
 c.fillRect(70,414,46+ease*52,6);
 let size=79,rows:string[];
 do{
  c.font='bold '+size+'px Arial';
  rows=wrap(c,lines[scene]);
  if(rows.length*size*1.13<=462)break;
  size-=2;
 }while(size>=37);
 rows.forEach((row,i)=>{
  c.fillStyle=i===rows.length-1?accent:'#fff';
  c.fillText(row,68,481+size*.72+i*size*1.13,562);
 });
 c.restore();
}

export async function makeVideo(canvas:HTMLCanvasElement,lines:string[],brand:string,signal:AbortSignal,progress:(percent:number)=>void,tone=0){
 const mime=typeof MediaRecorder!=='undefined'&&['avc1.42E01F','avc1.42E028','avc1'].map(codec=>'video/mp4;codecs='+codec+',mp4a.40.2').find(x=>MediaRecorder.isTypeSupported(x));
 if(!mime||!canvas.captureStream||typeof AudioContext==='undefined')throw Error('Use desktop Chrome or Edge with H.264 and AAC recording enabled.');
 if(lines.length!==3||lines.some(s=>!s.trim()||s.length>messageLimit)||brand.length>52)throw Error('Check all three scenes and the footer.');
 if(document.hidden)throw Error('Keep Vyra visible during export.');
 const audio=new AudioContext(),out=audio.createMediaStreamDestination();
 const stream=canvas.captureStream(30);
 stream.addTrack(out.stream.getAudioTracks()[0]);
 let recorder:MediaRecorder|undefined;
 try{
  await audio.resume();
  signal.throwIfAborted();
  const writer=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:3500000,audioBitsPerSecond:128000});
  recorder=writer;
  const parts:Blob[]=[];
  await new Promise<void>((resolve,reject)=>{
   let frame=0,done=false;
   const cleanup=()=>{cancelAnimationFrame(frame);clearTimeout(timeout);signal.removeEventListener('abort',cancel);document.removeEventListener('visibilitychange',hidden)};
   const fail=(message:string)=>{cleanup();reject(Error(message))};
   const cancel=()=>fail('Export cancelled.');
   const hidden=()=>{if(document.hidden)fail('Export stopped. Keep Vyra visible and try again.')};
   const timeout=setTimeout(()=>fail('Export stalled. Try again.'),18000);
   writer.ondataavailable=e=>{if(e.data.size)parts.push(e.data)};
   writer.onerror=()=>fail('Could not encode the video.');
   writer.onstop=()=>{cleanup();if(done)resolve();else fail('Recording ended early.')};
   signal.addEventListener('abort',cancel);document.addEventListener('visibilitychange',hidden);
   const start=performance.now();
   const draw=()=>{
    const time=(performance.now()-start)/1000;
    paintScene(canvas,lines,brand,time,tone);
    progress(Math.min(100,Math.floor(time*100/seconds)));
    if(time>=seconds){done=true;writer.stop()}else frame=requestAnimationFrame(draw);
   };
   try{
    writer.start();
    for(const [i,note] of [293.66,369.99,440,329.63,440,493.88,369.99,440,587.33].entries()){
     const at=audio.currentTime+Math.floor(i/3)*4+i%3*.25+.09;
     const osc=audio.createOscillator(),gain=audio.createGain();
     osc.frequency.value=note;osc.connect(gain).connect(out);
     gain.gain.setValueAtTime(0,at);gain.gain.linearRampToValueAtTime(.08,at+.04);
     gain.gain.exponentialRampToValueAtTime(.0001,at+2.5);osc.start(at);osc.stop(at+2.6);
    }
    draw();
   }catch{fail('This device could not start MP4 recording.')}
  });
  signal.throwIfAborted();
  const file=new File(parts,'vyra-'+Date.now()+'.mp4',{type:'video/mp4'});
  const header=new TextDecoder('latin1').decode(await file.slice(0,65536).arrayBuffer());
  if(!header.includes('ftyp')||!header.includes('avcC')||!header.includes('mp4a'))throw Error('This device did not produce a complete MP4.');
  return file;
 }finally{
  if(recorder?.state==='recording')recorder.stop();
  stream.getTracks().forEach(t=>t.stop());await audio.close();
 }
}
