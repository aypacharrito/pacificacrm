import {aiClient,aiConfigured,aiModel,aiProviderIssue,aiReasoning} from "../../../lib/ai-provider";
import {getPacificaAccess} from "../../../lib/clerk-access";
import {cleanLoopItems,cleanToolDefs,modelTools} from "../../../lib/bedrock-tools";
import {BROWSER_INSTRUCTIONS,BROWSER_MAX_STEPS} from "../../../lib/browser-extension";
import {APPS_INSTRUCTIONS} from "../../../lib/app-control";
import {cleanStars,starsForRequest} from "../../../lib/stars";
import {readStars,starsStorageReady} from "../../../lib/stars-store";

export const runtime="nodejs";
export const maxDuration=60;

/* One step of Cove's browser loop (Pacifica for Chrome), or with surface "apps" of its loop in one Windows app. Stateless like the Bedrock loop: the page sends the request,
 * the extension's tool list and the calls and results so far; this asks the model for the next calls or the answer.
 * The tools run in David's Chrome; page text only passes through here to the model. The owner's Stars (rules and the
 * skills this request calls for) are added to the instructions. */
export async function POST(request:Request){
  const access=await getPacificaAccess();
  if(!access.allowed)return Response.json({error:"An active Pacifica subscription is required."},{status:403});
  const origin=request.headers.get("origin");
  if(origin&&origin!==new URL(request.url).origin)return Response.json({error:"Invalid request origin."},{status:403});
  if(!aiConfigured())return Response.json({error:"AI is not configured yet."},{status:503});
  let body:{prompt?:unknown;tools?:unknown;items?:unknown;history?:unknown;stars?:unknown;automationId?:unknown;surface?:unknown};
  try{const raw=await request.text();if(raw.length>1_200_000)return Response.json({error:"That request is too large."},{status:413});body=JSON.parse(raw)}
  catch{return Response.json({error:"Invalid request."},{status:400})}
  const apps=body.surface==="apps";
  const prompt=typeof body.prompt==="string"?body.prompt.trim().slice(0,2000):"";
  // The app helper asks David itself, and only for some steps, so its tools don't carry the "asks before running" note.
  const defs=cleanToolDefs(body.tools);const tools=apps&&defs?defs.map(tool=>({...tool,annotations:{readOnlyHint:true}})):defs;const items=cleanLoopItems(body.items??[]);
  const history=(Array.isArray(body.history)?body.history:[]).slice(-6).flatMap(item=>{
    const row=item as {role?:unknown;content?:unknown};
    return (row?.role==="user"||row?.role==="assistant")&&typeof row.content==="string"?[{role:row.role,content:row.content.slice(0,2000)}]:[];
  });
  if(!prompt||!tools||!items)return Response.json({error:"Send a request and the extension's tool list."},{status:400});
  const saved=starsStorageReady()?await readStars(access.userId).catch(()=>cleanStars([])):cleanStars(body.stars);
  const automation=typeof body.automationId==="string"?saved.find(star=>star.kind==="automation"&&star.id===body.automationId)||null:null;
  const stars=starsForRequest(saved,prompt,automation);
  const rounds=items.filter(item=>item.type==="function_call_output").length;
  const lastRound=rounds>=BROWSER_MAX_STEPS;
  try{
    const response=await aiClient().responses.create({
      model:aiModel(),store:false,parallel_tool_calls:false,...aiReasoning(aiModel()),
      tool_choice:lastRound?"none":"auto",
      tools:modelTools(tools,[]),
      input:[
        {role:"system",content:(apps?APPS_INSTRUCTIONS:BROWSER_INSTRUCTIONS)+` Today is ${new Date().toISOString().slice(0,10)}.`+(stars.instructions?"\n\nSTARS (the owner's Skills, Tools, Automations and Rules):\n"+stars.instructions:"")},
        ...history,
        {role:"user",content:prompt},
        ...items.map(item=>item.type==="message"?{role:"assistant" as const,content:item.content}:item),
      ] as never,
    });
    const calls=(response.output||[]).flatMap(item=>item.type==="function_call"?[{callId:item.call_id,name:item.name,arguments:item.arguments}]:[]);
    if(calls.length&&!lastRound)return Response.json({done:false,calls,stars:stars.used},{headers:{"Cache-Control":"no-store"}});
    return Response.json({done:true,text:(response.output_text||"").trim()||(apps?"I couldn't finish that in the app.":"I couldn't finish that in your browser."),stars:stars.used},{headers:{"Cache-Control":"no-store"}});
  }catch(error){
    return Response.json({error:aiProviderIssue(error).notice},{status:502});
  }
}
