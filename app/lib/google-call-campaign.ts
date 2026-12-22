import {agency} from './vyra-agency';
import {cents, descriptions, exclude, finishDate, headlines, terms, type CallPlan} from './inbound-ad';
import type {campaignAccess} from './google-ads';

type Access = NonNullable<Awaited<ReturnType<typeof campaignAccess>>>;
export class PlanError extends Error {}
const fail = (s:string):never=>{throw new PlanError(s);};
type Result = {customer?:{id:string; manager?:boolean; testAccount?:boolean; currencyCode:string; timeZone:string; status:string};
  geoTargetConstant?:{resourceName:string; canonicalName:string; name:string; countryCode:string; targetType:string; status:string}};

async function query(access: Access, query: string):Promise<Result[]> {
  const response = await access.post('search',{query});
  if (!response.ok) fail('Google could not check the Ads account. Check account permission and production API access.');
  const data = await response.json();
  if (data.error || data.nextPageToken || !Array.isArray(data.results)) return [];
  return data.results;
}

export async function checkAccount(access: Access, plan: CallPlan) {
  const [row] = await query(access,'SELECT customer.id, customer.status, customer.manager, customer.test_account, customer.currency_code, customer.time_zone FROM customer LIMIT 1');
  const account = row?.customer;
  if (!account || String(account.id)!==plan.customer || account.manager || account.testAccount || account.status!=='ENABLED' ||
      account.currencyCode!=='USD' || account.timeZone!=='America/Los_Angeles')
    fail('Select a directly accessible, enabled US dollar advertiser account using Pacific time.');
  const state = plan.market==='California';
  const name = state ? 'California' : 'Los Angeles';
  const kind = state ? 'State' : 'City';
  const rows = await query(access,"SELECT geo_target_constant.resource_name, geo_target_constant.canonical_name, geo_target_constant.country_code, geo_target_constant.name, geo_target_constant.target_type, geo_target_constant.status FROM geo_target_constant WHERE geo_target_constant.country_code = 'US' AND geo_target_constant.name = '"+name+"' AND geo_target_constant.target_type = '"+kind+"' AND geo_target_constant.status = 'ENABLED'");
  const canonical = state ? 'California,United States' : 'Los Angeles,California,United States';
  const matches = rows.flatMap(({geoTargetConstant:g})=>g && g.name===name && g.targetType===kind && g.countryCode==='US' &&
    g.status==='ENABLED' && /^geoTargetConstants\/\d+$/.test(g.resourceName) && g.canonicalName.replace(/,\s*/g,',')===canonical ? [g] : []);
  if (matches.length!==1) fail('Google could not confirm that exact service area.');
  return matches[0];
}

const minutes:Record<string,string> = {'00':'ZERO','15':'FIFTEEN','30':'THIRTY','45':'FORTY_FIVE'};
const micros = (value:string)=>String(cents(value)*10000);
export function callOperations(p:CallPlan, name:string, geo:string) {
  const root='customers/'+p.customer;
  const budget=root+'/campaignBudgets/-1',campaign=root+'/campaigns/-2',adGroup=root+'/adGroups/-3',asset=root+'/assets/-4';
  const schedules=p.days.map(day=>({
    dayOfWeek:day.toUpperCase(),startHour:Number(p.from.slice(0,2)),startMinute:minutes[p.from.slice(-2)],
    endHour:Number(p.until.slice(0,2)),endMinute:minutes[p.until.slice(-2)],
  }));
  const enabled='ENABLED';
  return [
    {campaignBudgetOperation:{create:{name,resourceName:budget,period:'CUSTOM_PERIOD',totalAmountMicros:micros(p.amount),explicitlyShared:false}}},
    {campaignOperation:{create:{
      resourceName:campaign,name,status:enabled,campaignBudget:budget,advertisingChannelType:'SEARCH',
      startDateTime:p.start+' 00:00:00',endDateTime:finishDate(p.start)+' 23:59:59',
      containsEuPoliticalAdvertising:'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING',
      manualCpc:{},geoTargetTypeSetting:{positiveGeoTargetType:'PRESENCE'},
      networkSettings:{targetGoogleSearch:true,targetSearchNetwork:false,targetContentNetwork:false,targetPartnerSearchNetwork:false},
    }}},
    {campaignCriterionOperation:{create:{campaign,location:{geoTargetConstant:geo}}}},
    ...schedules.map(adSchedule=>({campaignCriterionOperation:{create:{campaign,adSchedule}}})),
    ...exclude.map(text=>({campaignCriterionOperation:{create:{campaign,negative:true,keyword:{text,matchType:'PHRASE'}}}})),
    {adGroupOperation:{create:{resourceName:adGroup,campaign,name:'Auto quote comparison',status:enabled,type:'SEARCH_STANDARD',cpcBidMicros:micros(p.bid)}}},
    ...terms.map(text=>({adGroupCriterionOperation:{create:{adGroup,status:enabled,keyword:{text,matchType:'EXACT'}}}})),
    {adGroupAdOperation:{create:{adGroup,status:enabled,ad:{finalUrls:[agency.url],responsiveSearchAd:{
      headlines:headlines.map(text=>({text})),descriptions:descriptions(p).map((text,i)=>i?{text}:{text,pinnedField:'DESCRIPTION_1'}),
    }}}}},
    {assetOperation:{create:{resourceName:asset,callAsset:{countryCode:'US',phoneNumber:p.phone.slice(2),
      callConversionReportingState:'USE_ACCOUNT_LEVEL_CALL_CONVERSION_ACTION',adScheduleTargets:schedules}}}},
    {campaignAssetOperation:{create:{campaign,asset,fieldType:'CALL'}}},
  ];
}
export type Operations = ReturnType<typeof callOperations>;
export async function validateGoogle(access:Access,mutateOperations:Operations) {
  const response = await access.post('mutate',{mutateOperations,partialFailure:false,validateOnly:true});
  const body = await response.json();
  if (!response.ok || body?.error || body?.partialFailureError || !body || typeof body!=='object' || Array.isArray(body)) {
    const code = body?.error?.details?.[0]?.errors?.[0]?.errorCode;
    const reason = code && typeof code==='object' ? Object.values(code)[0] : null;
    fail('Google declined validation. No campaign was submitted.' +
      (typeof reason==='string' && /^[A-Z_]{3,90}$/.test(reason) ? ' Google reported '+reason+'.' : ' Check the account, payment setup and advertising policies.'));
  }
}
