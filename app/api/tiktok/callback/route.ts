import {instagramOwner as socialOwner} from '../../../lib/instagram-account';
import {finishTikTok} from '../../../lib/tiktok-account';

export const runtime='nodejs';
export const dynamic='force-dynamic';

export async function GET(request:Request){
  let outcome='failed';
  try{
    const owner=await socialOwner();
    if(owner)outcome=await finishTikTok(owner,new URL(request.url));
  }catch{
    // Never include provider errors, authorization codes, request URLs or tokens.
  }
  return new Response(null,{status:303,headers:{
    location:'/dashboard?tiktok='+outcome,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'
  }});
}
