import {workspaceRedis} from "./workspace-redis";
import {slugKey,statsField,statsKey,sumPageStats,validSlug,type InboundLanguage,type PageEvent,type PublicInboundPage} from "./inbound";

/* The public page record lives under its slug, so a visitor's page view reads one small key and never the workspace. */

function parsePage(raw:unknown):PublicInboundPage|null{
  if(typeof raw!=="string")return null;
  try{const page=JSON.parse(raw) as PublicInboundPage;return page&&typeof page.workspaceId==="string"&&typeof page.pageId==="string"&&validSlug(page.slug)?page:null}catch{return null}
}

export async function readPublicPage(slug:string){
  if(!validSlug(slug))return null;
  try{return parsePage(await workspaceRedis(["GET",slugKey(slug)]))}catch{return null}
}

/** Saves the public record. Fails when another workspace already uses the slug; frees the old slug after a rename. */
export async function savePublicPage(page:PublicInboundPage,previousSlug=""){
  const existing=parsePage(await workspaceRedis(["GET",slugKey(page.slug)]));
  if(existing&&existing.workspaceId!==page.workspaceId)throw Error("That web address is taken. Try another one.");
  const claimed=await workspaceRedis(["SET",slugKey(page.slug),JSON.stringify(page),...(existing?[]:["NX"])]);
  if(claimed===null&&!existing)throw Error("That web address is taken. Try another one.");
  if(previousSlug&&previousSlug!==page.slug){
    const old=parsePage(await workspaceRedis(["GET",slugKey(previousSlug)]));
    if(old?.workspaceId===page.workspaceId)await workspaceRedis(["DEL",slugKey(previousSlug)]);
  }
}

/** Counts one page event per day and language. Never throws: counting must not break the page. */
export async function countPageEvent(page:Pick<PublicInboundPage,"workspaceId"|"pageId">,event:PageEvent,language:InboundLanguage,now=new Date()){
  try{
    const key=statsKey(page.workspaceId,page.pageId);
    await workspaceRedis(["HINCRBY",key,statsField(now,event,language),1]);
    await workspaceRedis(["EXPIRE",key,400*86400]);
  }catch{/* counting is best effort */}
}

export async function readPageStats(workspaceId:string,pageId:string,now=Date.now(),days=30){
  try{return sumPageStats(await workspaceRedis(["HGETALL",statsKey(workspaceId,pageId)]),now,days)}catch{return sumPageStats(null)}
}
