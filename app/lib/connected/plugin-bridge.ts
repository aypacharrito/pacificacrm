import {createHash} from 'node:crypto';
import {ConnectedError, type Owner} from './types';

type Bridge = {project: string; environment: string; client: string; secret: string; origin: string};
export type PluginApp = {slug: string; name: string; category: string};
export type PluginAccount = PluginApp & {id: string; label: string; state: 'connected' | 'reconnect' | 'unknown'};
const slugPattern = /^[a-zA-Z0-9_-]{1,110}$/;
const accountPattern = /^apn_[a-zA-Z0-9_-]{1,120}$/;
const api = 'https://api.pipedream.com/v1/';
const failure = () => new ConnectedError(502, 'The app directory could not verify this request. Try again or check the connection settings.');

export function pluginConfig(origin: string): Bridge | null {
  const project = process.env.PACIFICA_PIPEDREAM_PROJECT_ID?.trim();
  const client = process.env.PACIFICA_PIPEDREAM_CLIENT_ID?.trim();
  const secret = process.env.PACIFICA_PIPEDREAM_CLIENT_SECRET?.trim();
  const environment = process.env.PACIFICA_PIPEDREAM_ENVIRONMENT;
  if (!project || !/^proj_[\w-]+$/.test(project) || !client || !secret ||
      (environment !== 'production' && environment !== 'development') ||
      !origin.startsWith('https://') || origin !== process.env.PACIFICA_CONNECTED_ORIGIN?.trim()) return null;
  return {project, client, secret, environment, origin};
}

// Only this opaque identifier leaves Pacifica. It never comes from a browser parameter.
export const externalMember = ({workspace, member}: Owner) =>
  'pacifica_' + createHash('sha256').update(JSON.stringify([workspace, member])).digest('hex');

function appInfo(value: Record<string, unknown>): PluginApp {
  const {name_slug: slug, name, categories} = value;
  if (typeof slug !== 'string' || !slugPattern.test(slug) || typeof name !== 'string' || !name.trim()) throw failure();
  return {slug, name: name.slice(0, 100), category: Array.isArray(categories) && typeof categories[0] === 'string'
    ? categories[0].slice(0, 60) : 'More apps'};
}

type Bearer = {key: string; value: string; until: number};
let cached: Bearer | undefined;
async function access(config: Bridge) {
  const key = createHash('sha256').update(JSON.stringify(config)).digest('hex');
  if (cached?.key === key && cached.until > Date.now()) return cached.value;
  const res = await fetch(api + 'oauth/token', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({client_id: config.client, client_secret: config.secret, grant_type: 'client_credentials',
      scope: 'connect:tokens:create connect:accounts:read connect:accounts:write connect:apps:*'}),
  });
  if (!res.ok) throw failure();
  const result = await res.json();
  if (!result.access_token || typeof result.access_token !== 'string') throw failure();
  cached = {key, value: result.access_token, until: Date.now() + Math.min(3000, Number(result.expires_in) - 60) * 1000};
  return cached.value;
}

export function pluginBridge(config: Bridge, owner: Owner) {
  const project = config.project + '/';
  const member = externalMember(owner);
  async function call(path: string, method = 'GET', body?: object) {
    const res = await fetch(api + 'connect/' + path, {
      method, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10000),
      headers: {Authorization: 'Bearer ' + await access(config), 'x-pd-environment': config.environment,
        ...(body ? {'Content-Type': 'application/json'} : {})},
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 404 && path === project + 'users/' + member + '/accounts') return [];
    if (res.status === 401) cached = undefined;
    if (!res.ok) throw failure();
    return method === 'DELETE' ? null : res.json();
  }
  async function accounts(): Promise<PluginAccount[]> {
    const result = await call(project + 'users/' + member + '/accounts');
    const rows = Array.isArray(result) ? result : result.data;
    if (!Array.isArray(rows)) throw failure();
    return rows.map(row => {
      if (!row?.app || typeof row.id !== 'string' || !accountPattern.test(row.id) ||
          (row.external_id && row.external_id !== member)) throw failure();
      const app = appInfo(row.app);
      return {...app, id: row.id, label: typeof row.name === 'string' && row.name ? row.name.slice(0, 140) : app.name,
        state: row.dead || row.healthy === false ? 'reconnect' : row.healthy === true ? 'connected' : 'unknown'};
    });
  }
  return {
    accounts,
    async browse(query: string, page: number) {
      if (query.length > 90 || !Number.isSafeInteger(page) || page < 1 || page > 1000)
        throw new ConnectedError(400, 'Choose a valid app search.');
      const params = new URLSearchParams({limit: '30', page: String(page), sort_key: 'featured_weight', sort_direction: 'desc'});
      if (query) params.set('q', query);
      const result = await call('apps?' + params);
      if (!Array.isArray(result.data)) throw failure();
      // A listing alone does not guarantee a working sign-in. This project
      // uses the provider's default client for OAuth, or key-based auth.
      const apps = result.data.filter((app: {auth_type?: string; oauth_app_id?: string; name?: string}) =>
        !/chatgpt/i.test(app?.name ?? '') && (app?.auth_type === 'keys' ||
          (app?.auth_type === 'oauth' && Boolean(app.oauth_app_id)))).map(appInfo);
      return {apps, more: page * 30 < result.page_info?.total_count};
    },
    async connect(slug: string) {
      if (!slugPattern.test(slug)) throw new ConnectedError(400, 'Choose an app from the directory.');
      const result = await call(project + 'tokens', 'POST', {
        external_user_id: member, app_id: slug, expires_in: 600, scope: 'connect:accounts:write',
        allowed_origins: [config.origin], success_redirect_uri: config.origin + '/dashboard?plugins=return',
        error_redirect_uri: config.origin + '/dashboard?plugins=cancelled',
      });
      const url = new URL(result.connect_link_url);
      if (url.protocol !== 'https:' || url.username || url.password || url.port ||
          !(url.hostname === 'pipedream.com' || url.hostname.endsWith('.pipedream.com'))) throw failure();
      url.searchParams.set('app', slug);
      return {url: url.href};
    },
    async disconnect(id: string) {
      // The vendor DELETE endpoint is project-wide. Recheck membership on every removal.
      if (!accountPattern.test(id) || !(await accounts()).some(row => row.id === id))
        throw new ConnectedError(404, 'This account is no longer in your workspace.');
      await call(project + 'accounts/' + id, 'DELETE');
      return {ok: true};
    },
  };
}
