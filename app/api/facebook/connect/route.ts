import {instagramOwner as socialOwner} from '../../../lib/instagram-account';
import {startFacebook,facebookStatus,forgetFacebook} from '../../../lib/facebook-account';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer'};
async function handle(request:Request){
 try{
  const url=new URL(request.url),starting=url.searchParams.has('authorize');
  if((starting&&request.headers.get('sec-fetch-site')!=='same-origin')||
     (request.method==='POST'&&request.headers.get('origin')!==url.origin))return new Response(null,{status:403,headers});
  const owner=await socialOwner();
  if(!owner)return new Response(null,{status:403,headers});
  if(request.method==='POST'){
   await forgetFacebook(owner);
   return Response.json({authorized:false},{headers});
  }
  if(starting)return new Response(null,{status:302,headers:{...headers,location:await startFacebook(owner,url.origin)}});
  return Response.json(await facebookStatus(owner,url.origin),{headers});
 }catch{return new Response(null,{status:503,headers})}
}
export const GET=handle,POST=handle;
