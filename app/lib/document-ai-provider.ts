import OpenAI from "openai";
/** Reads server-only production settings; no credentials or document content reach logs. */
export function documentAiConnection(){
 const apiKey=process.env.OPENAI_API_KEY?.trim();
 if(!apiKey)throw Error("AI document scanning is not connected. Set OPENAI_API_KEY in Cloudflare and redeploy.");
 const model=(process.env.OPENAI_VISION_MODEL?.trim()||process.env.OPENAI_MODEL?.trim()||"gpt-5.4").replace(/^openai\//,"");
 return {model,client:new OpenAI({apiKey,timeout:24_000,maxRetries:0})};
}
