import type {PluginAccount, PluginApp} from '../../lib/connected/plugin-bridge';
import type {AccountSelection} from './ConnectedAccounts';
import {canConnect, stateLabel, type AccountOverview} from './client';

export type BridgeStatus = {configured: boolean; accounts: PluginAccount[]};
export type Entry = {name: string; id: string; category: string} & (
  {selection: AccountSelection; slug?: never} | {slug: string; selection?: never}
);

const services: AccountSelection[] = [
  {name:'Gmail', provider:'google', service:'mail'},
  {name:'Outlook Email', provider:'microsoft', service:'mail'},
  {name:'iCloud Mail', provider:'icloud', service:'mail'},
  {name:'Google Calendar', provider:'google', service:'calendar'},
  {name:'Outlook Calendar', provider:'microsoft', service:'calendar'},
  {name:'iCloud Calendar', provider:'icloud', service:'calendar'},
];

export const liveEntry = ({slug,name,category}: PluginApp): Entry => ({slug,name,category,id:'app-' + slug});

export function availablePlugins(state: AccountOverview | null, bridge: BridgeStatus | null): Entry[] {
  const entries: Entry[] = services.filter(({provider,service}) => canConnect(state?.providers,provider,service))
    .map(selection => ({name:selection.name, id:selection.provider + '-' + selection.service, category:'Email & calendar', selection}));
  if (bridge?.configured) {
    const linked = new Map(bridge.accounts.map(account => [account.slug,account]));
    for (const account of linked.values()) entries.push(liveEntry(account));
  }
  return entries;
}

const keywords = {
  google: 'google workspace', microsoft: 'microsoft hotmail office 365 exchange outlook', icloud: 'apple icloud',
};
export function searchPlugins(entries: Entry[], query: string) {
  const words = query.trim().toLowerCase().split(/\s+/);
  return entries.filter(({name, category, slug, selection}) => {
    const terms = [name, selection ? '' : category, slug?.replaceAll('_', ' '), selection &&
      (keywords[selection.provider] + (selection.service === 'mail' ? ' mail email inbox' : ' calendar events schedule'))].join(' ').toLowerCase();
    return words.every(word => terms.includes(word));
  });
}

export function entryStatus(entry: Entry, state: AccountOverview | null, bridge: BridgeStatus | null) {
  if (entry.selection) {
    const {provider,service} = entry.selection;
    const rows = state?.accounts.filter(row => row.provider === provider && row.enabled[service]) ?? [];
    const problem = rows.find(row => row.state !== 'connected');
    if (problem) return stateLabel[problem.state] || 'Check account';
    return rows.length ? 'Connected' : 'Connect';
  }
  const accounts = bridge?.accounts.filter(row => row.slug === entry.slug) ?? [];
  if (accounts.some(row => row.state === 'reconnect')) return 'Reconnect needed';
  if (accounts.some(row => row.state === 'connected')) return 'Connected';
  return accounts.length ? 'Check account' : 'Connect';
}
