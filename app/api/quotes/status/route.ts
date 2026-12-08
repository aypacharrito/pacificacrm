import {hasPacificaWorkspaceApiAccess} from '../../../lib/clerk-access';
import {approvedRows,compareLifeRates} from '../../../lib/life-rates';
import {worksheetFields,WorksheetError} from '../../../lib/auto-worksheet';

export const runtime='nodejs';
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'private, no-store'}});
const forbidden=()=>json({error:'Sign in with an active Pacifica plan.'},403);
export async function GET(){
  if(!(await hasPacificaWorkspaceApiAccess()))return forbidden();
  try{
    const today=new Date().toISOString().slice(0,10);
    return json({life:approvedRows(process.env.PACIFICA_LIFE_RATES_JSON).some(r=>r.from<=today&&today<=r.through),
      propertyCasualty:Boolean(process.env.PERSONAL_LINES_RATER_API_KEY&&process.env.PERSONAL_LINES_RATER_API_URL)});
  }catch{return json({error:'The approved Life rate table needs review.'},503);}
}
export async function POST(request:Request){
  if(!(await hasPacificaWorkspaceApiAccess()))return forbidden();
  const origin=request.headers.get('origin');
  if(origin&&origin!==new URL(request.url).origin)return json({error:'Invalid origin.'},403);
  if(Number(request.headers.get('content-length')||0)>4096)return json({error:'Request too large.'},413);
  const raw=await request.text();
  if(raw.length>4096)return json({error:'Request too large.'},413);
  let body;
  try{body=JSON.parse(raw);}catch{return json({error:'Invalid Life quote request.'},400);}
  try{
    const life=worksheetFields({name:'Rate lookup',life:body?.life}).life;
    if(!life)return json({error:'Enter the Life coverage details.'},400);
    const date=new Date().toISOString().slice(0,10);
    return json({...compareLifeRates(life,approvedRows(process.env.PACIFICA_LIFE_RATES_JSON),date),date});
  }catch(error){
    if(error instanceof WorksheetError)return json({error:'Check the Life quote details.'},400);
    return json({error:'The approved Life rate table is unavailable.'},503);
  }
}
