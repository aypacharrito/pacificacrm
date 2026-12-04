import {getPacificaAccess} from '../../../lib/clerk-access';
import {updateStoredWorkspace,workspaceRedis,workspaceRedisConfig} from '../../../lib/workspace-storage';
import {appendClientDocument,cleanDocumentName,type ClientDocument} from '../../../lib/client-documents';
export const runtime='nodejs';
const MAX_BYTES=4_000_000;
async function access(request:Request){
 const result=await getPacificaAccess();if(!result.allowed||!result.userId)return null;
 const origin=request.headers.get('origin');if(origin&&origin!==new URL(request.url).origin)return null;
 return result;
}
/** Saves an owner-approved PDF to a client's profile. The file stays private to this workspace. */
export async function POST(request:Request){
 const workspace=await access(request);if(!workspace)return Response.json({error:'Sign in required.'},{status:403});
 if(!workspaceRedisConfig().url)return Response.json({error:'Client document storage is not configured on this server.'},{status:503});
 const raw=await request.text();if(raw.length>MAX_BYTES*1.4+4000)return Response.json({error:'Keep documents under 4 MB.'},{status:413});
 let body:{leadId?:unknown;name?:unknown;base64?:unknown;carrier?:unknown;kind?:unknown};try{body=JSON.parse(raw)}catch{return Response.json({error:'Send the document as JSON.'},{status:400})}
 const leadId=Number(body.leadId);if(!Number.isSafeInteger(leadId))return Response.json({error:'Choose the client first.'},{status:400});
 const bytes=Buffer.from(String(body.base64||''),'base64');
 if(!bytes.length||bytes.length>MAX_BYTES||bytes.subarray(0,5).toString('latin1')!=='%PDF-')return Response.json({error:'Only PDF documents under 4 MB can be saved.'},{status:400});
 const id=crypto.randomUUID().replaceAll('-','');
 const document:ClientDocument={id,name:cleanDocumentName(String(body.name||'Document.pdf')),type:'application/pdf',size:bytes.length,createdAt:new Date().toISOString(),source:'doxa',carrier:String(body.carrier||'').slice(0,60),kind:String(body.kind||'').slice(0,40),url:`/api/crm/documents?id=${id}`};
 let found=false;
 await workspaceRedis(['SET',`pacifica:client-document:v1:${workspace.userId}:${id}`,JSON.stringify({leadId,name:document.name,type:document.type,base64:bytes.toString('base64')})]);
 try{
  await updateStoredWorkspace(workspace.userId,current=>({...current,leads:current.leads.map(item=>{const lead=item as Record<string,unknown>;if(Number(lead.id)!==leadId||lead.deletedAt)return item;found=true;return {...lead,documents:appendClientDocument(lead.documents,document)}})}));
 }catch(error){await workspaceRedis(['DEL',`pacifica:client-document:v1:${workspace.userId}:${id}`]);throw error}
 if(!found){await workspaceRedis(['DEL',`pacifica:client-document:v1:${workspace.userId}:${id}`]);return Response.json({error:'That client was not found.'},{status:404})}
 return Response.json({ok:true,document},{headers:{'Cache-Control':'no-store'}});
}
export async function GET(request:Request){
 const workspace=await access(request);if(!workspace)return new Response('Not found',{status:404});
 const id=new URL(request.url).searchParams.get('id')||'';if(!/^[a-f0-9]{32}$/.test(id)||!workspaceRedisConfig().url)return new Response('Not found',{status:404});
 const raw=await workspaceRedis(['GET',`pacifica:client-document:v1:${workspace.userId}:${id}`]);if(typeof raw!=='string')return new Response('Not found',{status:404});
 const item=JSON.parse(raw) as {name:string;base64:string};
 return new Response(new Uint8Array(Buffer.from(item.base64,'base64')),{headers:{'Content-Type':'application/pdf','Content-Disposition':`inline; filename="${cleanDocumentName(item.name).replace(/"/g,'')}"`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});
}
