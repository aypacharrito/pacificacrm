import {workspaceRedis} from './workspace-redis';
import {court,dayPT,hourPT,pdfRoot,validDay,type Notice,type Feed} from './property-desk';
import type {Inputs} from './cove-paper';

const indexKey='pacifica:property:court:v2:';
const cacheKey='pacifica:property:public:v1:';
export const validFile=(file:string)=>/^[A-Za-z0-9_-]{1,85}\.pdf$/i.test(file);
export function parseSales(html:string,today:string){
 if(!html.includes('views-field-field-nos-category')||!html.includes('views-field-field-nos-saledate'))throw Error('Unrecognized index');
 const files=new Map<string,Notice>();
 for(const row of html.split(/<\/tr>/i)){
  if(!/>\s*Real Property\s*<\/td>/i.test(row))continue;
  const [date,posted]=[...row.matchAll(/content="(\d{4}-\d\d-\d\d)T/g)].map(m=>m[1]);
  const file=row.split('href="'+pdfRoot)[1]?.split('"')[0];
  if(file&&validFile(file)&&validDay(date)&&validDay(posted)&&date>today&&posted<=today)files.set(file,{file,date,posted});
 }
 return [...files.values()].sort((a,b)=>b.posted.localeCompare(a.posted)).slice(0,20);
}
export async function readPublic(url:string,max:number,headers?:Record<string,string>){
 const res=await fetch(url,{signal:AbortSignal.timeout(9000),redirect:'error',headers:headers??{'Accept':url.endsWith('.pdf')?'application/pdf':'text/html','Accept-Language':'en-US'}});
 if(!res.ok||!res.body||Number(res.headers.get('content-length'))>max)throw Error('Source unavailable');
 const reader=res.body.getReader(),chunks:Uint8Array[]=[];
 let size=0;
 try{
  for(;;){
   const part=await reader.read();
   if(part.done)break;
   size+=part.value.length;
   if(size>max)throw Error('Too large');
   chunks.push(part.value);
  }
 }finally{await reader.cancel().catch(()=>{})}
 return Buffer.concat(chunks);
}
// Only a specifically configured workspace may use its licensed feed. Drop listing contacts.
export function listed(data:unknown,today:string):Inputs[]{
 if(!Array.isArray(data))throw Error('Invalid listings');
 return data.flatMap(x=>{
  if(x?.status!=='Active'||x.state!=='CA'||x.propertyType!=='Single Family'||!Number.isSafeInteger(x.price)||x.price<=0||
    typeof x.formattedAddress!=='string'||!x.formattedAddress.trim()||!/^9[0-6]\d{3}$/.test(x.zipCode)||typeof x.id!=='string'||!x.id||
    typeof x.listedDate!=='string'||!validDay(x.listedDate.slice(0,10))||x.listedDate.slice(0,10)>today)return [];
  return [{kind:'deal',stage:'Research',name:x.formattedAddress.slice(0,160),type:'House',zip:String(x.zipCode),origin:'rc-'+x.id.slice(0,180),
   posted:x.listedDate.slice(0,10),quote:String(x.price),source:'RentCast · '+x.id.slice(0,180)}];
 }).slice(0,50);
}
async function listingFeed(day:string){
 const api=process.env.PACIFICA_RENTCAST_KEY?.trim();
 if(!api||!process.env.PACIFICA_RENTCAST_WORKSPACE?.trim())return {homes:[],listings:'off' as const};
 const key=cacheKey+'rent:'+process.env.PACIFICA_RENTCAST_WORKSPACE.trim()+':'+day;
 const saved=await workspaceRedis(['GET',key]);
 if(typeof saved==='string'&&saved!=='pending')return {homes:JSON.parse(saved) as Inputs[],listings:'ready' as const};
 if(await workspaceRedis(['SET',key,'pending','NX','EX',90000])!=='OK')throw Error('Check later');
 const url='https://api.rentcast.io/v1/listings/sale?state=CA&status=Active&propertyType=Single%20Family&daysOld=7&limit=50';
 const homes=listed(JSON.parse((await readPublic(url,2000000,{'X-Api-Key':api})).toString()),day);
 await workspaceRedis(['SET',key,JSON.stringify(homes),'EX',90000]);
 return {homes,listings:'ready' as const};
}
export async function propertyFeed(workspace?:string):Promise<Feed>{
 const now=Date.now(),today=dayPT(now);
 const key=indexKey+today+(hourPT(now)<8?':early':'');
 const raw=await workspaceRedis(['GET',key]);
 const result:Feed={at:now,courtOk:false,notices:[],homes:[],listings:'off'};
 if(typeof raw==='string')Object.assign(result,JSON.parse(raw));
 else{
  for(const url of [court+'/Real%20Property',court]){
   try{
    result.notices=parseSales((await readPublic(url,1200000)).toString(),today);
    result.courtOk=true;
    break;
   }catch{ /* Try the other official index. */ }
  }
  const previous=indexKey+'last';
  if(result.courtOk)await workspaceRedis(['SET',previous,JSON.stringify(result),'EX',172800]);
  else{
   const old=await workspaceRedis(['GET',previous]);
   if(typeof old==='string'){
    const last=JSON.parse(old) as Feed;
    result.cachedAt=last.at;
    result.notices=last.notices.filter(n=>n.date>today);
   }
  }
  await workspaceRedis(['SET',key,JSON.stringify(result),'EX',result.courtOk?90000:120]);
 }
 if(workspace&&process.env.PACIFICA_RENTCAST_WORKSPACE?.trim()===workspace&&hourPT(now)>=8){
  try{Object.assign(result,await listingFeed(today))}catch{result.listings='failed'}
 }
 return result;
}
