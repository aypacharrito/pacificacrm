import {getPacificaAccess} from "../../../lib/clerk-access";
import {accountAllows} from "../../../lib/account-access-policy";
import {aiClient,aiConfigured,aiModel,aiProviderIssue,aiReasoning} from "../../../lib/ai-provider";
import {cleanQuoteFieldAnswers,cleanQuoteFieldRequest,QUOTE_FIELD_INSTRUCTIONS,QUOTE_FIELD_SCHEMA} from "../../../lib/quote-field-map";

export const runtime="nodejs";
export const maxDuration=30;
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{"Cache-Control":"private, no-store"}});

/** Cove: which worksheet field does each new portal box want? Labels only, no client data. */
export async function POST(request:Request){
  const access=await getPacificaAccess();
  if(!access.allowed||!accountAllows(access,"/api/ai/quote-fields","POST"))return json({error:"Workspace access required"},403);
  const origin=request.headers.get("origin");
  if(origin&&origin!==new URL(request.url).origin)return json({error:"Invalid origin."},403);
  if(!aiConfigured())return json({answers:[],code:"key_required",notice:"Add OPENAI_API_KEY so Cove can work out new boxes on its own."});
  const text=await request.text();
  if(text.length>40000)return json({error:"Too many boxes."},413);
  let body:unknown;try{body=JSON.parse(text)}catch{return json({error:"Invalid request."},400)}
  const clean=cleanQuoteFieldRequest(body);
  if(!clean)return json({answers:[]});
  try{
    const model=aiModel();
    const response=await aiClient().responses.create({model,store:false,...aiReasoning(model),max_output_tokens:4000,
      input:[{role:"system",content:QUOTE_FIELD_INSTRUCTIONS},{role:"user",content:JSON.stringify(clean)}],
      text:{format:{type:"json_schema",name:"pacifica_quote_fields",strict:true,schema:QUOTE_FIELD_SCHEMA as unknown as Record<string,unknown>}}},{signal:request.signal});
    if(response.status!=="completed")throw {code:"incomplete_response"};
    return json({answers:cleanQuoteFieldAnswers(JSON.parse(response.output_text),clean.boxes)});
  }catch(error){return json({answers:[],...aiProviderIssue(error)},503)}
}
