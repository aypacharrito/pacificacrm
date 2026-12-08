import {aiClient,aiConfigured,aiModel,aiProviderIssue,aiReasoning} from "../../../lib/ai-provider";
import {getPacificaAccess} from "../../../lib/clerk-access";
import {BEDROCK_INSTRUCTIONS,MAX_TOOL_ROUNDS,cleanLoopItems,cleanToolDefs,modelTools} from "../../../lib/bedrock-tools";

export const runtime="nodejs";
export const maxDuration=60;

/* One step of Cove's Bedrock tool loop. Stateless: the page sends the request, the tool list from Bedrock on the PC,
 * and the calls and results so far; this asks the model for the next calls or the final answer. Tools themselves run
 * on David's PC through the Windows app, so file bytes never pass through here. */
export async function POST(request:Request){
  const access=await getPacificaAccess();
  if(!access.allowed)return Response.json({error:"An active Pacifica subscription is required."},{status:403});
  const origin=request.headers.get("origin");
  if(origin&&origin!==new URL(request.url).origin)return Response.json({error:"Invalid request origin."},{status:403});
  if(!aiConfigured())return Response.json({error:"AI is not configured yet."},{status:503});
  let body:{prompt?:unknown;tools?:unknown;items?:unknown;attachments?:unknown;history?:unknown};
  try{const raw=await request.text();if(raw.length>1_200_000)return Response.json({error:"That request is too large."},{status:413});body=JSON.parse(raw)}
  catch{return Response.json({error:"Invalid request."},{status:400})}
  const prompt=typeof body.prompt==="string"?body.prompt.trim().slice(0,1600):"";
  const tools=cleanToolDefs(body.tools);const items=cleanLoopItems(body.items??[]);
  const attachments=(Array.isArray(body.attachments)?body.attachments:[]).slice(0,4).flatMap(item=>{
    const row=item as {id?:unknown;name?:unknown};
    return typeof row?.id==="string"&&/^a[1-4]$/.test(row.id)&&typeof row.name==="string"?[{id:row.id,name:row.name.slice(0,200)}]:[];
  });
  const history=(Array.isArray(body.history)?body.history:[]).slice(-6).flatMap(item=>{
    const row=item as {role?:unknown;content?:unknown};
    return (row?.role==="user"||row?.role==="assistant")&&typeof row.content==="string"?[{role:row.role,content:row.content.slice(0,2000)}]:[];
  });
  if(!prompt||!tools||!items)return Response.json({error:"Send a request and Bedrock's tool list."},{status:400});
  const rounds=items.filter(item=>item.type==="function_call_output").length;
  const lastRound=rounds>=MAX_TOOL_ROUNDS*2;
  try{
    const response=await aiClient().responses.create({
      model:aiModel(),store:false,parallel_tool_calls:true,...aiReasoning(aiModel()),
      tool_choice:lastRound?"none":"auto",
      tools:modelTools(tools,attachments),
      input:[
        {role:"system",content:BEDROCK_INSTRUCTIONS+` Today is ${new Date().toISOString().slice(0,10)}.`},
        ...history,
        {role:"user",content:prompt+(attachments.length?`\n\nAttached: ${attachments.map(item=>`${item.id} = ${item.name}`).join(", ")}`:"")},
        ...items.map(item=>item.type==="message"?{role:"assistant" as const,content:item.content}:item),
      ] as never,
    });
    const calls=(response.output||[]).flatMap(item=>item.type==="function_call"?[{callId:item.call_id,name:item.name,arguments:item.arguments}]:[]);
    if(calls.length&&!lastRound)return Response.json({done:false,calls},{headers:{"Cache-Control":"no-store"}});
    return Response.json({done:true,text:(response.output_text||"").trim()||"I couldn't finish that with Bedrock's tools."},{headers:{"Cache-Control":"no-store"}});
  }catch(error){
    return Response.json({error:aiProviderIssue(error).notice},{status:502});
  }
}
