/* The sidebar is the workspace's own: Cove can reorder, rename, hide and bring back Pacifica's tabs, and add any
 * website (Instagram, Facebook, a carrier's agent portal…) as a tab that opens inside Pacifica. People don't get
 * buttons for this; they ask Cove, and Cove's change is checked here and saved with the workspace. */

export const builtInTabs = [
  {id:'today', label:'Today', icon:'spark', aliases:['home', 'dashboard', 'hoy']},
  {id:'dialer', label:'Dialer', icon:'dial', aliases:['phone', 'calls', 'calling', 'keypad']},
  {id:'leads', label:'Contacts', icon:'users', aliases:['leads', 'contact list', 'people', 'contactos']},
  {id:'messages', label:'Messages', icon:'chat', aliases:['texts', 'sms', 'text messages', 'mensajes']},
  {id:'connected-mail', label:'Email', icon:'mail', aliases:['emails', 'mail', 'inbox', 'correo']},
  {id:'office', label:'Calendar', icon:'calendar', aliases:['schedule', 'appointments', 'agenda', 'calendario']},
  {id:'quoter', label:'Quoter', icon:'list', aliases:['quotes', 'quote', 'quoting', 'carriers', 'carrier tabs']},
  {id:'miner', label:'Miner', icon:'pickaxe', aliases:['lead miner', 'prospects']},
  {id:'clients', label:'Clients', icon:'shield', aliases:['policies', 'book of business', 'clientes']},
  {id:'activity', label:'Reports', icon:'chart', aliases:['report', 'call log', 'stats', 'reportes']},
  {id:'quotes', label:'Industry Tools', icon:'shield', aliases:['tools', 'industry tool']},
  {id:'finance', label:'Finance', icon:'money', aliases:['pacifica finance']},
  {id:'inventory', label:'Inventory', icon:'list', aliases:['vehicles']},
  {id:'deals', label:'Deals', icon:'exchange', aliases:['deal desk']},
  {id:'credit', label:'Credit', icon:'shield', aliases:['credit checks']},
  {id:'loans', label:'Loans', icon:'money', aliases:['auto loans']},
  {id:'finance-documents', label:'Documents', icon:'list', aliases:['finance documents']},
  {id:'funding', label:'Funding', icon:'chart', aliases:['funding status']},
  {id:'vyra', label:'Vyra', icon:'film', aliases:['vira','marketing studio','trial reels']},
  {id:'trading', label:'AI Trading', icon:'money', aliases:['trading','paper trading']},
  {id:'arbitrage', label:'AI Arbitrage', icon:'exchange', aliases:['arbitrage']},
  {id:'fathom', label:'Fathom', icon:'chart', aliases:['ableton','mixing','mastering','mix and master','mixer']},
] as const;
export type BuiltInTabId = (typeof builtInTabs)[number]['id'];
const builtInIds = new Set<string>(builtInTabs.map(tab => tab.id));
/** Places that aren't sidebar rows but Cove can still open. */
const otherPlaces = [{id:'settings', aliases:['settings', 'preferences', 'plugins', 'integrations', 'configuracion']}, {id:'cove', aliases:['cove', 'assistant', 'ai']}] as const;

export type SidebarApp = {id:string; name:string; url:string};
export type SidebarEntry = {id:string; label:string; hidden:boolean; visibility?:'show'|'hide'};
/** `switched`: the owner's tool switches this sidebar has already followed (see followSwitches). */
export type SidebarLayout = {items:SidebarEntry[]; apps:SidebarApp[]; switched?:string[]};
export const defaultSidebarLayout:SidebarLayout = {items:[], apps:[]};
export const SIDEBAR_APPS_MAX = 20;

/** Well-known sites Cove can add by name alone. Anything else needs the exact address from the user. */
export const knownApps:Array<{name:string; url:string; match:RegExp}> = [
  {name:'Instagram', url:'https://www.instagram.com/', match:/^(?:instagram|insta|ig)$/},
  {name:'Facebook', url:'https://www.facebook.com/', match:/^(?:facebook|fb)$/},
  {name:'Meta Business Suite', url:'https://business.facebook.com/', match:/^(?:meta business(?: suite)?|business suite|facebook business(?: suite)?)$/},
  {name:'TikTok', url:'https://www.tiktok.com/', match:/^tik ?tok$/},
  {name:'LinkedIn', url:'https://www.linkedin.com/', match:/^linked ?in$/},
  {name:'YouTube', url:'https://www.youtube.com/', match:/^you ?tube$/},
  {name:'X', url:'https://x.com/', match:/^(?:x|twitter)$/},
  {name:'WhatsApp', url:'https://web.whatsapp.com/', match:/^(?:whats ?app|whatsapp web)$/},
  {name:'Google Ads', url:'https://ads.google.com/', match:/^google ads$/},
  {name:'Google Business', url:'https://business.google.com/', match:/^google (?:business(?: profile)?|my business)$/},
  {name:'Yelp for Business', url:'https://biz.yelp.com/', match:/^yelp(?: for business| business)?$/},
  {name:'Gmail', url:'https://mail.google.com/', match:/^gmail$/},
  {name:'Google Drive', url:'https://drive.google.com/', match:/^(?:google )?drive$/},
  {name:'Canva', url:'https://www.canva.com/', match:/^canva$/},
  {name:'Pinterest', url:'https://www.pinterest.com/', match:/^pinterest$/},
  {name:'Nextdoor', url:'https://nextdoor.com/', match:/^next ?door$/},
];

const words = (value:unknown) => String(value ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const text = (value:unknown, max:number) => String(value ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);

/** https only, a real public host name, no sign-in details or port. Same rules as the desktop page panel. */
export function cleanAppUrl(value:unknown):string {
  try {
    let raw = String(value ?? '').trim().slice(0, 500);
    if (raw && !/^[a-z][a-z0-9+.-]*:/i.test(raw)) raw = 'https://' + raw;
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ||
      /^[\d.]+$/.test(host) || /\.(?:local|localhost|internal)$/.test(host)) return '';
    url.hash = '';
    return url.href;
  } catch { return ''; }
}
export function knownApp(name:unknown) { const key = words(name); return key ? knownApps.find(app => app.match.test(key)) ?? null : null; }
export function appId(name:string) { const slug = words(name).replace(/ /g, '-').slice(0, 40).replace(/-+$/, ''); return slug ? 'app-' + slug : ''; }
const hostOf = (url:string) => new URL(url).hostname.replace(/^www\./, '');

export function cleanSidebarLayout(raw:unknown):SidebarLayout {
  const value = raw && typeof raw === 'object' ? raw as Partial<SidebarLayout> : {};
  const apps:SidebarApp[] = [];
  for (const item of Array.isArray(value.apps) ? value.apps.slice(0, SIDEBAR_APPS_MAX * 2) : []) {
    if (!item || typeof item !== 'object') continue;
    const name = text(item.name, 40), url = cleanAppUrl(item.url), id = String(item.id || '');
    if (!name || !url || !/^app-[a-z0-9-]{1,40}$/.test(id) || apps.some(app => app.id === id)) continue;
    apps.push({id, name, url});
    if (apps.length >= SIDEBAR_APPS_MAX) break;
  }
  const appIds = new Set(apps.map(app => app.id));
  const items:SidebarEntry[] = [];
  for (const item of Array.isArray(value.items) ? value.items.slice(0, 80) : []) {
    if (!item || typeof item !== 'object') continue;
    const id = String(item.id || '');
    if ((!builtInIds.has(id) && !appIds.has(id)) || items.some(entry => entry.id === id)) continue;
    items.push({id, label:text(item.label, 40), hidden:item.hidden === true,...(item.visibility==="show"||item.visibility==="hide"?{visibility:item.visibility}:{})});
  }
  const switched = Array.isArray(value.switched) ? builtInTabs.map(tab => tab.id as string).filter(id => value.switched!.includes(id)) : [];
  return {items, apps, ...(switched.length ? {switched} : {})};
}

export type SidebarTab = {id:string; label:string; defaultLabel:string; icon:string; hidden:boolean; app:SidebarApp|null};

/** Every tab in sidebar order, hidden ones included. `available` limits built-in tabs (Miner, Industry Tools are
 *  plan features); tabs the layout doesn't mention keep their usual place at the end, so new Pacifica tabs show up. */
export const dealerTabs = ['inventory','deals','credit','loans','finance-documents','funding'];
export function sidebarTabs(rawLayout:unknown, available:(id:string)=>boolean = () => true, industry?:string, financeAdmin=false):SidebarTab[] {
  const layout = cleanSidebarLayout(rawLayout);
  const tab = (id:string, entry?:SidebarEntry):SidebarTab|null => {
    const base = builtInTabs.find(item => item.id === id);
    const dealer=industry==='automotive';
    if(id==='finance'&&!financeAdmin || dealerTabs.includes(id)&&(!dealer||financeAdmin))return null;
    const office=industry==='legal'||industry==='tax';
    const optional=industry&&industry!=='insurance'&&(id==='quoter'||id==='quotes')||(office||dealer)&&['miner','dialer'].includes(id)||dealer&&id==='clients';
    const hidden=entry?.visibility ? entry.visibility==='hide' : Boolean(optional)|| (entry?.hidden ?? ['vyra','trading','arbitrage','fathom'].includes(id));
    if (base) return available(id) ? {id, label:entry?.label || (dealer&&id==='leads'?'Customers':base.label), defaultLabel:dealer&&id==='leads'?'Customers':base.label, icon:base.icon, hidden, app:null} : null;
    const app = layout.apps.find(item => item.id === id);
    return app ? {id, label:entry?.label || app.name, defaultLabel:app.name, icon:'window', hidden:Boolean(entry?.hidden), app} : null;
  };
  const listed = layout.items.map(entry => tab(entry.id, entry));
  const rest = [...builtInTabs.map(item => item.id), ...layout.apps.map(app => app.id)].filter(id => !layout.items.some(entry => entry.id === id)).map(id => tab(id));
  const result=[...listed, ...rest].filter((item):item is SidebarTab => Boolean(item));
  if(!layout.items.length&&industry==='automotive'){
    const order=['leads',...dealerTabs,'finance','office','messages','connected-mail','today','activity'];
    const rank=(id:string)=>order.includes(id)?order.indexOf(id):order.length;
    result.sort((a,b)=>rank(a.id)-rank(b.id));
  }
  if(!listed.length&&(industry==='legal'||industry==='tax')){
    const order=['clients','office','messages','connected-mail','leads','today','activity'];
    const rank=(id:string)=>order.includes(id)?order.indexOf(id):order.length;
    result.sort((a,b)=>rank(a.id)-rank(b.id));
  }
  return result;
}

/** A tab, a place (Settings, Cove) or a sidebar website by its id, current name, usual name or a common word for it. */
export function findTab(target:unknown, tabs:SidebarTab[]):string|null {
  const raw = String(target ?? '').trim();
  if (!raw) return null;
  if (tabs.some(tab => tab.id === raw) || otherPlaces.some(place => place.id === raw)) return raw;
  const key = words(raw).replace(/^(?:my|the|mi|mis|el|la) /, '').replace(/ (?:tab|page|section|pestana|pagina)$/, '');
  if (!key) return null;
  const exact = tabs.find(tab => words(tab.label) === key || words(tab.defaultLabel) === key);
  if (exact) return exact.id;
  const alias = builtInTabs.find(item => (item.aliases as readonly string[]).includes(key) && tabs.some(tab => tab.id === item.id));
  if (alias) return alias.id;
  const place = otherPlaces.find(item => (item.aliases as readonly string[]).includes(key));
  if (place) return place.id;
  const known = knownApp(key);
  const app = known && tabs.find(tab => tab.app && hostOf(tab.app.url) === hostOf(known.url));
  return app ? app.id : null;
}

export function inboundAdIntent(request:string) {
  const normalized = words(request).replace(/^(?:hey |ok )?cove /, '');
  // This command opens a review screen only. Never dispatch to outbound calling.
  return /^(?:(?:please|can you|could you|let s|i want to|we need to) )*(?:open|start|launch|run|prepare|draft|create|set up|get|show)(?: (?:my|the|an|a|our))? (?:inbound (?:call )?(?:calls?|ads?|campaigns?|advertising)|(?:facebook |google |instagram )?call ads?)(?: (?:for|on|with|using|at|up|going|now|please|in|and|to|focus|make|build|set|target|from|show)\b.*)?$/.test(normalized);
}

/** “Make a video about renewals”: the subject for Vyra to work on, '' when none was given, null for anything else. */
export function videoRequest(request:string):string|null {
  const value = request.trim().replace(/\s+/g, ' ').replace(/[.!?\s]+$/, '');
  const match = /^(?:(?:hey|ok),? )?(?:cove[,!]? )?(?:(?:please|can you|could you|i want(?: you)? to|i need(?: you)? to|let[’']?s) )*(?:make|create|write|draft|generate|prepare|do|design)(?: me)?(?: (?:a|an|some|my|the|another|new|short|quick|few|three|3|trial|marketing|instagram|insta|ig|tik ?tok|facebook))* (?:videos?|reels?|trial batch(?:es)?|batch(?:es)? of (?:videos|reels|trials)|campaign briefs?)(?: (?:for|on|to) (?:my )?(?:instagram|insta|ig|tik ?tok|facebook))?(?:(?:,| -|:)? (?:about|on|for|that|where|saying|explaining|showing|with|to) (.+))?$/i.exec(value)
    || /^(?:cove,? )?(?:por favor )?(?:haz(?:me)?|crea(?:me)?) (?:un|unos|otro) (?:videos?|reels?)(?: (?:sobre|de|para) (.+))?$/i.exec(value);
  return match ? (match[1] || '').trim() : null;
}

/** Open a named tab directly, without asking the AI. */
export function openTabIntent(request:string, tabs:SidebarTab[]):string|null {
  if((inboundAdIntent(request)||videoRequest(request)!==null)&&tabs.some(tab=>tab.id==='vyra'))return 'vyra';
  const value = words(request).replace(/^(?:hey |ok )?cove /, '').replace(/ (?:please|for me|now|real quick)$/, '');
  if(/^(?:(?:please|can you|could you) )*(?:post|publish|prepare|create|make|edit|upload|send) (?:a |my |this )?(?:trial (?:reels?|rules?)|tik ?tok(?: (?:video|draft|clip))?|(?:video|clip) (?:to|on) (?:my )?tik ?tok)$/.test(value))return 'vyra';
  if(/^(?:please )?(?:open|connect|show|check) (?:my )?google ads(?: access)?$/.test(value)&&tabs.some(tab=>tab.id==='vyra'))return 'vyra';
  if(/^(?:please )?(?:open|draft|make|prepare|create) (?:a |my )?facebook (?:ad|ads|campaign)$/.test(value)&&tabs.some(tab=>tab.id==='vyra'))return 'vyra';
  const match = /^(?:please )?(?:open(?: up)?|go to|show(?: me)?|switch to|take me to|bring up|pull up|abre|ve a|muestrame)(?: up)? (.+)$/.exec(value);
  if (!match) return null;
  const tab = findTab(match[1], tabs);
  if (tab) return tab;
  const address = /\bhttps:\/\/\S+/i.exec(request)?.[0];
  if (address && match[1].replace(/ /g, '').length <= words(address).replace(/ /g, '').length + 4) return cleanAppUrl(address.replace(/[.,!?)]+$/, '')) || null;
  const site = knownApp(match[1].replace(/^(?:my|the) /, '').replace(/ (?:tab|page|account|app)$/, ''));
  return site ? site.name : null;
}

/** A website Cove may open as a tab: a known site by name, or an exact https address. */
export function openableSite(target:unknown):SidebarApp|null {
  const known = knownApp(target);
  if (known) return {id:appId(known.name), name:known.name, url:known.url};
  if (!/^https:\/\//i.test(String(target ?? '').trim())) return null;
  const url = cleanAppUrl(target);
  return url ? {id:appId(hostOf(url).split('.')[0] || 'site') || 'app-site', name:hostOf(url), url} : null;
}

export type LayoutAction = 'add-app'|'remove-app'|'rename'|'hide'|'show'|'move'|'reset';
export type LayoutChange = {layoutAction:LayoutAction|null; target:string|null; name:string|null; url:string|null; position:number|null};

type LayoutPlan = {layout:SidebarLayout; summary:string; warning:string};
/** Check one sidebar change and return the new layout and a plain-English line. Throws a message for the owner. */
export function planLayoutChange(rawLayout:unknown, change:LayoutChange,industry?:string):LayoutPlan {
  const plan = planChange(rawLayout, change, industry), {switched} = cleanSidebarLayout(rawLayout);
  return switched ? {...plan, layout:{...plan.layout, switched}} : plan;
}
function planChange(rawLayout:unknown, change:LayoutChange,industry?:string):LayoutPlan {
  const layout = cleanSidebarLayout(rawLayout);
  const all = sidebarTabs(layout,undefined,industry);
  const entries = ():SidebarEntry[] => [...all.map(tab => ({id:tab.id, label:tab.label === tab.defaultLabel ? '' : tab.label, hidden:tab.hidden, visibility:layout.items.find(item=>item.id===tab.id)?.visibility})),...layout.items.filter(entry=>!all.some(tab=>tab.id===entry.id))];
  const pick = () => {
    const id = findTab(change.target, all);
    const tab = id ? all.find(item => item.id === id) : null;
    if (!tab) throw Error(`There’s no “${text(change.target, 40) || 'that'}” tab in your sidebar.`);
    return tab;
  };
  if (change.layoutAction === 'add-app') {
    const known = knownApp(change.name) || knownApp(change.target);
    const url = cleanAppUrl(change.url) || known?.url || '';
    const name = text(change.name, 40) || known?.name || '';
    if (!url) throw Error(name ? `Give Cove the exact https:// address for ${name}.` : 'Give Cove the website’s exact https:// address.');
    const label = name || hostOf(url);
    if (layout.apps.length >= SIDEBAR_APPS_MAX) throw Error('Remove a website from the sidebar before adding another.');
    const same = layout.apps.find(app => hostOf(app.url) === hostOf(url) && new URL(app.url).pathname === new URL(url).pathname);
    if (same) throw Error(`${same.name} is already in your sidebar.`);
    let id = appId(label) || 'app-site';
    for (let n = 2; layout.apps.some(app => app.id === id); n++) id = (appId(label) || 'app-site').slice(0, 40) + '-' + n;
    const app = {id, name:label, url};
    const next = [...entries(), {id, label:'', hidden:false}];
    const at = change.position ? Math.max(1, Math.min(next.length, Math.round(change.position))) - 1 : next.length - 1;
    next.splice(at, 0, next.pop()!);
    return {layout:{items:next, apps:[...layout.apps, app]}, summary:`Add ${label} to the sidebar${change.position ? ` (position ${at + 1})` : ''} · ${hostOf(url)}`,
      warning:`${label} opens inside Pacifica in the desktop app; sign in there once and it stays signed in on this computer. In a web browser it opens in a new tab.`};
  }
  if (change.layoutAction === 'reset') {
    if (!layout.items.length && !layout.apps.length) throw Error('The sidebar already has Pacifica’s usual tabs.');
    return {layout:defaultSidebarLayout, summary:'Put the sidebar back to Pacifica’s usual tabs' + (layout.apps.length ? ` (removes ${layout.apps.map(app => app.name).join(', ')})` : ''), warning:''};
  }
  const tab = pick();
  if (change.layoutAction === 'remove-app' || change.layoutAction === 'hide') {
    if (tab.app && change.layoutAction === 'remove-app') {
      return {layout:{items:entries().filter(item => item.id !== tab.id), apps:layout.apps.filter(app => app.id !== tab.id)}, summary:`Remove ${tab.label} from the sidebar`,
        warning:'Its sign-in stays on this computer until you sign out of it.'};
    }
    if (tab.hidden) throw Error(`${tab.label} is already hidden.`);
    if (all.filter(item => !item.hidden && item.id !== tab.id).length < 1) throw Error('Keep at least one tab in the sidebar.');
    return {layout:{items:entries().map(item => item.id === tab.id ? {...item, hidden:true,visibility:'hide' as const} : item), apps:layout.apps},
      summary:`Hide ${tab.label} from the sidebar`, warning:tab.app ? '' : `Nothing is deleted. Ask Cove to “open ${tab.label}” or “show ${tab.label} again” any time.`};
  }
  if (change.layoutAction === 'show') {
    if (!tab.hidden) throw Error(`${tab.label} is already in the sidebar.`);
    return {layout:{items:entries().map(item => item.id === tab.id ? {...item, hidden:false,visibility:'show' as const} : item), apps:layout.apps}, summary:`Show ${tab.label} in the sidebar again`, warning:''};
  }
  if (change.layoutAction === 'rename') {
    const name = text(change.name, 40);
    if (!name) throw Error(`Say what to call ${tab.label}.`);
    if (name === tab.label) throw Error(`It’s already called ${name}.`);
    return {layout:{items:entries().map(item => item.id === tab.id ? {...item, label:name === tab.defaultLabel ? '' : name} : item), apps:layout.apps},
      summary:`Rename ${tab.label} to ${name}`, warning:''};
  }
  if (change.layoutAction === 'move') {
    const position = Math.round(Number(change.position));
    if (!Number.isFinite(position) || position < 1) throw Error(`Say where ${tab.label} should go (1 is the top).`);
    const next = entries();
    const from = next.findIndex(item => item.id === tab.id);
    const [moved] = next.splice(from, 1);
    if(moved.hidden){moved.hidden=false;moved.visibility='show'}
    // Positions count the tabs people see, so "3" means third in the visible sidebar.
    const visible = next.filter(item => !item.hidden);
    const before = visible[Math.min(position, visible.length + 1) - 1];
    const at = before ? next.indexOf(before) : next.length;
    next.splice(at, 0, moved);
    if (!tab.hidden && next.every((item, index) => item.id === entries()[index].id)) throw Error(`${tab.label} is already there.`);
    const place = next.filter(item => !item.hidden).findIndex(item => item.id === tab.id) + 1;
    return {layout:{items:next, apps:layout.apps}, summary:`Move ${tab.label} to ${place === 1 ? 'the top' : 'position ' + place} of the sidebar`, warning:''};
  }
  throw Error('Choose a sidebar change.');
}

/**
 * Keep the owner's sidebar in step with their tool switches. Switching a tool on shows its tab, even one that was
 * hidden earlier; hiding it through Cove afterwards sticks until the switch is turned on again. `switched` remembers
 * which switches the sidebar has already followed. Returns null when nothing changes.
 */
export function followSwitches(rawLayout:unknown, on:string[], industry?:string):SidebarLayout|null {
  const layout = cleanSidebarLayout(rawLayout);
  const entry = (id:string) => layout.items.find(item => item.id === id);
  const followed = layout.switched ?? [];
  const all = sidebarTabs(layout, undefined, industry, true);
  const show = new Set(all.filter(tab => tab.hidden && on.includes(tab.id) && (!followed.includes(tab.id) || entry(tab.id)?.visibility !== 'hide')).map(tab => tab.id));
  if (!show.size && on.length === followed.length && on.every(id => followed.includes(id))) return null;
  const next = {...layout, switched:[...on]};
  if (!show.size) return next;
  // List every tab, so the ones shown keep their usual place instead of jumping to the top.
  const items:SidebarEntry[] = all.map(tab => ({id:tab.id, label:tab.label === tab.defaultLabel ? '' : tab.label, hidden:tab.hidden && !show.has(tab.id),
    ...(show.has(tab.id) ? {visibility:'show' as const} : entry(tab.id)?.visibility ? {visibility:entry(tab.id)!.visibility} : {})}));
  return {...next, items:[...items, ...layout.items.filter(item => !all.some(tab => tab.id === item.id))]};
}

/** What Cove sees: the sidebar as it is, with ids. */
export function sidebarContext(rawLayout:unknown, available?:(id:string)=>boolean,industry?:string) {
  return sidebarTabs(rawLayout, available,industry).map((tab, index) => ({id:tab.id, name:tab.label, ...(tab.label !== tab.defaultLabel ? {usualName:tab.defaultLabel} : {}), position:index + 1,
    ...(tab.hidden ? {hidden:true} : {}), ...(tab.app ? {website:tab.app.url} : {})}));
}

export const openTabInstructions = 'Opening tabs (openTab): when the USER asks you to open, go to, show or switch to a Pacifica tab (one of the sidebar tabs listed with the settings, or "settings") or a website or app (Instagram, Facebook, a portal…), set openTab to that tab\'s id, a well-known site\'s name (for example "Instagram"), or the exact https address the user gave. Pacifica opens it right away inside Pacifica, where the user signs in on the site themselves; say it is open in one short line. Never invent addresses, and never ask for or repeat passwords. Otherwise openTab is null.';

/**
 * True when the owner typed this web address (its site name) in their own message. Cove reads emails, texts, notes and
 * web pages that strangers write; a planted "open https://…" there must never open a look-alike site inside Pacifica,
 * change a carrier portal (where saved passwords are filled) or add a sidebar site.
 */
export function addressFromUser(url:unknown, request:unknown):boolean {
  const clean = cleanAppUrl(url);
  if (!clean) return false;
  const host = new URL(clean).hostname.toLowerCase().replace(/^www\./, '');
  const said = String(request ?? '').toLowerCase();
  const at = said.indexOf(host);
  if (at < 0) return false;
  // The host must stand on its own: "evil-progressive.com" does not count as "progressive.com".
  const before = said[at - 1] ?? ' ', after = said.slice(at + host.length, at + host.length + 2);
  if (/[a-z0-9-]/.test(before) || /^[a-z0-9-]/.test(after)) return false;
  // "progressive.com.evil.io" is another site: a dot followed by more name is not the end of the host.
  return !/^\.[a-z0-9]/.test(after);
}

/** The model's openTab, kept only when Pacifica can open it (and, for a web address, when the owner typed it). */
export function cleanOpenTab(raw:unknown, request?:unknown):string|null {
  const value = String(raw ?? '').trim().slice(0, 500);
  if (!value) return null;
  if (/^https:\/\//i.test(value)) return request === undefined || addressFromUser(value, request) ? cleanAppUrl(value) || null : null;
  return /^[\p{L}\p{N} &.'_-]{1,60}$/u.test(value) ? value : null;
}

const SIDEBAR_WORD = '(?:side ?bar|side menu|menu|nav(?:igation)?(?: bar)?|tabs?(?: list)?|barra lateral|menu lateral)';
const OWNER = '(?:the|our|my|el|la|mi|nuestra?) ';

/**
 * One plain sidebar change in the owner's own words ("add trading to our sidebar", "hide Miner from the sidebar",
 * "rename Clients to Policies", "move Quoter to the top", "reset the sidebar"). Handled without the AI so it works even
 * when the AI provider is down. Anything longer or less clear returns null and goes to the AI as before.
 */
export function sidebarRequest(request:string, rawLayout:unknown,industry?:string):LayoutChange|null {
  const value = words(request)
    .replace(/^(?:(?:hey|ok|okay|hi|yo) )?(?:cove )?/, '')
    .replace(/^(?:(?:please|can you|could you|would you|will you|can we|could we|i want to|i d like to|i would like to|lets|let s|go ahead and|puedes|podrias|por favor) )+/, '')
    .replace(/ (?:please|for me|now|real quick|thanks|thank you|por favor)$/, '');
  if (!value || value.split(' ').length > 14 || / and | then | y /.test(value)) return null;
  const tabs = sidebarTabs(rawLayout,undefined,industry);
  const typed = /\bhttps:\/\/\S+/i.exec(request)?.[0]?.replace(/[.,!?)]+$/, '') || null;
  const target = (raw:string) => raw.replace(/^(?:a |an |the |my |our |mi |el |la )/, '').replace(/ (?:tab|page|section|app|website|site|account|pestana|pagina)s?$/, '').replace(/ (?:back|again|de nuevo)$/, '').trim()
    // How voice typing hears “Vyra”. Only here, next to a sidebar word: elsewhere “Vera” is a person.
    .replace(/^(?:vera|veera|viera|virah|vyrah|vaira|byra|bira)$/, 'vyra');
  if (new RegExp(`^(?:reset|restore|put back|undo changes to|go back to the usual|restablece) ${OWNER}?${SIDEBAR_WORD}(?: to (?:normal|default|the default|pacifica s usual tabs))?$`).test(value))
    return {layoutAction:'reset', target:null, name:null, url:null, position:null};
  let match = new RegExp(`^(?:add|put|bring back|bring|show|unhide|restore|include|pin|agrega|anade|pon|muestra) (.+?) (?:back )?(?:to|in|on|into|onto|en|a) ${OWNER}?${SIDEBAR_WORD}(?: again| de nuevo)?$`).exec(value)
    || new RegExp(`^(?:show|unhide|bring back|restore|muestra) (.+?)(?: tab)? (?:again|de nuevo)$`).exec(value);
  if (match) {
    const name = target(match[1]);
    const id = findTab(name, tabs);
    const tab = id ? tabs.find(item => item.id === id) : null;
    if (tab) return {layoutAction:'show', target:tab.id, name:null, url:null, position:null};
    if (typed) return {layoutAction:'add-app', target:null, name:null, url:typed, position:null};
    const known = knownApp(name);
    if (known) return {layoutAction:'add-app', target:null, name:known.name, url:null, position:null};
    return null;
  }
  // “Turn on Vyra”: enough on its own when that is a Pacifica tab missing from the sidebar.
  match = /^(?:turn on|enable|activate|activa) (.+?)$/.exec(value);
  if (match) {
    const id = findTab(target(match[1]), tabs);
    const tab = tabs.find(item => item.id === id);
    return tab?.hidden && !tab.app ? {layoutAction:'show', target:tab.id, name:null, url:null, position:null} : null;
  }
  match = new RegExp(`^(?:hide|remove|take|drop|delete|get rid of|oculta|quita|elimina) (.+?)(?: off| out)? (?:from|off|of|out of|de|del) ${OWNER}?${SIDEBAR_WORD}$`).exec(value)
    || /^(?:hide|oculta) (.+?)(?: tab)?$/.exec(value);
  if (match) {
    const id = findTab(target(match[1]), tabs);
    const tab = id ? tabs.find(item => item.id === id) : null;
    return tab ? {layoutAction:tab.app ? 'remove-app' : 'hide', target:tab.id, name:null, url:null, position:null} : null;
  }
  match = new RegExp(`^(?:rename|call|change the name of|cambia el nombre de|renombra) (.+?)(?: tab)? (?:to|as|a) (.+?)(?: in ${OWNER}?${SIDEBAR_WORD})?$`).exec(value);
  if (match) {
    const id = findTab(target(match[1]), tabs);
    // Keep the owner's own spelling and capitals for the new name.
    const said = new RegExp(`\\b(?:to|as|a)\\s+["“']?([^"”']+?)["”']?(?:\\s+in\\s+(?:the|our|my)\\s+\\S+)?[.!?]*\\s*$`, 'i').exec(request)?.[1]?.trim();
    return id && said ? {layoutAction:'rename', target:id, name:said, url:null, position:null} : null;
  }
  match = new RegExp(`^(?:move|put|mueve) (.+?) (?:to |at )?(?:the )?(top|first|bottom|last|position (\\d{1,2})|(\\d{1,2})(?:st|nd|rd|th)?(?: place| spot| position)?)(?: of ${OWNER}?${SIDEBAR_WORD}| in ${OWNER}?${SIDEBAR_WORD})?$`).exec(value);
  if (match) {
    const id = findTab(target(match[1]), tabs);
    if (!id) return null;
    const visible = tabs.filter(tab => !tab.hidden).length;
    const where = match[2];
    const position = /^(?:top|first)$/.test(where) ? 1 : /^(?:bottom|last)$/.test(where) ? visible : Number(match[3] || match[4]);
    return position ? {layoutAction:'move', target:id, name:null, url:null, position} : null;
  }
  return null;
}
