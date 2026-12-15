import {isPacificaPlatformOwnerApi} from '../../../lib/clerk-access';
import {getPlatformFeatures,savePlatformFeatures} from '../../../lib/platform-feature-store';
import {onByDefaultKeys,platformFeatureKeys} from '../../../lib/platform-features';
export const runtime='nodejs';
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(){if(!await isPacificaPlatformOwnerApi())return json({error:'Platform-owner access required.'},403);return json({features:await getPlatformFeatures()})}
export async function POST(request:Request){
 if(!await isPacificaPlatformOwnerApi())return json({error:'Platform-owner access required.'},403);
 if(request.headers.get('origin')&&request.headers.get('origin')!==new URL(request.url).origin)return json({error:'Invalid origin.'},403);
 try{const body=await request.json(),features=body?.features;
  // Miner and Industry Tools are always sent; the switches that start on may be left out by an older app, which keeps their saved value.
  if(!features||typeof features!=='object'||typeof features.miner!=='boolean'||typeof features.industryTools!=='boolean'||Object.keys(features).some(key=>!(platformFeatureKeys as readonly string[]).includes(key))||onByDefaultKeys.some(key=>key in features&&typeof features[key]!=='boolean'))return json({error:'Choose the optional-tool settings.'},400);
  return json({features:await savePlatformFeatures({...await getPlatformFeatures(),...features})});
 }catch{return json({error:'Optional tools could not be saved. Try again.'},503)}
}
