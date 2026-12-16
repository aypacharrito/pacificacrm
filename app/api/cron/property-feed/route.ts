import {timingSafeEqual} from 'node:crypto';
import {acceptDigest} from '../../../lib/bedrock-homes';
import {hourPT} from '../../../lib/property-desk';
import {propertyFeed} from '../../../lib/property-feed';
export const runtime='nodejs';
// Separate signed submission for public notice summaries only. No workspace access.
export async function POST(request:Request){
 const signature=request.headers.get('x-pacifica-signature');
 if(!signature)return Response.json({ok:false},{status:401});
 const size=Number(request.headers.get('content-length'));
 if(!size||size>12000||!request.body)return Response.json({ok:false},{status:413});
 const reader=request.body.getReader();
 let body='';
 const decoder=new TextDecoder();
 for(;;){
  const {value,done}=await reader.read();
  if(done)break;
  body+=decoder.decode(value,{stream:true});
  if(body.length>12000){await reader.cancel();return Response.json({ok:false},{status:413})}
 }
 const ok=await acceptDigest(body+decoder.decode(),signature);
 return Response.json({ok},{status:ok?200:403});
}
export async function GET(request:Request){
 const key=process.env.CRON_SECRET?.trim(),auth=Buffer.from(request.headers.get('authorization')||''),expected=Buffer.from('Bearer '+key);
 if(!key||auth.length!==expected.length||!timingSafeEqual(auth,expected))return Response.json({error:'Unauthorized.'},{status:401});
 if(hourPT()!==8)return Response.json({scheduled:false});
 const feed=await propertyFeed(process.env.PACIFICA_RENTCAST_WORKSPACE?.trim());
 return Response.json({at:feed.at,notices:feed.notices.length,listings:feed.listings,courtOk:feed.courtOk},{status:feed.courtOk||feed.listings==='ready'?200:503});
}
