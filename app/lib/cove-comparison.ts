import {randomUUID} from 'node:crypto';
import {archonStoreKey} from './archon-activity';
import {workspaceDay} from './connected/assistant';
import {accountOverview, calendarLink, calendarRange, inbox, mailLink} from './connected/service';
import {seal, unseal} from './connected/store';
import {ConnectedError, type Owner} from './connected/types';
import {workspaceRedis} from './workspace-redis';
import {readStoredWorkspace} from './workspace-storage';

export type ComparisonKind = 'mail' | 'calendar';
type Finding = {label: string; account: string; when: string; href: string};
export type Comparison = {id: string; at: number; elapsedMs: number; kind: ComparisonKind; prompt: string;
  accounts: string[]; rows: Finding[]; warnings: string[]; dot: string};

function trialKey(id: string) {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw new ConnectedError(400, 'Invalid comparison.');
  return archonStoreKey() + ':comparison:' + id;
}

export async function readComparison(id: string): Promise<Comparison> {
  const key = trialKey(id), fields = await workspaceRedis(['HMGET', key, 'trial', 'dot']);
  if (!Array.isArray(fields) || typeof fields[0] !== 'string') throw new ConnectedError(404, 'This comparison has expired.');
  return {...unseal<Omit<Comparison,'dot'>>(fields[0], key), dot: typeof fields[1] === 'string' ? unseal<string>(fields[1], key + ':dot') : ''};
}

export async function saveDotResult(id: string, text: unknown) {
  if (typeof text !== 'string' || text.length > 6000) throw new ConnectedError(400, 'Keep the Dot result under 6,000 characters.');
  const key = trialKey(id);
  const ok = await workspaceRedis(['EVAL', "if redis.call('HEXISTS',KEYS[1],'trial')==0 then return 0 end redis.call('HSET',KEYS[1],'dot',ARGV[1]) return 1",
    1, key, seal(text.trim(), key + ':dot')]);
  if (ok !== 1) throw new ConnectedError(404, 'This comparison has expired.');
}

export async function runComparison(owner: Owner, kind: ComparisonKind): Promise<Comparison> {
  const at = Date.now();
  const overview = await accountOverview(owner);
  const rows: Finding[] = [], warnings: string[] = [], accounts: string[] = [];
  let instruction: string;
  if (kind === 'mail') {
    const after = at - 7 * 86_400_000;
    const selected = overview.accounts.filter(a => a.enabled.mail && (!overview.preferences.selected.length || overview.preferences.selected.includes(a.id)));
    accounts.push(...selected.map(a => a.email));
    instruction = 'List up to ten newest starred or flagged incoming emails, read or unread, received from ' +
      new Date(after).toISOString() + ' through ' + new Date(at).toISOString() + '. Give subject, account and received time.';
    if (selected.length) {
      const ids = selected.map(a => a.id);
      const coverage = new Map<string, string>();
      const seen = new Set<string>();
      let next: string | undefined;
      for (let pageNo = 0; pageNo < 4; pageNo++) {
        const page = await inbox(owner, {view: 'starred', after, before: at + 1}, ids, next);
        for (const c of page.coverage) {
          seen.add(c.connection);
          if (c.status === 'searched') coverage.delete(c.connection);
          else coverage.set(c.connection, c.account + ' · ' + (c.reason || c.status));
        }
        const incoming = page.rows.filter(r => ids.includes(r.connection) && !r.sent && !r.excluded && r.at >= after && r.at <= at);
        rows.push(...incoming.slice(0, 10 - rows.length).map(r => ({label: r.subject || '(No subject)', account: r.account,
          when: new Date(r.at).toISOString(), href: mailLink(r.source)})));
        next = page.next;
        if (!next || rows.length === 10) break;
      }
      if (next && rows.length < 10) warnings.push('More mail pages are available. The list is partial.');
      warnings.push(...coverage.values(), ...selected.filter(a => !seen.has(a.id)).map(a => a.email + ' could not be checked.'));
    }
  } else {
    const profile = await readStoredWorkspace(owner.workspace);
    const date = workspaceDay(new Date(at), profile?.profile.automationTimezone || 'America/Los_Angeles');
    const calendars = new Set<string>();
    for (const a of overview.accounts.filter(a => a.enabled.calendar)) {
      const visible = a.calendars.filter(c => a.calendarChoices[c.id]?.visible ?? Boolean(c.primary));
      for (const c of visible) calendars.add(JSON.stringify([a.id, c.id]));
      accounts.push(...visible.map(c => a.email + ' / ' + c.name + (c.busyOnly ? ' (busy time only)' : '')));
      if (!visible.length) warnings.push(a.email + ' has no visible calendar.');
    }
    instruction = 'List up to ten earliest events overlapping ' + date.first + ' in ' + date.timezone +
      ', including all-day events. Use only the named provider calendars. Give title, calendar and start time.';
    if (accounts.length) {
      const result = await calendarRange(owner, date.start, date.end, date.first, date.last);
      const scoped = result.events.filter(e => calendars.has(JSON.stringify([e.connection, e.calendar])));
      rows.push(...scoped.sort((a,b) => Date.parse(a.start) - Date.parse(b.start) || a.title.localeCompare(b.title)).slice(0,10)
        .map(e => ({label: e.title, account: e.account + ' / ' + e.calendarName,
          when: e.allDay ? 'All day' : e.start, href: calendarLink(e.source, date.first)})));
      warnings.push(...result.errors);
    }
  }
  if (!accounts.length) throw new ConnectedError(409, 'Enable a matching account and select the mailbox or calendar in Connected accounts.');
  const prompt = instruction + '\nAccounts and calendars: ' + accounts.join(', ') +
    '.\nReport anything you could not check. Leave messages, labels and events as they are.';
  const trial = {id: randomUUID(), at, elapsedMs: Date.now() - at, kind, accounts, prompt, rows, warnings};
  const key = trialKey(trial.id);
  const saved = await workspaceRedis(['EVAL', "redis.call('HSET',KEYS[1],'trial',ARGV[1]) redis.call('EXPIRE',KEYS[1],2592000) return 1",
    1, key, seal(trial, key)]);
  if (saved !== 1) throw Error('Comparison could not be saved');
  return {...trial, dot: ''};
}
