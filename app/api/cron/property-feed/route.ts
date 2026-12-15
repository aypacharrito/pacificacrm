import {timingSafeEqual} from 'node:crypto';
import {hourPT} from '../../../lib/property-desk';
import {propertyFeed} from '../../../lib/property-feed';
export const runtime='nodejs';
export async function GET(request:Request){
 const key=process.env.CRON_SECRET?.trim(),auth=Buffer.from(request.headers.get('authorization')||''),expected=Buffer.from('Bearer '+key);
 if(!key||auth.length!==expected.length||!timingSafeEqual(auth,expected))return Response.json({error:'Unauthorized.'},{status:401});
 if(hourPT()!==8)return Response.json({scheduled:false});
 const feed=await propertyFeed(process.env.PACIFICA_RENTCAST_WORKSPACE?.trim());
 return Response.json({at:feed.at,notices:feed.notices.length,listings:feed.listings,courtOk:feed.courtOk},{status:feed.courtOk||feed.listings==='ready'?200:503});
}
