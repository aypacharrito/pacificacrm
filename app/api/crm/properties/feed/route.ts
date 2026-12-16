import {connectedOwner,fail,json} from '../../../../lib/connected/http';
import {bedrockHomes} from '../../../../lib/bedrock-homes';
import {pdfRoot} from '../../../../lib/property-desk';
import {propertyFeed,readPublic,validFile} from '../../../../lib/property-feed';
export const runtime='nodejs';
export async function GET(request:Request){
 try{
  const owner=await connectedOwner(request);
  const file=new URL(request.url).searchParams.get('file');
  const feed=await propertyFeed(file?undefined:owner.workspace);
  if(file===null)return json({...feed,backup:await bedrockHomes().catch(()=>[])});
  if(!validFile(file)||!feed.notices.some(n=>n.file===file))return json({error:'Notice no longer current.'},404);
  const data=await readPublic(pdfRoot+file,5000000);
  if(!data.subarray(0,5).equals(Buffer.from('%PDF-')))return json({error:'Notice unavailable.'},502);
  return new Response(new Uint8Array(data),{headers:{'Content-Type':'application/pdf','X-Content-Type-Options':'nosniff','Cache-Control':'private, max-age=1800','Content-Disposition':'attachment','Content-Security-Policy':"sandbox; default-src 'none'"}});
 }catch(error){return fail(error)}
}
