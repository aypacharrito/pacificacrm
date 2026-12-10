import fs from 'node:fs';
import path from 'node:path';
import flows from './carrier-flows.json' with {type:'json'};

// Carrier flows (2026-12-10). Some carriers hand a quote across several websites: Farmers' agency dashboard opens
// Apex, and starting a quote in Apex opens Alta; Bristol West quotes in Alta too. A carrier tab used to stop at the
// first website that wasn't in carrier-portals.json. Now each carrier has a flow: its own websites (where a saved
// sign-in may be filled), the linked websites its quote moves through (carrier-flows.json, the workspace, and the
// ones the owner allowed from the tab), and the usual single sign-on providers. All of it is data, so a carrier that
// moves its quoting to a new website needs one press of "Allow for <carrier>", not a new Pacifica build.

const on = (host, domain) => host === domain || host.endsWith('.' + domain);

/** A domain Pacifica will accept in a flow: a real public host name, lower case, no scheme or path. */
export function cleanSite(value) {
  const site = String(value ?? '').trim().toLowerCase().replace(/^\*\./, '').slice(0, 120);
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(site) || /^[\d.]+$/.test(site) || /\.(?:local|localhost|internal|test|invalid)$/.test(site)) return '';
  return site;
}

/** The host of an https address with no sign-in details or port, or '' for anything else. */
export function httpsHost(value) {
  try {
    const url = new URL(String(value || ''));
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
    return cleanSite(url.hostname);
  } catch { return ''; }
}

// agents.example.com and login.example.com share example.com (same rule as carrier-tabs.mjs and app/lib/carrier-portals.ts).
export function siteOf(host) {
  const parts = String(host || '').toLowerCase().split('.');
  const keep = parts.length > 2 && parts.at(-2).length <= 3 && parts.at(-1).length === 2 ? 3 : 2;
  return parts.slice(-keep).join('.');
}

function cleanSites(list, max = 20) {
  const out = [];
  for (const item of Array.isArray(list) ? list.slice(0, max) : []) {
    if (!item || typeof item !== 'object') continue;
    const domains = (Array.isArray(item.domains) ? item.domains : [item.site]).map(cleanSite).filter(Boolean).slice(0, 8);
    if (!domains.length) continue;
    const hosts = (Array.isArray(item.hosts) ? item.hosts : []).map(h => String(h || '').toLowerCase().replace(/[^a-z0-9-]/g, '')).filter(Boolean).slice(0, 6);
    const name = String(item.name ?? '').replace(/[\p{Cc}\p{Cf}]+/gu, ' ').trim().slice(0, 40) || domains[0];
    out.push({name, domains, hosts});
  }
  return out;
}

/** The whole flow of one carrier: built-in definition + the workspace's extra sites + the sites allowed on this PC. */
export function carrierFlow(carrier, {learned = [], extra = [], definitions = flows} = {}) {
  const own = (carrier?.domains || []).map(cleanSite).filter(Boolean);
  const builtIn = cleanSites(definitions?.carriers?.[carrier?.id]?.sites);
  const sites = [...builtIn, ...cleanSites(carrier?.sites), ...cleanSites(extra), ...cleanSites(learned, 40)];
  const identity = (Array.isArray(definitions?.identity) ? definitions.identity : []).map(cleanSite).filter(Boolean);
  return {carrier:carrier?.id || '', name:carrier?.name || '', own, sites, identity};
}

/**
 * Where an address sits in a carrier's flow.
 *  own:      one of the carrier's own websites (saved sign-ins may be filled there)
 *  linked:   a website the carrier's quote moves through (Apex, Alta…)
 *  identity: a single sign-on page (Okta, Microsoft, Ping…)
 * name is what the tab shows ("Farmers · Alta").
 */
export function placeOf(flow, url) {
  const host = httpsHost(url);
  if (!host || !flow) return {allowed:false, kind:'', host, site:host ? siteOf(host) : '', name:''};
  const labels = host.split('.').slice(0, -2);
  let best = null, score = -1;
  for (const site of flow.sites) {
    const domain = site.domains.filter(d => on(host, d)).sort((a, b) => b.length - a.length)[0];
    if (!domain) continue;
    const named = site.hosts.length ? site.hosts.some(word => labels.some(label => label === word || label.startsWith(word + '-') || label.endsWith('-' + word) || label.startsWith(word))) : null;
    if (named === false) continue; // a site named by its host word ("alta") only matches hosts with that word
    const value = (named ? 1000 : 0) + domain.length;
    if (value > score) { best = site; score = value; }
  }
  const own = flow.own.some(d => on(host, d));
  if (own) return {allowed:true, kind:'own', host, site:siteOf(host), name:best?.name || ''};
  if (best) return {allowed:true, kind:'linked', host, site:siteOf(host), name:best.name};
  if (flow.identity.some(d => on(host, d))) return {allowed:true, kind:'identity', host, site:siteOf(host), name:'Sign-in'};
  return {allowed:false, kind:'', host, site:siteOf(host), name:''};
}

/** The sites the owner allowed from a carrier tab ("Allow for Farmers"). Host names only, so a plain file is fine. */
export function createFlowStore({file, max = 40}) {
  let data = null;
  function load() {
    if (data) return data;
    data = {carriers:{}};
    try {
      const value = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (value && typeof value.carriers === 'object') data = {carriers:value.carriers};
    } catch { /* first run */ }
    return data;
  }
  function write() {
    fs.mkdirSync(path.dirname(file), {recursive:true});
    fs.writeFileSync(file + '.tmp', JSON.stringify(data), {mode:0o600});
    fs.renameSync(file + '.tmp', file);
  }
  const listFor = carrier => Array.isArray(load().carriers[carrier]) ? load().carriers[carrier] : [];
  return {
    list:carrier => listFor(carrier).map(item => ({name:item.name, domains:[item.site]})),
    sites:carrier => listFor(carrier).map(item => item.site),
    allow(carrier, site, name = '') {
      const clean = cleanSite(site);
      if (!clean || !/^[a-z0-9-]{1,60}$/.test(String(carrier))) throw Error('That website can’t be added.');
      const list = listFor(carrier).filter(item => item.site !== clean);
      list.push({site:clean, name:String(name || clean).slice(0, 40), at:new Date().toISOString()});
      data.carriers[carrier] = list.slice(-max);
      write();
    },
    remove(carrier, site) {
      data = load();
      data.carriers[carrier] = listFor(carrier).filter(item => item.site !== cleanSite(site));
      write();
    },
  };
}

/** A friendly name for a website nobody named yet: "apex.example.com" → "Apex". */
export function guessName(host) {
  const first = String(host || '').split('.').find(label => !/^(?:www\d?|login|auth|sso|secure|portal|agents?|app|my)$/.test(label)) || host;
  return first ? first.charAt(0).toUpperCase() + first.slice(1, 30) : '';
}
