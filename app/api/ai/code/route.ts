import {aiClient,aiConfigured,aiModel,aiProviderIssue,aiReasoning} from "../../../lib/ai-provider";
import {getPacificaAccess} from "../../../lib/clerk-access";

export const runtime="nodejs";
export async function POST(request:Request){
  if(!(await getPacificaAccess()).allowed) return Response.json({error:"An active Pacifica subscription is required."},{status:403});
  if(request.headers.get("origin")!==new URL(request.url).origin) return Response.json({error:"Open Cove inside Pacifica."},{status:403});
  let prompt:string, previous:string;
  try{
    const raw=await request.text();
    if(raw.length>50000)return Response.json({error:"Please shorten the code request."},{status:413});
    const body=JSON.parse(raw);
    prompt=typeof body?.prompt==="string"?body.prompt.trim():"";
    previous=typeof body?.previous==="string"?body.previous:"";
    if(!prompt||prompt.length>12000||previous.length>30000) throw Error();
  }catch{return Response.json({error:"Send a code request of up to 12,000 characters."},{status:400})}
  if(!aiConfigured())return Response.json({error:"Configure Pacifica’s AI provider to write code."},{status:503});
  try{
    const model=aiModel();
    const result=await aiClient().responses.create({model,store:false,...aiReasoning(model),max_output_tokens:4500,
      instructions:"Write or revise source code for the user's request. Return only the complete code as plain text, preserving indentation, without Markdown fences. Never claim to run code or edit a file. Use placeholders for credentials. For a request you cannot fulfill, return an explanatory code comment.",
      input:[...(previous?[{role:"assistant" as const,content:previous}]:[]),{role:"user" as const,content:prompt}]});
    if(result.status==="incomplete"||!result.output_text?.trim()||result.output_text.length>30000)throw {code:"incomplete_response"};
    return Response.json({code:result.output_text},{headers:{"Cache-Control":"no-store"}});
  }catch(error){return Response.json({error:aiProviderIssue(error).notice},{status:502})}
}
