import directory from '../../desktop/carrier-portals.json';

// Owners can keep an explicitly configured producer portal without adding it to every office.
export const carrierPortals = directory.filter(item=>!item.optional);
export const isObsoleteNatGen = (id:string,url:string) =>
  id==='national-general' && onDomains(['firstconnectinsurance.com'],url);
type BuiltInPortal = (typeof carrierPortals)[number];
export type CarrierPortal = {id:string; name:string; service:string; url:string; domains:string[]; aliases:string[];
  /** Added by the owner (not one of Pacifica's built-in carriers). */ custom?:boolean;
  manualOpen?:boolean;
  /** The owner changed this carrier's website address. */ changed?:boolean};

/** Which side of the top switch a built-in carrier belongs to. Carriers the owner adds show on both. */
const lifeCarriers = new Set(['ethos']);
export type QuoteLine = 'life' | 'home-auto';
export function carrierLine(carrier:Pick<CarrierPortal,'id'|'custom'>):QuoteLine|'both' {
  if (carrier.custom) return 'both';
  return lifeCarriers.has(carrier.id) ? 'life' : 'home-auto';
}
/** The carrier portals shown for the line picked in the top switch (Life or Home & Auto). */
export function carriersForLine<T extends Pick<CarrierPortal,'id'|'custom'>>(carriers:T[], line?:QuoteLine):T[] {
  if (!line) return carriers;
  return carriers.filter(carrier => { const own = carrierLine(carrier); return own === 'both' || own === line; });
}

/** What a workspace saves about its carriers: a new address for a built-in one, or a carrier the owner added. */
export type CarrierOverride = {id:string; name:string; url:string; custom:boolean};

const MAX_CUSTOM = 30;
const builtIn = (id:string):BuiltInPortal|undefined => directory.find(item => item.id === id);

/** A carrier website address Pacifica will open: https, a real host name, no sign-in details or port in it. */
export function cleanPortalUrl(value:unknown):string {
  const raw = String(value ?? '').trim().slice(0, 500);
  if (!raw) return '';
  let url:URL;
  try { url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : 'https://' + raw); } catch { return ''; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
  const host = url.hostname.toLowerCase();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) || /^[\d.]+$/.test(host) || host.endsWith('.local') || host.endsWith('.localhost') || host.endsWith('.internal')) return '';
  url.hash = '';
  return url.href;
}

/** The part of a host name a carrier's pages share: agents.example.com and login.example.com are both example.com. */
export function siteOf(host:string):string {
  const parts = host.toLowerCase().split('.');
  // co.uk-style endings keep three labels.
  const keep = parts.length > 2 && parts.at(-2)!.length <= 3 && parts.at(-1)!.length === 2 ? 3 : 2;
  return parts.slice(-keep).join('.');
}

export function onDomains(domains:string[], url:string):boolean {
  try { const host = new URL(url).hostname; return domains.some(domain => host === domain || host.endsWith('.' + domain)); } catch { return false; }
}

export function customCarrierId(name:string):string {
  const slug = name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  return slug ? 'custom-' + slug : '';
}

export function cleanCarrierOverrides(value:unknown):CarrierOverride[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>(), out:CarrierOverride[] = [];
  for (const raw of value.slice(0, 60)) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Partial<CarrierOverride>;
    const url = cleanPortalUrl(item.url);
    const name = String(item.name ?? '').replace(/[\p{Cc}\p{Cf}]+/gu, ' ').trim().slice(0, 60);
    const id = String(item.id ?? '');
    if (!url || seen.has(id)) continue;
    if (builtIn(id)) { out.push({id, name:builtIn(id)!.name, url, custom:false}); seen.add(id); continue; }
    if (!/^custom-[a-z0-9-]{1,40}$/.test(id) || !name || out.filter(x => x.custom).length >= MAX_CUSTOM) continue;
    out.push({id, name, url, custom:true}); seen.add(id);
  }
  return out;
}

/** The carriers this workspace sees in the Quoter: built-ins (with any new address) followed by the ones the owner added. */
export function workspaceCarriers(overrides:CarrierOverride[] = []):CarrierPortal[] {
  const saved = cleanCarrierOverrides(overrides);
  const list:CarrierPortal[] = directory.filter(c=>!c.optional || saved.some(item=>item.id===c.id)).map(carrier => {
    const change = saved.find(item => item.id === carrier.id);
    if (!change || change.url === carrier.url) return {...carrier, domains:[...carrier.domains], aliases:[...carrier.aliases]};
    const host = new URL(change.url).hostname;
    // A new address outside the carrier's usual websites is allowed too: that site is added to this carrier only.
    const domains = onDomains(carrier.domains, change.url) ? [...carrier.domains] : [...carrier.domains, siteOf(host)];
    return {...carrier, url:change.url, domains, aliases:[...carrier.aliases], changed:true};
  });
  for (const item of saved.filter(x => x.custom)) {
    const host = new URL(item.url).hostname;
    list.push({id:item.id, name:item.name, service:siteOf(host), url:item.url, domains:[siteOf(host)], aliases:[item.name.toLowerCase()], custom:true});
  }
  return list;
}

export function quoterIntent(request: string, carriers:CarrierPortal[] = carrierPortals): string | null {
  const text = request.toLowerCase().trim().replace(/[.!?]+$/, '').replace(/\s+/g, ' ');
  const match = /^(?:(?:please |por favor )?(?:open|launch|show|abre|abrir|muestra) (?:the |my |el |la )?)(.+)$/.exec(text);
  if (!match) return null;
  const target = match[1].replace(/ (?:in (?:a |an |the )?(?:pacifica )?tab|in pacifica)$/, '')
    .replace(/^(?:carrier portal for |portal de |agent portal for )/, '').replace(/(?:'s)? (?:agent |carrier )?(?:portal|website|site|tab)$/, '');
  if (['quoter', 'rater', 'rate test', 'rate books', 'carrier portals', 'carriers', 'cotizador'].includes(target)) return 'quoter';
  return carriers.find(carrier => carrier.aliases.includes(target))?.id ?? null;
}

/** Find the carrier a message names ("national general", "natgen", "my Progressive login"). */
export function carrierNamed(text:string, carriers:CarrierPortal[] = carrierPortals):CarrierPortal|null {
  const lower = ' ' + text.toLowerCase().replace(/[^a-z0-9]+/g, ' ') + ' ';
  let best:CarrierPortal|null = null, length = 0;
  for (const carrier of carriers) for (const alias of [...carrier.aliases, carrier.name.toLowerCase()]) {
    const words = alias.replace(/[^a-z0-9]+/g, ' ').trim();
    if (words && lower.includes(' ' + words + ' ') && words.length > length) { best = carrier; length = words.length; }
  }
  return best;
}

// Older Windows builds share a vault entry for NatGen and its former gateway. Use those
// builds' existing custom-site isolation until the native direct-login key is available.
export function nativeCarrierId(id:string,direct?:boolean) {
  return id==='national-general'&&!direct?'custom-pacifica-natgen-direct':id;
}
