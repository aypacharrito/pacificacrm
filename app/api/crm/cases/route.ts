import {accountAllows} from '../../../lib/account-access-policy';
import {getPacificaAccess} from '../../../lib/clerk-access';
import {caseStore,CaseError} from '../../../lib/client-case-store';
import {readStoredWorkspace,workspaceRedis,workspaceRedisConfig} from '../../../lib/workspace-storage';

export const runtime='nodejs';
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Vary':'Cookie, Authorization'};
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers});

async function handle(request:Request){
 try{
  const access=await getPacificaAccess();
  if(!access.allowed||!accountAllows(access,'/api/crm/cases',request.method)||access.role!=='owner'||access.userId!==access.accountUserId||request.headers.get('x-pacifica-workspace')!==access.userId)throw new CaseError('Workspace owner access required.',403);
  if(!workspaceRedisConfig().url)throw new CaseError('Private case storage is unavailable.',503);
  const workspace=await readStoredWorkspace(access.userId);
  if(!workspace)throw new CaseError('Save your workspace first.',409);
  if((request.headers.get('x-pacifica-industry')||'legal')!==workspace.profile.industry)throw new CaseError('Wait for your workspace type to sync, then refresh.',409);
  const store=await caseStore({workspace:access.userId,member:access.accountUserId,role:access.role,industry:workspace.profile.industry},workspace.leads as {id:number}[],workspaceRedis);
  if(request.method==='POST'){
   if(!request.headers.get('content-type')?.startsWith('application/json'))throw new CaseError('JSON required.',415);
   if(Number(request.headers.get('content-length'))>3_000_000)throw new CaseError('Choose a smaller scan.',413);
   const body=await request.json().catch(()=>null);
   return reply(await store.apply(body));
  }
  const q=new URL(request.url).searchParams;
  if(q.has('file')){
   const original=await store.file(q.get('matter')||'',q.get('file')||'');
   return new Response(new Uint8Array(original.content),{headers:{...headers,'Content-Type':original.type,'Content-Disposition':'attachment','Content-Security-Policy':"sandbox; default-src 'none'"}});
  }
  return reply(store.read());
 }catch(e){
  if(e instanceof CaseError)return reply({error:e.message},e.status);
  return reply({error:'Case storage could not be confirmed. Refresh before retrying.'},503);
 }
}
export const GET=handle;
export const POST=handle;
