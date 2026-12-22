import {createHash} from 'node:crypto';
import {instagramOwner as socialOwner} from '../../../lib/instagram-account';
import {tiktokAccount,tiktokReady} from '../../../lib/tiktok-account';
import {workspaceRedis} from '../../../lib/workspace-redis';
import {seal,unseal} from '../../../lib/connected/store';
import {TIKTOK_MAX_BYTES,tiktokPieces,type TikTokDraft,type TikTokVideo} from '../../../lib/tiktok';

export const runtime='nodejs';
export const dynamic='force-dynamic';
type Row=TikTokDraft&{upload?:string};
const respond=(value:unknown,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
const cas="if (redis.call('GET',KEYS[1]) or '')~=ARGV[1] then return 0 end redis.call('SET',KEYS[1],ARGV[2]) return 1";
class Issue extends Error{}
const reasons:Record<string,string>={
  spam_risk_too_many_pending_share:'TikTok allows 5 unposted drafts a day. Post or delete the ones in your TikTok inbox first.',
  spam_risk_user_banned_from_posting:'TikTok says this account can’t post right now.',
  scope_not_authorized:'Reconnect TikTok and allow every permission it lists.',
  access_token_invalid:'Reconnect TikTok.',
  rate_limit_exceeded:'TikTok is busy. Wait a minute and try again.',
};
/** The server only ever uploads to TikTok's own upload hosts. */
const uploadHost=(value:unknown)=>{try{const u=new URL(String(value));return u.protocol==='https:'&&/^open-upload[\w-]*\.tiktok(?:apis|cdn)\.com$/.test(u.hostname)}catch{return false}};
const count=(value:unknown)=>Number.isSafeInteger(value)&&(value as number)>=0?value as number:null;

async function handle(request:Request){
 try{
  if(request.method!=='GET'&&request.headers.get('origin')!==new URL(request.url).origin)return respond({error:'Open Pacifica to continue.'},403);
  const owner=await socialOwner();
  if(!owner)return respond({error:'Sign in with full workspace access.'},403);
  const account=await tiktokAccount(owner);
  const key='pacifica:tiktok:drafts:v1:'+createHash('sha256').update(JSON.stringify([owner.workspace,owner.member])).digest('hex');
  let raw=await workspaceRedis(['GET',key]);
  if(raw!==null&&typeof raw!=='string')throw Error();
  const rows=raw?unseal<Row[]>(raw,key):[];
  const view=()=>({ready:tiktokReady(),account:account?{id:account.id,name:account.name}:null,
   items:account?rows.filter(r=>r.account===account.id).map(({upload,...row})=>{void upload;return row}):[]});
  const tiktok=async(path:string,body:object)=>{
   const r=await fetch('https://open.tiktokapis.com/v2/'+path,{method:'POST',cache:'no-store',redirect:'manual',signal:AbortSignal.timeout(15000),
    headers:{Authorization:'Bearer '+account!.token,'Content-Type':'application/json; charset=UTF-8'},body:JSON.stringify(body)});
   const value=await r.json().catch(()=>null),code=value?.error?.code;
   if(!r.ok||code!=='ok')throw new Issue(reasons[code]||'TikTok rejected this request. Refresh and try again.');
   return value.data;
  };
  if(request.method==='GET'){
   if(new URL(request.url).searchParams.get('view')!=='recent')return respond(view());
   if(!account)return respond({error:'Connect TikTok first.'},409);
   const data=await tiktok('video/list/?fields=id,title,video_description,create_time,share_url,view_count,like_count,comment_count,share_count',{max_count:20});
   const videos:TikTokVideo[]=(Array.isArray(data?.videos)?data.videos:[]).map((v:Record<string,unknown>)=>({
    id:String(v.id),title:String(v.title||v.video_description||'').slice(0,300),
    url:/^https:\/\/(?:www\.)?tiktok\.com\//.test(String(v.share_url))?String(v.share_url):'',created:Number(v.create_time)*1000||0,
    views:count(v.view_count),likes:count(v.like_count),comments:count(v.comment_count),shares:count(v.share_count)}));
   return respond({videos});
  }
  const save=async()=>{
   const next=seal(rows,key);
   if(await workspaceRedis(['EVAL',cas,1,key,typeof raw==='string'?raw:'',next])!==1)throw new Issue('Draft changed. Refresh before continuing.');
   raw=next;
  };
  if(!account)return respond({error:'Reconnect TikTok.'},409);

  // One piece of the video. The upload address stays on the server.
  if(request.method==='PUT'){
   const query=new URL(request.url).searchParams,row=rows.find(r=>r.id===query.get('id')&&r.account===account.id),from=Number(query.get('from'));
   if(!row||row.state!=='uploading'||!row.upload||!uploadHost(row.upload))return respond({error:'Draft unavailable.'},404);
   if(from!==row.sent)throw new Issue('This upload is out of step. Start the clip again.');
   const end=tiktokPieces(row.size).end(from);
   if(Number(request.headers.get('content-length')||end-from)!==end-from)throw new Issue('The video changed while uploading. Start the clip again.');
   const piece=await request.arrayBuffer();
   if(piece.byteLength!==end-from)throw new Issue('The video changed while uploading. Start the clip again.');
   const sent=await fetch(row.upload,{method:'PUT',redirect:'manual',body:piece,signal:AbortSignal.timeout(90000),
    headers:{'Content-Type':'video/mp4','Content-Range':'bytes '+from+'-'+(end-1)+'/'+row.size}});
   if(sent.status!==(end===row.size?201:206)){
    row.state='failed';row.reason='TikTok did not accept the upload.';delete row.upload;await save();
    throw new Issue('TikTok did not accept the upload. Start the clip again.');
   }
   row.sent=end;
   if(end===row.size){row.state='processing';delete row.upload}
   await save();
   return respond(view());
  }

  const text=await request.text();
  if(text.length>5000)return respond({error:'Shorten the request.'},413);
  const b=JSON.parse(text),id=b?.id;
  if(b?.account!==account.id)return respond({error:'Reconnect TikTok and check the selected account.'},409);
  if(typeof id!=='string'||!/^[0-9a-f-]{36}$/.test(id))throw new Issue('Missing draft identity.');
  const row=rows.find(r=>r.id===id);
  if(b.action==='start'){
   if(row)throw new Issue('This clip was already started. Refresh to check it.');
   if(!Number.isSafeInteger(b.size)||b.size<1||b.size>TIKTOK_MAX_BYTES||typeof b.name!=='string'||b.name.length>200||b.rights!==true)throw new Issue('Choose an MP4 up to 128 MB and confirm you have the rights.');
   const {chunk,count:total}=tiktokPieces(b.size);
   const data=await tiktok('post/publish/inbox/video/init/',{source_info:{source:'FILE_UPLOAD',video_size:b.size,chunk_size:chunk,total_chunk_count:total}});
   if(typeof data?.publish_id!=='string'||!data.publish_id||data.publish_id.length>100||!uploadHost(data.upload_url))throw new Issue('TikTok did not open an upload. Try again.');
   rows.unshift({id,account:account.id,name:b.name,size:b.size,created:Date.now(),sent:0,state:'uploading',publish:data.publish_id,upload:data.upload_url});
   rows.splice(100);await save();
  }else if(b.action==='status'&&row&&row.account===account.id&&['processing','in your TikTok inbox','check TikTok'].includes(row.state)){
   const data=await tiktok('post/publish/status/fetch/',{publish_id:row.publish});
   if(data?.status==='SEND_TO_USER_INBOX')row.state='in your TikTok inbox';
   else if(data?.status==='PUBLISH_COMPLETE')row.state='posted';
   else if(data?.status==='FAILED'){row.state='failed';row.reason=String(data.fail_reason||'').replaceAll('_',' ').slice(0,120)||undefined}
   else if(!/^PROCESSING_/.test(String(data?.status)))row.state='check TikTok';
   await save();
  }else return respond({error:'Draft unavailable.'},404);
  return respond(view());
 }catch(e){return respond({error:e instanceof Issue?e.message:'Action unconfirmed. Refresh before retrying.'},e instanceof Issue?409:503)}
}
export const GET=handle,POST=handle,PUT=handle;
