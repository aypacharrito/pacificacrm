import {createHash} from 'node:crypto';
import {instagramOwner,instagramAccount,instagramReady} from '../../../lib/instagram-account';
import {stageUpload,stageRead,stagingReady,verifyStage} from '../../../lib/instagram-stage';
import {workspaceRedis} from '../../../lib/workspace-redis';
import {seal,unseal} from '../../../lib/connected/store';
import type {Reel} from '../../../lib/instagram';

export const runtime='nodejs';
const respond=(value:unknown,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
const cas="if (redis.call('GET',KEYS[1]) or '')~=ARGV[1] then return 0 end redis.call('SET',KEYS[1],ARGV[2]) return 1";
class Issue extends Error{}
async function handle(request:Request){
 try{
  if(request.method==='POST'&&request.headers.get('origin')!==new URL(request.url).origin)return respond({error:'Open Pacifica to continue.'},403);
  const owner=await instagramOwner();
  if(!owner)return respond({error:'Sign in with full workspace access.'},403);
  const account=await instagramAccount(owner);
  const scope=digest(JSON.stringify([owner.workspace,owner.member]));
  const key='pacifica:instagram:reels:v1:'+scope;
  let raw=await workspaceRedis(['GET',key]);
  if(raw!==null&&typeof raw!=='string')throw Error();
  const rows=raw?unseal<Reel[]>(raw,key):[];
  // Use the original key as the Redis hash tag for atomic history moves.
  const history='{'+key+'}:history:'+account?.id;
  const view=()=>({ready:instagramReady(),account:account?{id:account.id,username:account.username,expires:account.expires}:null,storage:stagingReady(),items:account?rows.filter(r=>r.account===account.id):[]});
  const quotaFor=async(token:string,id:string)=>{
   const response=await fetch('https://graph.instagram.com/v27.0/'+id+'/content_publishing_limit?fields=quota_usage,config',{
    headers:{Authorization:'Bearer '+token},redirect:'manual',signal:AbortSignal.timeout(15000),cache:'no-store'
   });
   const usage=response.ok?(await response.json()).data?.[0]:null;
   const used=usage?.quota_usage,total=usage?.config?.quota_total;
   if(!Number.isSafeInteger(used)||used<0||!Number.isSafeInteger(total)||total<1)throw new Issue('Publishing quota unavailable. Check Instagram before continuing.');
   return {used:Number(used),total:Number(total)};
  };
  if(request.method==='GET'){
   const page=new URL(request.url).searchParams.get('history');
   if(page!==null&&account){
    if(!/^\d{1,6}$/.test(page))throw new Issue('Invalid history page.');
    const first=Number(page)*20;
    const values=await workspaceRedis(['LRANGE',history,first,first+20]);
    if(!Array.isArray(values))throw Error();
    const items=values.slice(0,20).map(s=>unseal<Reel>(s,history)).filter(r=>r.account===account.id);
    return respond({items,more:values.length>20,account:account.id});
   }
   if(account&&new URL(request.url).searchParams.get('quota')==='1'){
    try{return respond({...view(),quota:await quotaFor(account.token,account.id)})}
    catch{return respond({...view(),quota:null})}
   }
   return respond(view());
  }
  const text=await request.text();
  if(text.length>20000)return respond({error:'Shorten the request.'},413);
  const b=JSON.parse(text),id=b?.id;
  if(!account||account.expires<=Date.now()||account.id!==b?.account)return respond({error:'Reconnect Instagram and verify the selected account.'},409);
  if(b.action==='archive'){
   const completed=rows.filter(r=>r.account===account.id&&['published','cancelled','failed'].includes(r.state));
   if(!completed.length)return respond(view());
   const active=rows.filter(r=>!completed.includes(r));
   const move="if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end redis.call('LPUSH',KEYS[2],unpack(ARGV,3)) redis.call('SET',KEYS[1],ARGV[2]) return 1";
   if(typeof raw!=='string'||await workspaceRedis(['EVAL',move,2,key,history,raw,seal(active,key),...completed.reverse().map(r=>seal(r,history))])!==1)throw new Issue('Draft changed. Refresh before archiving.');
   return respond({...view(),items:active.filter(r=>r.account===account.id)});
  }
  if(typeof id!=='string'||!/^[0-9a-f-]{36}$/.test(id))throw new Issue('Missing draft identity.');
  const save=async()=>{
   const next=seal(rows,key);
   if(await workspaceRedis(['EVAL',cas,1,key,typeof raw==='string'?raw:'',next])!==1)throw new Issue('Draft changed. Refresh before continuing.');
   raw=next;
  };
  const graph=async(path:string,body?:object)=>{
   const r=await fetch('https://graph.instagram.com/v27.0/'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+account.token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),redirect:'manual',signal:AbortSignal.timeout(15000),cache:'no-store'});
   if(!r.ok)throw new Issue(r.status===401?'Reconnect Instagram. Check the account before retrying.':'Instagram rejected this request. Refresh and check the account before retrying.');
   return r.json();
  };
  let row=rows.find(r=>r.id===id);
  const object='instagram/'+scope+'/'+id+'.mp4';
  if(b.action==='draft'){
   if(!stagingReady())throw new Issue('Private video storage is not configured.');
   if(typeof b.hash!=='string'||!/^[a-f0-9]{64}$/.test(b.hash)||!Number.isSafeInteger(b.size)||b.size<1||b.size>128*1024**2||typeof b.caption!=='string'||b.caption.length>2200||b.rights!==true)throw new Issue('Check the MP4, caption and usage rights.');
   if(row&&(row.hash!==b.hash||row.size!==b.size||row.caption!==b.caption||row.account!==account.id))throw new Issue('This draft has different content. Start another draft.');
   if(!row){
    if(rows.length>=250)throw new Issue('Archive finished trials or cancel unused drafts, then archive them to make room.');
    row={id,hash:b.hash,size:b.size,account:account.id,caption:b.caption,state:'upload',created:Date.now()};
    rows.unshift(row);await save();
   }
   return respond({...view(),upload:row.state==='upload'?stageUpload(object,row.hash):undefined});
  }
  if(!row||row.account!==account.id)return respond({error:'Draft unavailable.'},404);
  if(b.action==='cancel'&&['upload','processing','ready'].includes(row.state)){
   row.state='cancelled';await save();
  }else if(b.action==='prepare'&&row.state==='upload'){
   if(!await verifyStage(object,row.size,row.hash))throw new Issue('Video verification failed. Reattach the same MP4.');
   row.state='creating';await save();
   const created=await graph(account.id+'/media',{media_type:'REELS',video_url:stageRead(object),caption:row.caption,trial_params:{graduation_strategy:'MANUAL'}});
   if(!/^\d+$/.test(created.id))throw new Issue('Container unconfirmed. Check Instagram.');
   row.container=String(created.id);row.state='processing';await save();
  }else if(b.action==='status'&&row.container&&['processing','ready','publishing'].includes(row.state)){
   const {status_code:state}=await graph(row.container+'?fields=status_code');
   if(state==='PUBLISHED')row.state='check Instagram';
   else if(['ERROR','EXPIRED'].includes(state))row.state='failed';
   else if(state==='FINISHED'&&row.state!=='publishing')row.state='ready';
   await save();
  }else if(b.action==='publish'&&row.state==='ready'&&row.container){
   if(b.approval!==row.hash)throw new Issue('Approve this exact video.');
   const quota=await quotaFor(account.token,account.id);
   if(quota.used>=quota.total)throw new Issue('Publishing quota exhausted. Wait for the rolling window to clear.');
   row.state='publishing';await save();
   const media=await graph(account.id+'/media_publish',{creation_id:row.container});
   if(!/^\d+$/.test(media.id))throw new Issue('Publication unconfirmed. Check Instagram.');
   row.media=String(media.id);row.state='published';row.published=Date.now();await save();
  }else if(b.action==='insights'&&row.state==='published'&&row.media){
   const metrics:Record<string,number|null>={};
   for(const name of ['views','reach','shares','saved']){
    const n=await graph(row.media+'/insights?metric='+name).then(r=>r.data?.[0]?.values?.[0]?.value).catch(()=>null);
    metrics[name]=Number.isSafeInteger(n)&&n>=0?n:null;
   }
   row.metrics=metrics;row.measured=Date.now();await save();
  }
  return respond(view());
 }catch(e){return respond({error:e instanceof Issue?e.message:'Action unconfirmed. Refresh before retrying.'},e instanceof Issue?409:503)}
}
export const GET=handle,POST=handle;
