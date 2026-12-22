export type TikTokDraft={id:string,account:string,name:string,size:number,created:number,sent:number,state:'uploading'|'processing'|'in your TikTok inbox'|'posted'|'failed'|'check TikTok',publish:string,reason?:string};
export type TikTokVideo={id:string,title:string,url:string,created:number,views:number|null,likes:number|null,comments:number|null,shares:number|null};
export const TIKTOK_MAX_BYTES=128*1024**2;
/** TikTok takes 5 to 64 MB pieces, in order; the last piece carries the remainder. Small files go in one piece. */
const PIECE=10*1024**2;
export function tiktokPieces(size:number){
  const chunk=Math.min(PIECE,size),count=Math.max(1,Math.floor(size/chunk));
  return {chunk,count,end:(from:number)=>Math.floor(from/chunk)>=count-1?size:from+chunk};
}
