import {createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import type {instagramOwner} from './instagram-account';
import {isConnectedConfigured,seal,unseal} from './connected/store';
import {workspaceRedis} from './workspace-redis';

type Owner=NonNullable<Awaited<ReturnType<typeof instagramOwner>>>;
type Account={token:string;refresh:string;id:string;name:string;expires:number;renewable:number};
/** video.upload sends drafts to the member's own TikTok inbox. Pacifica never asks for video.publish. */
const scopes=['user.info.basic','video.upload','video.list'];
const cas="if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end redis.call('SET',KEYS[1],ARGV[2],'EX',ARGV[3]) return 1";

function storageKey(owner:Owner){
  return 'pacifica:tiktok:v1:{'+createHash('sha256').update(JSON.stringify([owner.workspace,owner.member])).digest('hex')+'}';
}
function credentials(){
  const app=process.env.PACIFICA_TIKTOK_CLIENT_KEY?.trim(),secret=process.env.PACIFICA_TIKTOK_CLIENT_SECRET?.trim();
  return app&&secret&&isConnectedConfigured()?{app,secret}:null;
}
export const tiktokReady=()=>!!credentials();
function config(origin:string){
  const keys=credentials();
  if(!keys||!origin.startsWith('https://'))throw Error();
  return {...keys,redirect:origin+'/api/tiktok/callback'};
}
const sign=(secret:string,key:string,redirect:string,nonce:string)=>
  createHmac('sha256',secret).update(JSON.stringify([key,redirect,nonce])).digest('base64url');

/** TikTok answered and refused, so signing in again is the fix. Network trouble is a plain Error. */
class Refused extends Error{}
async function oauth(path:string,fields:Record<string,string>){
  return fetch('https://open.tiktokapis.com/v2/oauth/'+path+'/',{method:'POST',cache:'no-store',redirect:'manual',
    headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(fields).toString(),signal:AbortSignal.timeout(12000)});
}
async function tokens(fields:Record<string,string>){
  const response=await oauth('token',fields),t=await response.json();
  if(response.status<500&&t.error)throw new Refused();
  if(!response.ok)throw Error();
  const seconds=t.expires_in,life=t.refresh_expires_in;
  if(typeof t.access_token!=='string'||!t.access_token||typeof t.refresh_token!=='string'||!t.refresh_token||
    typeof t.open_id!=='string'||!/^[\w.-]{1,128}$/.test(t.open_id)||
    !Number.isSafeInteger(seconds)||seconds<60||!Number.isSafeInteger(life)||life<60)throw Error();
  return {id:t.open_id as string,token:t.access_token as string,refresh:t.refresh_token as string,scope:String(t.scope||'').split(/[,\s]+/),
    expires:Date.now()+seconds*1000,renewable:Date.now()+life*1000};
}

export async function startTikTok(owner:Owner,origin:string){
  const {app,secret,redirect}=config(origin),key=storageKey(owner);
  const nonce=randomBytes(24).toString('base64url'),state=nonce+'.'+sign(secret,key,redirect,nonce);
  if(await workspaceRedis(['SET',key+':state',state,'EX',600])!=='OK')throw Error();
  const url=new URL('https://www.tiktok.com/v2/auth/authorize/');
  url.search=new URLSearchParams({client_key:app,response_type:'code',scope:scopes.join(','),redirect_uri:redirect,state}).toString();
  return url.href;
}

export async function finishTikTok(owner:Owner,url:URL){
  const {app,secret,redirect}=config(url.origin),key=storageKey(owner),state=url.searchParams.get('state')||'';
  if(!/^[\w-]{32}\.[\w-]{43}$/.test(state))throw Error();
  const [nonce,mac]=state.split('.');
  if(!timingSafeEqual(Buffer.from(mac),Buffer.from(sign(secret,key,redirect,nonce))))throw Error();
  // Claim the sign-in once; disconnecting meanwhile invalidates it.
  const claim=randomBytes(24).toString('hex');
  if(await workspaceRedis(['EVAL',cas,1,key+':state',state,claim,120])!==1)throw Error();
  const code=url.searchParams.get('code');
  if(url.searchParams.has('error')||!code||code.length>4096)return 'denied';
  const {scope,...grant}=await tokens({client_key:app,client_secret:secret,code,grant_type:'authorization_code',redirect_uri:redirect});
  if(!scopes.every(s=>scope.includes(s)))return 'denied';
  const response=await fetch('https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name',{cache:'no-store',redirect:'manual',
    headers:{Authorization:'Bearer '+grant.token},signal:AbortSignal.timeout(12000)});
  const user=(await response.json())?.data?.user;
  if(!response.ok||user?.open_id!==grant.id||typeof user.display_name!=='string'||!user.display_name)throw Error();
  const account:Account={...grant,name:user.display_name.slice(0,120)};
  const save="if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end redis.call('SET',KEYS[2],ARGV[2],'EX',ARGV[3]) redis.call('DEL',KEYS[1]) return 1";
  if(await workspaceRedis(['EVAL',save,2,key+':state',key,claim,seal(account,key),life(account)])!==1)throw Error();
  return 'connected';
}
const life=(a:Account)=>Math.max(60,Math.floor((a.renewable-Date.now())/1000));

/** The connected account with a working token. TikTok tokens last a day, so an expired one is renewed here. */
export async function tiktokAccount(owner:Owner):Promise<Account|null>{
  const keys=credentials();
  if(!keys)return null;
  const key=storageKey(owner),raw=await workspaceRedis(['GET',key]);
  if(typeof raw!=='string')return null;
  const saved=unseal<Account>(raw,key);
  if(saved.expires>Date.now()+60000)return saved;
  if(saved.renewable<=Date.now())return null;
  let next:Account;
  try{
    const {id,token,refresh,expires,renewable}=await tokens({client_key:keys.app,client_secret:keys.secret,grant_type:'refresh_token',refresh_token:saved.refresh});
    if(id!==saved.id)return null;
    next={...saved,token,refresh,expires,renewable};
  }catch(error){
    // Another tab may have renewed it first and rotated the refresh token.
    const now=await workspaceRedis(['GET',key]),other=typeof now==='string'&&now!==raw?unseal<Account>(now,key):null;
    if(other&&other.expires>Date.now())return other;
    if(error instanceof Refused)return null;
    throw Error('TikTok sign-in could not be renewed.');
  }
  if(await workspaceRedis(['EVAL',cas,1,key,raw,seal(next,key),life(next)])===1)return next;
  // Disconnected or renewed elsewhere while this was running: use only what is saved now.
  const now=await workspaceRedis(['GET',key]);
  return typeof now==='string'?unseal<Account>(now,key):null;
}

export async function disconnectTikTok(owner:Owner){
  if(!isConnectedConfigured())throw Error();
  const key=storageKey(owner),keys=credentials(),raw=await workspaceRedis(['GET',key]);
  if(typeof await workspaceRedis(['DEL',key,key+':state'])!=='number')throw Error();
  // Pacifica's copy is gone either way; also ask TikTok to drop the authorization.
  if(keys&&typeof raw==='string')try{await oauth('revoke',{client_key:keys.app,client_secret:keys.secret,token:unseal<Account>(raw,key).token})}catch{}
}
