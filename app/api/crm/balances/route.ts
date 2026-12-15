import {randomUUID,createHash} from 'node:crypto';
import {getPacificaAccess} from '../../../lib/clerk-access';
import {accountAllows} from '../../../lib/account-access-policy';
import {workspaceRedis,workspaceRedisConfig,readStoredWorkspace} from '../../../lib/workspace-storage';
import {openWorkspaceRecord,sealWorkspaceRecord,workspaceEncryptionKey,isSealedWorkspace} from '../../../lib/workspace-crypto';
import {changeStatement,type Statement} from '../../../lib/client-balances';

export const runtime='nodejs';
const reply=(v:unknown,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'private, no-store',Vary:'Cookie, Authorization'}});
const reject=(error:string,status=400)=>reply({error},status);
const cas=`
 if (redis.call('GET',KEYS[1]) or '')~=ARGV[1] or (redis.call('GET',KEYS[2]) or '')~=ARGV[2] then return 0 end
 redis.call('SET',KEYS[tonumber(ARGV[3])],ARGV[4])
 return 1`;
async function handle(request:Request){
 try{
  const a=await getPacificaAccess();
  if(!a.allowed||a.role!=='owner'||a.accountUserId!==a.userId||!a.userId||!accountAllows(a,'/api/crm/balances',request.method)||request.headers.get('x-pacifica-workspace')!==a.userId)return reject('Workspace owner access required.',403);
  const enc=workspaceEncryptionKey();
  if(!enc||!workspaceRedisConfig().url)return reject('Encrypted billing storage is unavailable.',503);
  const ws=await readStoredWorkspace(a.userId);
  const lead=Number(new URL(request.url).searchParams.get('client'));
  const contacts=(ws?.leads||[]).filter((p):p is {id:number;importedAt:string;deletedAt?:string}=>Boolean(p&&typeof p==='object'&&'id' in p&&p.id===lead));
  const stamp=contacts[0]?.importedAt;
  if(!Number.isSafeInteger(lead)||!stamp||contacts.length!==1||contacts[0].deletedAt||encodeURIComponent(stamp)!==request.headers.get('x-contact-stamp'))return reject('Save the contact and confirm its identity first.',409);
  const base='pacifica:fees:v1:'+a.userId;
  const keys=[base+':'+lead+':'+createHash('sha256').update(stamp).digest('hex'),base+':branding'];
  const raw=await Promise.all(keys.map(async key=>{
   const v=await workspaceRedis(['GET',key]);
   if(v===null)return '';
   if(typeof v!=='string'||!isSealedWorkspace(v))throw Error();
   return v;
  }));
  const read=(i:number)=>JSON.parse(openWorkspaceRecord(raw[i],keys[i],enc));
  const account=raw[0]?read(0):{revision:'0',ledger:{entries:[]}};
  const style=raw[1]?read(1):{revision:'0',branding:{link:'',recipient:'',logo:''}};
  const state:Statement={ledger:account.ledger,branding:style.branding,revision:account.revision+'.'+style.revision};
  if(request.method==='GET')return reply(state);
  if(!request.headers.get('content-type')?.startsWith('application/json')||Number(request.headers.get('content-length'))>150000)return reject('Check the size and format.');
  const body=await request.json().catch(()=>null);
  if(!body?.change||state.revision!==body.revision)return reject('Balance changed. Reopen the record to review it.',409);
  const id=randomUUID(),branding=body.change.action==='branding';
  let updated:Statement;
  try{updated=changeStatement(state,body.change,new Date().toISOString(),id)}
  catch(e){return reject(e instanceof Error&&!(e instanceof TypeError)?e.message:'Check the billing details.')}
  const data=JSON.stringify(branding?{revision:id,branding:updated.branding}:{revision:id,ledger:updated.ledger});
  if(Buffer.byteLength(data)>1_000_000)return reject('Ledger storage limit reached.',413);
  const index=branding?1:0;
  const saved=await workspaceRedis(['EVAL',cas,2,...keys,...raw,index+1,sealWorkspaceRecord(data,keys[index],enc)]);
  if(saved!==1)return reject('Another edit was saved. Reopen the record.',409);
  return reply({...updated,revision:branding?account.revision+'.'+id:id+'.'+style.revision});
 }catch{return reject('Reopen the record to verify the balance before retrying.',503)}
}
export const GET=handle;
export const POST=handle;
