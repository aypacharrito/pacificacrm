import {auth} from '@clerk/nextjs/server';
import {createHash, randomBytes} from 'node:crypto';
import {authorizationUrl, completeOAuth, freshCredentials, newFlow, oauthOrigin, providerFetch, type Flow} from './connected/oauth';
import {isConnectedConfigured, sameOwner, seal, unseal} from './connected/store';
import {ConnectedError, type Credentials, type Owner} from './connected/types';
import {instagramOwner as socialOwner} from './instagram-account';
import {workspaceRedis} from './workspace-redis';

const scope = 'https://www.googleapis.com/auth/adwords';
const endpoint = 'https://googleads.googleapis.com/v25/customers:listAccessibleCustomers';
const keyFor = (o: Owner) => 'pacifica:google-ads:v1:{' + createHash('sha256').update(JSON.stringify([o.workspace, o.member])).digest('hex') + '}';
type Pending = {flow: Flow; email: string; state: string; campaigns?: boolean};
type Access = {credentials: Credentials; email: string; consentId?: string};
const ready = (origin: string) => isConnectedConfigured() && origin === oauthOrigin('google');
const replace = "if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end redis.call('SET',KEYS[1],ARGV[2]) return 1";

export async function startGoogleAds(owner: Owner, origin: string, email: string, campaigns = false) {
  const {sessionId} = await auth();
  if (!sessionId || !ready(origin) || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw Error();
  const key = keyFor(owner) + ':pending';
  const flow = newFlow({owner, session: sessionId, provider: 'google', services: {mail: false, mailWrite: false, calendar: false}});
  const state = 'ads.' + randomBytes(32).toString('base64url');
  const url = new URL(authorizationUrl(flow, state, email));
  url.searchParams.set('scope', 'openid email ' + scope);
  if (await workspaceRedis(['SET', key, seal({flow, email: email.toLowerCase(), state, campaigns}, key), 'EX', 600]) !== 'OK') throw Error();
  return url.href;
}

export const adsReturn = (result: string) => new Response(null, {status: 303, headers: {
  Location: '/dashboard?googleAds=' + result, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
}});

export async function googleAdsCallback(url: URL) {
  try {
    const state = url.searchParams.get('state');
    if (!ready(url.origin) || !state || !/^ads\.[\w-]{43}$/.test(state)) return adsReturn('failed');
    const owner = await socialOwner();
    const {sessionId} = await auth();
    if (!owner || !sessionId) return adsReturn('failed');
    const key = keyFor(owner), pending = key + ':pending';
    const raw = await workspaceRedis(['GET', pending]);
    if (typeof raw !== 'string') return adsReturn('failed');
    const saved = unseal<Pending>(raw, pending);
    const {flow, email} = saved;
    if (saved.state !== state || flow.provider !== 'google' || flow.after <= Date.now() ||
        flow.session !== sessionId || !sameOwner(owner, flow.owner)) return adsReturn('failed');
    // One exchange per attempt. A disconnect or another sign-in invalidates the exchange, even in flight.
    const claim = randomBytes(24).toString('hex');
    const take = "if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end redis.call('SET',KEYS[1],ARGV[2],'EX',120) return 1";
    if (await workspaceRedis(['EVAL', take, 1, pending, raw, claim]) !== 1) return adsReturn('failed');
    const code = url.searchParams.get('code');
    if (!code || code.length > 5000 || url.searchParams.has('error')) return adsReturn('declined');
    const {identity, credentials} = await completeOAuth(flow, code);
    if (identity.email.toLowerCase() !== email) return adsReturn('wrong-account');
    if (!credentials.scopes.includes(scope)) return adsReturn('declined');
    const save = "if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end redis.call('SET',KEYS[2],ARGV[2]) redis.call('DEL',KEYS[1]) return 1";
    const value = seal({email, credentials, ...(saved.campaigns ? {consentId: randomBytes(24).toString('hex')} : {})}, key);
    if (await workspaceRedis(['EVAL', save, 2, pending, key, claim, value]) !== 1) return adsReturn('failed');
    return adsReturn('authorized');
  } catch { return adsReturn('failed'); }
}

export async function forgetGoogleAds(owner: Owner) {
  const key = keyFor(owner);
  if (typeof await workspaceRedis(['DEL', key, key + ':pending']) !== 'number') throw Error();
}

export async function googleAdsStatus(owner: Owner, origin: string) {
  if (!ready(origin)) return {ready: false};
  const key = keyFor(owner);
  const raw = await workspaceRedis(['GET', key]);
  if (raw === null) return {ready: true, saved: false};
  if (typeof raw !== 'string') throw Error();
  const saved = unseal<Access>(raw, key);
  const base = {ready: true, saved: true, email: saved.email, ...(saved.consentId ? {campaigns: true} : {})};
  try {
    const credentials = await freshCredentials({provider: 'google', credentials: saved.credentials});
    if (!credentials.access || !credentials.scopes.includes(scope)) return {...base, issue: 'reconnect'};
    let current = raw;
    if (saved.credentials !== credentials) {
      current = seal({...saved, credentials}, key);
      if (await workspaceRedis(['EVAL', replace, 1, key, raw, current]) !== 1) return {ready: true, issue: 'unavailable'};
    }
    // Account discovery stays read-only, even for campaign-enabled grants.
    const response = await providerFetch(endpoint, {headers: {Authorization: 'Bearer ' + credentials.access}});
    if (await workspaceRedis(['GET', key]) !== current) return {ready: true, issue: 'unavailable'};
    if (response.status === 401) return {...base, issue: 'reconnect'};
    if (response.status === 403) {
      const detail = await response.text();
      return {...base, issue: detail.includes('CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION') ? 'test-only' :
        detail.includes('SERVICE_DISABLED') ? 'disabled' : 'permission'};
    }
    if (!response.ok) return {...base, issue: 'unavailable'};
    const body = await response.json();
    if (!body || typeof body !== 'object' || Array.isArray(body) || body.error) throw Error();
    const list = Object.keys(body).length === 0 ? [] : body.resourceNames;
    if (!Array.isArray(list) || !list.every(name => typeof name === 'string' && /^customers\/\d{10}$/.test(name))) throw Error();
    return {...base, endings: list.map(name => name.slice(-4))};
  } catch (e) {
    return {...base, issue: e instanceof ConnectedError && e.status === 401 ? 'reconnect' : 'unavailable'};
  }
}

// Existing list-only grants have no consentId and cannot be upgraded silently.
export async function campaignAccess(owner: Owner, origin: string, email: string, customer: string) {
  if (!ready(origin) || owner.workspace !== owner.member || !/^\d{10}$/.test(customer)) return null;
  const key = keyFor(owner);
  const raw = await workspaceRedis(['GET', key]);
  if (typeof raw !== 'string') return null;
  const access = unseal<Access>(raw, key);
  if (!access.consentId || access.email !== email) return null;
  const credentials = await freshCredentials({provider: 'google', credentials: access.credentials});
  if (!credentials.access || !credentials.scopes.includes(scope)) return null;
  let current = raw;
  if (credentials !== access.credentials) {
    current = seal({...access, credentials}, key);
    if (await workspaceRedis(['EVAL', replace, 1, key, raw, current]) !== 1) return null;
  }
  const headers = {Authorization: 'Bearer ' + credentials.access, 'Content-Type': 'application/json'};
  const response = await providerFetch(endpoint, {headers});
  if (!response.ok) return null;
  const list = (await response.json()).resourceNames;
  if (!Array.isArray(list) || !list.includes('customers/' + customer)) return null;
  return {
    consentId: access.consentId,
    async post(action: 'search' | 'mutate', body: object) {
      if (await workspaceRedis(['GET', key]) !== current) throw Error();
      return providerFetch('https://googleads.googleapis.com/v25/customers/' + customer + '/googleAds:' + action,
        {method: 'POST', headers, body: JSON.stringify(body)});
    },
  };
}
