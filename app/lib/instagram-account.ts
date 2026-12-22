import {createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import {accessScope,managedAccessState} from './account-access-policy';
import {getPacificaAccess} from './clerk-access';
import {isClerkConfigured} from './clerk-config';
import {isConnectedConfigured,seal,unseal} from './connected/store';
import {workspaceRedis} from './workspace-redis';

type Owner={workspace:string;member:string};
type Account={token:string;id:string;username:string;expires:number};
const scopes=['instagram_business_basic','instagram_business_content_publish','instagram_business_manage_insights'];

export async function instagramOwner():Promise<Owner|null>{
  if(!isClerkConfigured())return null;
  const access=await getPacificaAccess();
  if(!access.allowed||!access.userId||!access.accountUserId||!('accessMetadata' in access)||
    (access.userId!==access.accountUserId&&!access.teamRole)||
    [access.accessMetadata,access.memberMetadata].some(m=>accessScope(m??{})!=='full'||managedAccessState(m??{})==='paused'))return null;
  return {workspace:access.userId,member:access.accountUserId};
}

function storageKey(owner:Owner){
  const scope=createHash('sha256').update(JSON.stringify([owner.workspace,owner.member])).digest('hex');
  return 'pacifica:instagram:v1:{'+scope+'}';
}

export async function instagramAccount(owner:Owner):Promise<Account|null>{
  if(!isConnectedConfigured())return null;
  const key=storageKey(owner),raw=await workspaceRedis(['GET',key]);
  if(typeof raw!=='string')return null;
  const a=unseal<Account>(raw,key);
  return a.expires>Date.now()+30000?a:null;
}

export async function disconnectInstagram(owner:Owner){
  if(!isConnectedConfigured())throw Error();
  const key=storageKey(owner);
  // Also invalidate a pending browser flow or in-flight token exchange.
  const n=await workspaceRedis(['DEL',key,key+':state']);
  if(typeof n!=='number')throw Error();
}

export const instagramReady=()=>!!(process.env.PACIFICA_INSTAGRAM_APP_ID?.trim()&&process.env.PACIFICA_INSTAGRAM_APP_SECRET?.trim()&&isConnectedConfigured());
function config(origin:string){
  const app=process.env.PACIFICA_INSTAGRAM_APP_ID?.trim(),secret=process.env.PACIFICA_INSTAGRAM_APP_SECRET?.trim();
  if(!app||!secret||!isConnectedConfigured()||!origin.startsWith('https://'))throw Error();
  return {app,secret,redirect:origin+'/api/instagram/callback'};
}

const sign=(secret:string,key:string,redirect:string,nonce:string)=>
  createHmac('sha256',secret).update(JSON.stringify([key,redirect,nonce])).digest('base64url');

export async function startInstagram(owner:Owner,origin:string){
  const {app,secret,redirect}=config(origin),key=storageKey(owner);
  const nonce=randomBytes(24).toString('base64url');
  const state=nonce+'.'+sign(secret,key,redirect,nonce);
  if(await workspaceRedis(['SET',key+':state',state,'EX',600])!=='OK')throw Error();
  const url=new URL('https://www.instagram.com/oauth/authorize');
  url.search=new URLSearchParams({client_id:app,redirect_uri:redirect,response_type:'code',
    scope:scopes.join(','),state,enable_fb_login:'0',force_authentication:'1'}).toString();
  return url.href;
}

async function meta(url:string,init:RequestInit={}){
  const response=await fetch(url,{...init,cache:'no-store',redirect:'manual',signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw Error();
  const payload=await response.json();
  // Meta documents both a data envelope and flat examples for these APIs.
  const result=Array.isArray(payload?.data)?payload.data[0]:payload;
  if(!result||result.error)throw Error();
  return result;
}

export async function finishInstagram(owner:Owner,url:URL){
  const {app,secret,redirect}=config(url.origin),key=storageKey(owner);
  const state=url.searchParams.get('state')||'';
  if(!/^[\w-]{32}\.[\w-]{43}$/.test(state))throw Error();
  const [nonce,mac]=state.split('.');
  if(!timingSafeEqual(Buffer.from(mac),Buffer.from(sign(secret,key,redirect,nonce))))throw Error();
  const claim=randomBytes(24).toString('hex');
  const take="if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end redis.call('SET',KEYS[1],ARGV[2],'EX',120) return 1";
  if(await workspaceRedis(['EVAL',take,1,key+':state',state,claim])!==1)throw Error();
  const code=url.searchParams.get('code');
  if(url.searchParams.has('error')||!code||code.length>4096)return 'denied';
  const body=new FormData();
  for(const [k,v] of Object.entries({client_id:app,client_secret:secret,grant_type:'authorization_code',redirect_uri:redirect,code}))body.set(k,v);
  const temporary=await meta('https://api.instagram.com/oauth/access_token',{method:'POST',body});
  const granted=String(temporary.permissions||'').split(/[,\s]+/);
  if(!scopes.every(s=>granted.includes(s))||typeof temporary.access_token!=='string'||!temporary.access_token)return 'denied';
  const params=new URLSearchParams({grant_type:'ig_exchange_token',client_secret:secret,access_token:temporary.access_token});
  const {access_token:token,expires_in:seconds}=await meta('https://graph.instagram.com/access_token?'+params);
  if(typeof token!=='string'||!token||!Number.isSafeInteger(seconds)||seconds<60||seconds>86400*61)throw Error();
  const me=await meta('https://graph.instagram.com/v27.0/me?fields=user_id,username',{headers:{Authorization:'Bearer '+token}});
  if(me.account_type&&!['BUSINESS','MEDIA_CREATOR','CREATOR'].includes(me.account_type))return 'denied';
  // Use the professional ID returned by /me, not the app-scoped token exchange ID.
  const id=String(me.user_id),username=me.username;
  if(!/^\d{1,32}$/.test(id)||(typeof me.user_id==='number'&&!Number.isSafeInteger(me.user_id))||
    typeof username!=='string'||!username||username.length>120)throw Error();
  const sealed=seal({id,username,token,expires:Date.now()+seconds*1000},key);
  const save="if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end redis.call('SET',KEYS[2],ARGV[2],'EX',ARGV[3]) redis.call('DEL',KEYS[1]) return 1";
  if(await workspaceRedis(['EVAL',save,2,key+':state',key,claim,sealed,seconds])!==1)throw Error();
  return 'connected';
}
