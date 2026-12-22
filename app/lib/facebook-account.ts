import {createHash,randomBytes} from 'node:crypto';
import {isConnectedConfigured,seal,unseal} from './connected/store';
import {workspaceRedis} from './workspace-redis';

type Owner={workspace:string,member:string};
type Grant={token:string,expires:number};
type Asset={id:string,name:string,tasks?:string[],account_status?:number};
const graph='https://graph.facebook.com/v27.0/';
const keyFor=(o:Owner)=>'pacifica:facebook:v1:{'+createHash('sha256').update(JSON.stringify([o.workspace,o.member])).digest('hex')+'}';
function config(origin:string){
 const app=process.env.PACIFICA_FACEBOOK_APP_ID?.trim(),secret=process.env.PACIFICA_FACEBOOK_APP_SECRET?.trim();
 const login=process.env.PACIFICA_FACEBOOK_CONFIG_ID?.trim();
 if(!app||!secret||!login||!isConnectedConfigured()||!origin.startsWith('https://'))return null;
 return {app,secret,login,redirect:origin+'/api/facebook/callback'};
}
export async function startFacebook(o:Owner,origin:string){
 const c=config(origin);
 if(!c)throw Error();
 const state=randomBytes(32).toString('base64url');
 const url=new URL('https://www.facebook.com/v27.0/dialog/oauth');
 url.search=new URLSearchParams({client_id:c.app,config_id:c.login,redirect_uri:c.redirect,state,response_type:'code'}).toString();
 if(await workspaceRedis(['SET',keyFor(o)+':state',state,'EX',600])!=='OK')throw Error();
 return url.href;
}
async function read(path:string,token?:string){
 const response=await fetch(graph+path,{headers:token?{Authorization:'Bearer '+token}:{},redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(12000)});
 if(!response.ok)throw Error();
 const obj=await response.json();
 if(!obj||obj.error)throw Error();
 return obj;
}
export async function finishFacebook(o:Owner,url:URL){
 const c=config(url.origin),key=keyFor(o),state=url.searchParams.get('state')||'';
 if(!c||!/^[-_A-Za-z0-9]{43}$/.test(state))throw Error();
 const claim=randomBytes(24).toString('hex');
 const take="if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end redis.call('SET',KEYS[1],ARGV[2],'EX',120) return 1";
 if(await workspaceRedis(['EVAL',take,1,key+':state',state,claim])!==1)throw Error();
 const code=url.searchParams.get('code');
 if(!code||code.length>4096||url.searchParams.has('error'))return 'denied';
 const params={client_id:c.app,client_secret:c.secret};
 const first=await read('oauth/access_token?'+new URLSearchParams({...params,redirect_uri:c.redirect,code}));
 if(!first.access_token||typeof first.access_token!=='string')throw Error();
 const grant=await read('oauth/access_token?'+new URLSearchParams({...params,grant_type:'fb_exchange_token',fb_exchange_token:first.access_token}));
 const token=grant.access_token,ttl=grant.expires_in;
 if(typeof token!=='string'||!token||!Number.isSafeInteger(ttl)||ttl<60||ttl>86400*61)throw Error();
 const perms=await read('me/permissions?fields=permission,status',token);
 const names=new Set(perms.data.filter((p:{status:string})=>p.status==='granted').map((p:{permission:string})=>p.permission));
 if(!names.has('pages_show_list')||!names.has('ads_read'))return 'denied';
 const value=seal({token,expires:Date.now()+ttl*1000},key);
 const save="if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end redis.call('SET',KEYS[2],ARGV[2],'EX',ARGV[3]) redis.call('DEL',KEYS[1]) return 1";
 if(await workspaceRedis(['EVAL',save,2,key+':state',key,claim,value,ttl])!==1)throw Error();
 return 'authorized';
}
async function assets(edge:'accounts'|'adaccounts',token:string){
 const fields=edge==='accounts'?'id,name,tasks':'id,name,account_status';
 const query=new URLSearchParams({fields,limit:'100'});
 const data:Asset[]=[];
 for(let n=0;n<4;n++){
  const page=await read('me/'+edge+'?'+query,token);
  if(!Array.isArray(page.data))throw Error();
  for(const item of page.data){
   if(typeof item.name!=='string'||!(/^(act_)?\d{1,32}$/.test(item.id)))throw Error();
   data.push({id:String(item.id),name:item.name.slice(0,160),...(edge==='accounts'?
    {tasks:Array.isArray(item.tasks)?item.tasks.filter((t:unknown)=>typeof t==='string'):[]}:
    {account_status:Number.isInteger(item.account_status)?item.account_status:undefined})});
  }
  if(!page.paging?.next)return {data,more:false};
  const cursor=page.paging.cursors?.after;
  if(!cursor||typeof cursor!=='string')break;
  query.set('after',cursor);
 }
 return {data,more:true};
}
export async function facebookStatus(o:Owner,origin:string){
 const key=keyFor(o);
 if(!config(origin))return {ready:false};
 const raw=await workspaceRedis(['GET',key]);
 if(raw===null)return {ready:true,authorized:false};
 if(typeof raw!=='string')throw Error();
 const {token,expires}=unseal<Grant>(raw,key);
 if(expires<=Date.now()+30000)return {ready:true,authorized:false};
 const [pages,ads]=await Promise.all([assets('accounts',token).catch(()=>null),assets('adaccounts',token).catch(()=>null)]);
 if(await workspaceRedis(['GET',key])!==raw)throw Error();
 return {ready:true,authorized:true,pages,ads,expires};
}
export async function forgetFacebook(o:Owner){
 const key=keyFor(o);
 if(typeof await workspaceRedis(['DEL',key,key+':state'])!=='number')throw Error();
}
