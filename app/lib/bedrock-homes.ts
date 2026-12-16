import {dayPT,pdfRoot,validDay} from './property-desk';
import {workspaceRedis} from './workspace-redis';
import type {Inputs} from './cove-paper';

// Public verification key only. The matching non-exportable key remains in Windows.
const publicKey='BFUtgkahqZjBDeVhk8CG8r95U/x2e0srpJLFBkwSfnojsQ1LgeyuV/eLUo5PmsaFt3A6aJMjXLBl4Qho5DfX7BE=';
const key='pacifica:properties:bedrock:v1';
type PublicDigest={at:number;homes:Inputs[]};
const bytes=(s:string)=>Uint8Array.from(atob(s),ch=>ch.charCodeAt(0));

export function readDigest(input:string,now=Date.now()):PublicDigest|null{
 try{
  const data=JSON.parse(input);
  if(!Number.isSafeInteger(data.at)||data.at>now+60000||now-data.at>36*3600000||
    !Array.isArray(data.homes)||data.homes.length>24)return null;
  const today=dayPT(now),homes:Inputs[]=[];
  for(const row of data.homes){
   const {city,zip,type,quote,posted,deadline,origin}=row;
   if(![city,zip,type,quote,posted,deadline,origin].every(v=>typeof v==='string')||
    !/^[A-Za-z .'-]{2,55}$/.test(city)||!/^9[0-6]\d{3}$/.test(zip)||
    !['Residential','House','Condo','Multi-family'].includes(type)||
    !/^(?:[1-9]\d{0,8}(?:\.\d{1,2})?)?$/.test(quote)||!validDay(posted)||!validDay(deadline)||
    posted>dayPT(data.at)||!/^[a-z0-9_-]{1,85}\.pdf$/i.test(origin))return null;
   if(deadline<=today)continue;
   homes.push({city,name:city+' · '+type+' · '+zip+' · '+origin.slice(0,-4),zip,type,quote,posted,deadline,origin,source:pdfRoot+origin,
    backup:dayPT(data.at),kind:'deal',stage:'Research'});
  }
  return {at:data.at,homes};
 }catch{return null}
}
export async function acceptDigest(body:string,signature:string,now=Date.now()){
 if(body.length>12000||!/^[A-Za-z0-9+/]{86}==$/.test(signature))return false;
 const verify=await crypto.subtle.importKey('raw',bytes(publicKey),{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
 if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},verify,bytes(signature),new TextEncoder().encode(body)))return false;
 const digest=readDigest(body,now);
 if(!digest||Math.abs(digest.at-now)>600000)return false;
 const newer="local prev=redis.call('GET',KEYS[1]); if prev and cjson.decode(prev).at>=tonumber(ARGV[1]) then return 0 end; redis.call('SET',KEYS[1],ARGV[2],'EX',129600); return 1";
 return await workspaceRedis(['EVAL',newer,1,key,digest.at,JSON.stringify(digest)])===1;
}
export async function bedrockHomes(){
 const raw=await workspaceRedis(['GET',key]);
 return typeof raw==='string'?readDigest(raw)?.homes||[]:[];
}
