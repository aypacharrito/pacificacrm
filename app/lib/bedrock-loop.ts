import {MAX_TOOL_ROUNDS,bedrockArguments,describeChange,isChange,modelResult,producedFiles,
  type Attachment,type BedrockToolDef,type LoopItem,type ToolCall} from "./bedrock-tools";

export type BedrockBridge={tools:()=>Promise<BedrockToolDef[]>;call:(name:string,args:Record<string,unknown>)=>Promise<{isError?:boolean;structuredContent?:unknown;content?:Array<{type:string;text?:string}>}>};
export type StepReply={done:true;text:string}|{done:false;calls:ToolCall[]}|{error:string};
export type LoopOutcome={text:string;files:Array<{name:string;dataUrl:string}>;ran:string[];declined:string[];failed:string[]};

/** Cove's tool loop on the page: ask the server what to call, run it on the PC through Bedrock, repeat. Changes wait
 *  for David's approval; a declined change is reported to the model as not done. */
export async function runBedrockLoop({prompt,attachments,history=[],bridge,step,approve,onStatus=()=>{}}:{
  prompt:string;attachments:Attachment[];history?:Array<{role:"user"|"assistant";content:string}>;bridge:BedrockBridge;
  step:(payload:Record<string,unknown>)=>Promise<StepReply>;approve:(description:string)=>Promise<boolean>;onStatus?:(text:string)=>void;
}):Promise<LoopOutcome>{
  const tools=await bridge.tools();
  const items:LoopItem[]=[];const outcome:LoopOutcome={text:"",files:[],ran:[],declined:[],failed:[]};
  const meta=attachments.map(({id,name})=>({id,name}));
  for(let round=0;round<=MAX_TOOL_ROUNDS;round++){
    onStatus(round?"Thinking about what Bedrock found…":"Asking Bedrock…");
    const reply=await step({prompt,tools,items,attachments:meta,history});
    if("error" in reply)throw new Error(reply.error);
    if(reply.done){outcome.text=reply.text;return outcome}
    for(const call of reply.calls.slice(0,8)){
      items.push({type:"function_call",call_id:call.callId,name:call.name,arguments:call.arguments});
      const prepared=bedrockArguments(call,tools,attachments);
      let output:string;
      if(prepared.error||!prepared.tool||!prepared.args)output=JSON.stringify({ok:false,error:prepared.error});
      else{
        const label=describeChange(prepared.tool,prepared.args);
        if(isChange(prepared.tool)&&!(await approve(label))){
          outcome.declined.push(label);
          output=JSON.stringify({ok:false,error:"David declined this change. Nothing was changed."});
        }else{
          onStatus(`Running ${prepared.tool.title||prepared.tool.name}…`);
          try{
            const result=await bridge.call(prepared.tool.name,prepared.args);
            (result.isError?outcome.failed:outcome.ran).push(label);
            outcome.files.push(...producedFiles(result));
            output=modelResult(result);
          }catch(error){
            outcome.failed.push(label);
            output=JSON.stringify({ok:false,error:error instanceof Error?error.message:"Bedrock did not answer."});
          }
        }
      }
      items.push({type:"function_call_output",call_id:call.callId,output});
    }
  }
  outcome.text="I stopped after several steps with Bedrock. Here's what ran: "+(outcome.ran.join("; ")||"nothing");
  return outcome;
}
