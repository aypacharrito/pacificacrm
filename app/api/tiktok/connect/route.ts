import {instagramOwner as socialOwner} from '../../../lib/instagram-account';
import {disconnectTikTok,startTikTok} from '../../../lib/tiktok-account';
import {json} from '../../../lib/connected/http';

export const runtime='nodejs';
export const dynamic='force-dynamic';

export async function GET(request:Request){
  try{
    if(request.headers.get('sec-fetch-site')==='cross-site')return json({error:'Start sign-in inside Pacifica.'},403);
    const owner=await socialOwner();
    if(!owner)return json({error:'Sign in with full Pacifica access.'},403);
    const location=await startTikTok(owner,new URL(request.url).origin);
    return new Response(null,{status:302,headers:{location,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
  }catch{return json({error:'TikTok login needs HTTPS, app credentials and encrypted storage.'},503)}
}

export async function POST(request:Request){
  try{
    if(request.headers.get('origin')!==new URL(request.url).origin)return json({error:'Disconnect inside Pacifica.'},403);
    const owner=await socialOwner();
    if(!owner)return json({error:'Sign in with full Pacifica access.'},403);
    await disconnectTikTok(owner);
    return json({connected:false});
  }catch{return json({error:'Could not confirm disconnection. Try again.'},503)}
}
