import {auth} from '@clerk/nextjs/server';
import {createHash, randomBytes} from 'node:crypto';
import {insuranceBusinessEmail} from '../../../lib/clerk-access';
import {seal, unseal} from '../../../lib/connected/store';
import {workspaceRedis} from '../../../lib/workspace-redis';
import {campaignAccess} from '../../../lib/google-ads';
import {agency, agencyOwner, websitePhone} from '../../../lib/vyra-agency';
import {lineInfo} from '../../../lib/vyra-line';
import {approvalText, finishDate, issue, type CallPlan, type Receipt} from '../../../lib/inbound-ad';
import {callOperations, checkAccount, PlanError, validateGoogle, type Operations} from '../../../lib/google-call-campaign';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const respond = (value:object, status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
const error = (message:string, status=400)=>respond({error:message},status);
const held = 'A campaign submission already exists. Check Google Ads before starting another.';
const unknown = 'Submission status is uncertain. Check Google Ads by campaign name. Do not submit again.';
type Stored = {plan:CallPlan; session:string; consent:string; name:string; expires:number; ticket:string; operations:Operations; geo:string};
const keyFor = (id:string)=>'pacifica:vyra:call-pilot:{'+createHash('sha256').update(id).digest('hex')+'}';
const claim = "if redis.call('GET',KEYS[1])~=ARGV[1] or redis.call('EXISTS',KEYS[2])==1 then return 0 end redis.call('SET',KEYS[2],ARGV[2]) redis.call('DEL',KEYS[1]) return 1";
const update = "if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end redis.call('SET',KEYS[1],ARGV[2]) return 1";
const release = "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0";

export async function GET() {
  try {
    const owner = await agencyOwner();
    if (!owner) return error('Only the agency owner can check this pilot.',403);
    const key = keyFor(owner.workspace)+':receipt';
    const [phone, raw] = await Promise.all([websitePhone().catch(()=>null), workspaceRedis(['GET',key])]);
    const receipt = typeof raw==='string' ? unseal<Receipt>(raw,key) : undefined;
    const line = phone ? await lineInfo(owner.workspace,phone) : {route:'unknown'};
    return respond({...agency,phone:phone||'',line,receipt});
  } catch {return error('Call checks unavailable. Try again.',503);}
}

export async function POST(request:Request) {
  const origin = new URL(request.url).origin;
  if (request.headers.get('origin')!==origin || request.headers.get('content-type')?.split(';')[0]!=='application/json') return error('Use Vyra in Pacifica.',403);
  let attempted = false;
  try {
    const owner = await agencyOwner();
    if (!owner) return error('Agency owner access required.',403);
    const {sessionId} = await auth();
    if (!sessionId) return error('Sign in again.',403);
    const raw = await request.text();
    if (raw.length>4096) return error('Check your campaign fields.');
    const input = JSON.parse(raw);
    const prefix = keyFor(owner.workspace);
    const key = prefix+':review', receiptKey = prefix+':receipt';
    if (await workspaceRedis(['GET',receiptKey])!==null) return error(held,409);
    if (input?.action==='validate') {
      const plan:CallPlan = input.plan;
      const problem = issue(plan);
      if (problem) return error(problem);
      if (await websitePhone()!==plan.phone) return error('The website number changed or could not be checked. Refresh status and test again.',409);
      const access = await campaignAccess(owner, origin, insuranceBusinessEmail, plan.customer);
      if (!access) return error('Connect the business login with campaign review enabled. Confirm the customer number.',403);
      const geo = await checkAccount(access,plan);
      const ticket = randomBytes(24).toString('hex');
      const name = 'Vyra auto quotes '+plan.start+' '+ticket.slice(0,8);
      const operations = callOperations(plan,name,geo.resourceName);
      await validateGoogle(access,operations);
      const expires = Date.now()+600000;
      const stored:Stored = {plan,name,ticket,session:sessionId,expires,consent:access.consentId,geo:geo.resourceName,operations};
      if (await workspaceRedis(['SET',key,seal(stored,key),'EX',600])!=='OK') throw Error();
      return respond({name,ticket,expires,location:geo.canonicalName,plan});
    }
    if (input?.action!=='launch' || input.confirmPaidLaunch!==true || typeof input.ticket!=='string' || 'plan' in input)
      return error('Review and confirm the exact campaign first.');
    const previous = await workspaceRedis(['GET',key]);
    if (typeof previous!=='string') return error('Validate your draft again.',409);
    const saved = unseal<Stored>(previous,key);
    const {plan, name, operations} = saved;
    if (saved.ticket!==input.ticket || sessionId!==saved.session || saved.expires<=Date.now() ||
        issue(plan) || input.confirmation!==approvalText(plan) ||
        JSON.stringify(callOperations(plan,name,saved.geo))!==JSON.stringify(operations)) return error('Review changed or expired. Validate again.',409);
    if (await websitePhone()!==plan.phone) return error('The phone number could not be reconfirmed. Validate again.',409);
    const access = await campaignAccess(owner,origin,insuranceBusinessEmail,plan.customer);
    if (!access || saved.consent!==access.consentId) return error('Google access changed. Check the account again.',409);
    const geo = await checkAccount(access,plan);
    if (geo.resourceName!==saved.geo || saved.expires<=Date.now()) return error('Review expired or service area changed.',409);
    const pending:Receipt = {stage:'pending',name,ending:plan.customer.slice(-4),at:Date.now(),amount:plan.amount,start:plan.start,end:finishDate(plan.start)};
    const lock = seal(pending,receiptKey);
    // Consume the exact, single-use review and lock this first campaign before contacting Google.
    if (await workspaceRedis(['EVAL',claim,2,key,receiptKey,previous,lock])!==1) return error('Review replaced or already submitted. Check Google Ads.',409);
    attempted = true;
    const result = await access.post('mutate',{mutateOperations:operations,partialFailure:false,validateOnly:false});
    const body = await result.json();
    if (result.status===400 && body?.error?.status==='INVALID_ARGUMENT') {
      if (await workspaceRedis(['EVAL',release,1,receiptKey,lock])!==1) throw Error();
      return error('Google rejected the campaign. Check the fields and validate again.');
    }
    const items = body?.mutateOperationResponses;
    const resource = Array.isArray(items) ? items.find(r=>r?.campaignResult)?.campaignResult?.resourceName : '';
    const id = typeof resource==='string' ? resource.match(/^customers\/(\d+)\/campaigns\/(\d+)$/) : null;
    const accepted = result.ok && !body?.partialFailureError && !body?.error && id && id[1]===plan.customer && items.length===operations.length;
    const receipt:Receipt = accepted && id ? {...pending,stage:'submitted',id:id[2]} : {...pending,stage:'unknown'};
    if (await workspaceRedis(['EVAL',update,1,receiptKey,lock,seal(receipt,receiptKey)])!==1) throw Error();
    return respond({receipt},accepted ? 200 : 202);
  } catch(e) {
    if (attempted) return error(unknown,503);
    return error(e instanceof PlanError ? e.message : 'Could not complete the check. No launch was sent by this request.',503);
  }
}
