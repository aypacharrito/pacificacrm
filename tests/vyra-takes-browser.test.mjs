// Run with PACIFICA_VIDEO_BROWSER and VYRA_MEDIA_TOOLS set to Chrome and FFmpeg's bin directory.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {createServer} from 'node:http';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {build} from 'esbuild';

async function render(helper){
 const signal=new AbortController().signal;
 const takes=[];
 for(const name of ['blue','red']){
  const file=new File([await (await fetch('/'+name+'.mp4')).blob()],name+'.mp4',{type:'video/mp4'});
  takes.push(await helper.inspectTake(file,signal));
 }
 const plan=helper.plan(takes);
 if(!plan.ready||plan.shots.length!==4||!(plan.duration>4&&plan.duration<5.4))throw Error('Unexpected cuts '+JSON.stringify(plan));
 return helper.exportTakes(takes,{opening:'Compare quotes',action:'Call for a review',identity:'Demo agency'},signal,()=>{});
}

test('two studio recordings keep their order and audio and lose quiet gaps',{skip:!process.env.PACIFICA_VIDEO_BROWSER},async()=>{
 const exec=(name,args)=>execFileSync(join(process.env.VYRA_MEDIA_TOOLS,name+'.exe'),args,{windowsHide:true});
 const js=await build({stdin:{contents:"import * as helper from './app/lib/vyra-takes.ts';("+render.toString()+")(helper).catch(e=>String(e)).then(data=>fetch('/receipt',{method:'POST',body:data}))",resolveDir:process.cwd()},bundle:true,write:false,platform:'browser',format:'esm',target:'esnext'});
 const tmp=await mkdtemp(join(tmpdir(),'pacifica-edit-test-'));
 const output=join(tmp,'output.mp4');
 for(const [color,tone] of [['blue',440],['red',880]]){
  exec('ffmpeg',['-loglevel','error','-f','lavfi','-i','color=c='+color+':s=640x360:d=4:r=30','-f','lavfi','-i',
   'sine=frequency='+tone+':duration=4','-af',"volume=0:enable='lt(t,0.55)+between(t,1.25,2.65)+gt(t,3.35)'",
   '-c:v','libx264','-c:a','aac',join(tmp,color+'.mp4')]);
 }
 const receipt=Promise.withResolvers();
 const server=createServer(async(req,res)=>{
  if(req.url==='/'){res.setHeader('Content-Type','text/html');return res.end('<script type="module" src="/test.js"></script>')}
  if(req.url==='/test.js'){res.setHeader('Content-Type','text/javascript');return res.end(js.outputFiles[0].contents)}
  if(['/blue.mp4','/red.mp4'].includes(req.url)){res.setHeader('Content-Type','video/mp4');return res.end(await readFile(join(tmp,req.url.slice(1))))}
  if(req.url==='/receipt'&&req.method==='POST'){
    const chunks=[];for await(const chunk of req)chunks.push(chunk);res.end();receipt.resolve(Buffer.concat(chunks));return;
  }
  res.writeHead(404);res.end();
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const chrome=spawn(process.env.PACIFICA_VIDEO_BROWSER,['--headless=new','--disable-gpu','--autoplay-policy=no-user-gesture-required','--disable-background-networking','--no-first-run','--disable-sync','--user-data-dir='+join(tmp,'profile'),'http://127.0.0.1:'+server.address().port+'/'],{windowsHide:true,stdio:'ignore'});
 chrome.on('error',receipt.reject);chrome.on('exit',code=>receipt.reject(Error('Browser exited '+code)));
 const timer=setTimeout(()=>receipt.reject(Error('No MP4 receipt')),25000);
 try{
  const bytes=await receipt.promise;
  if(bytes.length<1000)throw Error(bytes.toString());
  await writeFile(output,bytes);
  const {streams,format}=JSON.parse(exec('ffprobe',['-loglevel','error','-of','json','-show_entries','stream=codec_name,width,height:format=duration',output]));
  console.log(streams,format);
  assert.ok(streams.some(s=>s.codec_name==='aac')&&streams.some(s=>s.codec_name==='h264'&&s.width===720&&s.height===1280));
  assert.ok(+format.duration>4&&+format.duration<5.6);
  const frame=t=>exec('ffmpeg',['-loglevel','error','-i',output,'-ss',String(t),'-frames:v','1','-vf','scale=1:1,format=rgb24','-f','rawvideo','-']);
  assert.ok(frame(.5)[2]>170&&frame(3)[0]>170);
  const audio=exec('ffmpeg',['-loglevel','error','-i',output,'-vn','-ac','1','-ar','8000','-f','s16le','-']);
  const wave=new Int16Array(audio.buffer,audio.byteOffset,audio.length/2);
  const tone=t=>{
   const slice=wave.subarray(t*8000,(t+.2)*8000);
   assert.ok(slice.some(v=>v>250));
   return 5*slice.filter((v,i)=>v>0&&slice[i-1]<=0).length;
  };
  assert.ok(Math.abs(tone(.5)-440)<30);
  assert.ok(Math.abs(tone(2.9)-880)<45);
 }finally{
  clearTimeout(timer);server.close();server.closeAllConnections();
  if(chrome.pid&&chrome.exitCode===null)await new Promise(resolve=>{chrome.once('exit',resolve);chrome.kill()});
  await rm(tmp,{recursive:true,force:true,maxRetries:5});
 }
});
