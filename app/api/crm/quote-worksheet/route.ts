import {getPacificaAccess} from '../../../lib/clerk-access';
import {accountAllows} from '../../../lib/account-access-policy';
import {readStoredWorkspace,updateStoredWorkspace} from '../../../lib/workspace-storage';
import {isWorksheetId,saveWorksheet,worksheetFields,worksheetSummary,WorksheetError} from '../../../lib/auto-worksheet';

export const runtime='nodejs';
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'private, no-store'}});
async function workspace(method:string){
  const access=await getPacificaAccess();
  if(!access.allowed||!accountAllows(access,'/api/crm/quote-worksheet',method))throw new WorksheetError('Sign in to a full Pacifica workspace to use Quoter.',403);
  return access.userId;
}
function failure(error:unknown){
  return error instanceof WorksheetError?json({error:error.message},error.status):json({error:'The quote service is unavailable. Your edits are still on this screen.'},503);
}
export async function GET(request:Request){
  try{
    const params=new URL(request.url).searchParams,id=params.get('id');
    const current=await readStoredWorkspace(await workspace('GET'));
    const rows=(current?.autoWorksheets||[]).filter(row=>Boolean(row.fields.life)===(params.get('line')==='life'));
    if(id===null)return json({rows:rows.map(worksheetSummary)});
    const row=rows.find(entry=>entry.id===id);
    return row?json(row):json({error:'This quote draft is unavailable.'},404);
  }catch(error){return failure(error);}
}
export async function PUT(request:Request){
  try{
    const owner=await workspace('PUT');
    const origin=request.headers.get('origin');
    if(origin&&origin!==new URL(request.url).origin)return json({error:'Invalid origin.'},403);
    if(Number(request.headers.get('content-length')||0)>12000)return json({error:'Quote details are too long.'},413);
    const text=await request.text();
    if(text.length>12000)return json({error:'Quote details are too long.'},413);
    let body;
    try{body=JSON.parse(text);}catch{return json({error:'Invalid quote details.'},400);}
    if(!isWorksheetId(body?.id)||!Number.isSafeInteger(body.revision)||body.revision<0)return json({error:'Invalid quote draft.'},400);
    const {id,revision}=body;
    const fields=worksheetFields(body.fields);
    const now=new Date().toISOString();
    const current=await updateStoredWorkspace(owner,draft=>{
      if(fields.contactId!==null&&!draft.leads.some(raw=>{const l=raw as {id?:number;deletedAt?:string};return l.id===fields.contactId&&!l.deletedAt;}))throw new WorksheetError('The selected contact is unavailable. Open a new draft or select a current contact.',409);
      const existing=draft.autoWorksheets||[];
      const rows=saveWorksheet(existing,id,revision,fields,now);
      return rows===existing?draft:{...draft,autoWorksheets:rows};
    },{create:true});
    return json(current.autoWorksheets!.find(row=>row.id===id));
  }catch(error){return failure(error);}
}
