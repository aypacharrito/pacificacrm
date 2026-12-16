import type {PluginAccount, PluginApp} from '../../lib/connected/plugin-bridge';
import type {AccountSelection} from './ConnectedAccounts';
import {stateLabel, type AccountOverview} from './client';
import listings from './plugin-directory.json';

export type Entry = {name: string; id: string; slug?: string; category: string; selection?: AccountSelection};
const native: Record<string, AccountSelection['provider']> = {
  Gmail: 'google', 'Google Calendar': 'google', 'Outlook Email': 'microsoft', 'Outlook Calendar': 'microsoft',
  'iCloud Mail': 'icloud', 'iCloud Calendar': 'icloud',
};

export const categories = Object.keys(listings);
export const catalog: Entry[] = Object.entries(listings).flatMap(([category, rows]) =>
  rows.map(([name, id, slug]): Entry => ({name, id, category, slug, selection: Object.hasOwn(native, name)
    ? {provider: native[name], service: name.endsWith('Calendar') ? 'calendar' : 'mail', name} : undefined})));
export const liveEntry = (app: PluginApp): Entry => ({...app, id: 'live-' + app.slug});
export const directoryUrl = 'https://chatgpt.com/plugins';
export const pluginUrl = (entry: Entry) => directoryUrl + '/' + encodeURIComponent(entry.id);
export type BridgeStatus = {configured: boolean; accounts: PluginAccount[]};

const keywords: Record<string, string> = {
  google: 'google gmail workspace', microsoft: 'microsoft hotmail office 365 exchange outlook', icloud: 'apple icloud',
};
export function searchPlugins(query: string, category: string, availableOnly: boolean, bridge: boolean) {
  const words = query.trim().toLowerCase().split(/\s+/);
  return catalog.filter(({name, category: group, slug, selection}) => {
    if (category && group !== category || availableOnly && !selection && !(bridge && slug)) return false;
    const terms = [name, group, slug?.replaceAll('_', ' '), selection &&
      (keywords[selection.provider] + (selection.service === 'mail' ? ' mail email inbox' : ' calendar events schedule'))].join(' ').toLowerCase();
    return words.every(word => terms.includes(word));
  });
}

export function isReady({provider, service}: AccountSelection, state: AccountOverview) {
  return state.providers.storage && (provider === 'icloud' ? state.providers.icloud[service] : state.providers[provider]);
}

export function entryStatus(entry: Entry, state: AccountOverview | null, bridge: BridgeStatus | null) {
  const {selection, slug} = entry;
  if (selection) {
    if (!state) return 'Check setup';
    const rows = state.accounts.filter(row => row.provider === selection.provider && row.enabled[selection.service]);
    const problem = rows.find(row => row.state !== 'connected');
    if (problem) return stateLabel[problem.state] || 'Check account';
    if (rows.length) return 'Connected';
    return isReady(selection, state) ? 'Connect' : 'Setup required';
  }
  if (!slug) return 'ChatGPT';
  const accounts = bridge?.accounts.filter(row => row.slug === slug) ?? [];
  if (accounts.some(row => row.state === 'reconnect')) return 'Reconnect needed';
  if (accounts.some(row => row.state === 'connected')) return 'Connected';
  if (accounts.length) return 'Check account';
  return bridge?.configured ? 'Connect' : 'ChatGPT';
}
