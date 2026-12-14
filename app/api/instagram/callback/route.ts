import {instagramOwner,finishInstagram} from '../../../lib/instagram-account';

export const runtime='nodejs';
export const dynamic='force-dynamic';

export async function GET(request:Request){
  let outcome='failed';
  try{
    const owner=await instagramOwner();
    if(owner)outcome=await finishInstagram(owner,new URL(request.url));
  }catch{
    // Never include provider errors, authorization codes, request URLs or tokens.
  }
  return new Response(null,{status:303,headers:{
    location:'/dashboard?instagram='+outcome,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'
  }});
}
