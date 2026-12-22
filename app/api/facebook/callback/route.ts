import {instagramOwner as socialOwner} from '../../../lib/instagram-account';
import {finishFacebook} from '../../../lib/facebook-account';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request){
 let outcome='failed';
 try{
  const owner=await socialOwner();
  if(owner)outcome=await finishFacebook(owner,new URL(request.url));
 }catch{
  // Keep authorization codes and provider error details out of redirects.
 }
 return new Response(null,{status:303,headers:{location:'/dashboard?facebook='+outcome,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
}
