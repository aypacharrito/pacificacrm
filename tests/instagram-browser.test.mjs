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
 const file=await (await fetch('/fixture.mp4')).blob();
 const video=document.createElement('video'),canvas=document.createElement('canvas');
 canvas.width=720;canvas.height=1280;document.body.append(video,canvas);
 await new Promise((ok,fail)=>{video.onloadeddata=ok;video.onerror=fail;video.src=URL.createObjectURL(file)});
 return helper.renderVertical(video,canvas,'Hello Pacifica',0.5,4.6,new AbortController().signal,()=>{});
}

test('local video edit preserves tone, hook, crop and trim',{skip:!process.env.PACIFICA_VIDEO_BROWSER},async()=>{
 const exec=(name,args)=>execFileSync(join(process.env.VYRA_MEDIA_TOOLS,name+'.exe'),args,{windowsHide:true});
 const js=await build({stdin:{contents:"import * as helper from './app/lib/instagram-render.ts';("+render.toString()+")(helper).catch(e=>String(e)).then(data=>fetch('/receipt',{method:'POST',body:data}))",resolveDir:process.cwd()},bundle:true,write:false,platform:'browser',format:'esm',target:'esnext'});
 const tmp=await mkdtemp(join(tmpdir(),'pacifica-edit-test-'));
 const input=join(tmp,'input.mp4'),output=join(tmp,'output.mp4');
 exec('ffmpeg',['-loglevel','error','-f','lavfi','-i','color=c=blue:s=640x360:d=5:r=30','-f','lavfi','-i','sine=frequency=440:duration=5','-c:v','libx264','-c:a','aac',input]);
 const receipt=Promise.withResolvers();
 const server=createServer(async(req,res)=>{
  if(req.url==='/'){res.setHeader('Content-Type','text/html');return res.end('<script type="module" src="/test.js"></script>')}
  if(req.url==='/test.js'){res.setHeader('Content-Type','text/javascript');return res.end(js.outputFiles[0].contents)}
  if(req.url==='/fixture.mp4'){res.setHeader('Content-Type','video/mp4');return res.end(await readFile(input))}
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
  const {streams,format}=JSON.parse(exec('ffprobe',['-loglevel','error','-of','json','-show_entries','stream=start_time,duration,codec_name,width,height,nb_frames,avg_frame_rate:format=duration',output]));
  console.log(streams,format);
  assert.ok(streams.some(s=>s.codec_name==='aac')&&streams.some(s=>s.codec_name==='h264'&&s.width===720&&s.height===1280));
  assert.ok(Math.abs(+format.duration-4.1)<0.4);
  const audio=exec('ffmpeg',['-loglevel','error','-i',output,'-vn','-ac','1','-ar','8000','-f','s16le','-']);
  assert.ok(new Int16Array(audio.buffer,audio.byteOffset,audio.length/2).some(n=>n>500));
  const white=t=>exec('ffmpeg',['-loglevel','error','-i',output,'-ss',String(t),'-frames:v','1','-vf','crop=600:100:60:220,format=gray','-f','rawvideo','-']).filter(x=>x>200).length;
  assert.ok(white(1)>100);assert.equal(white(3.8),0);
 }finally{
  clearTimeout(timer);server.close();server.closeAllConnections();
  if(chrome.pid&&chrome.exitCode===null)await new Promise(resolve=>{chrome.once('exit',resolve);chrome.kill()});
  await rm(tmp,{recursive:true,force:true,maxRetries:5});
 }
});
