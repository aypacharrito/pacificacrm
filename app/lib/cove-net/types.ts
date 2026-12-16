/* Cove's net: every new email, text and call passes through here, and what matters comes out as a short list of
 * items for the owner. Items only *suggest* actions (draft a reply, add to the calendar, add a contact). Nothing in
 * the net sends a message, changes a contact or writes a calendar on its own. */

export const netSources = ['email', 'sms', 'call', 'lead', 'renewal', 'quote'] as const;
export type NetSource = typeof netSources[number];
export const netKinds = ['reply', 'meeting', 'deadline', 'new-lead', 'carrier', 'renewal', 'document', 'callback', 'quote-follow-up', 'fyi'] as const;
export type NetKind = typeof netKinds[number];
export type NetLevel = 'urgent' | 'action' | 'fyi';
export type NetStatus = 'open' | 'done' | 'dismissed';

export type NetMeeting = {title: string; startAt: string; durationMinutes: number; video: boolean};
export type NetContact = {name: string; phone: string; email: string};

export type NetItem = {
  id: string;
  source: NetSource;
  kind: NetKind;
  level: NetLevel;
  title: string;
  summary: string;
  /** Exact words from the email, text or record the item is based on. */
  evidence: string;
  from: string;
  /** When the email, text or call happened (ms). */
  at: number;
  dueAt?: string;
  leadId?: number;
  /** Encrypted connected-mail reference; opens the message in Pacifica. */
  mailSource?: string;
  href?: string;
  contact?: NetContact;
  meeting?: NetMeeting | null;
  replyDraft?: string;
  replySubject?: string;
  status: NetStatus;
  /** 'auto' when the net closed it because the owner already replied or called back. */
  closedBy?: 'owner' | 'auto';
  /** Evidence for automatic changes, without a reusable meeting URL or email body. */
  resolution?: {reason: 'reply'} | {reason: 'elapsed' | 'invited'; start: string} | {reason: 'scheduled' | 'link'; calendar: string; event: string; start: string};
  reopened?: boolean;
  createdAt: number;
  updatedAt: number;
};

export type NetPreferences = {email: boolean; texts: boolean; calls: boolean; leads: boolean; renewals: boolean; quotes: boolean; brief: boolean};
export const defaultNetPreferences: NetPreferences = {email: true, texts: true, calls: true, leads: true, renewals: true, quotes: true, brief: true};

export type NetBrief = {date: string; text: string; urgent: number; open: number; createdAt: number};

export type NetState = {
  version: 1;
  enabled: boolean;
  enabledAt: number;
  preferences: NetPreferences;
  items: NetItem[];
  /** Keys of things already looked at (email ids, text ids, call sids), with when. Bounded. */
  seen: Record<string, number>;
  lastRunAt: number;
  lastError: string;
  stats: Record<string, number>;
  brief?: NetBrief;
};

export const emptyNetState = (): NetState => ({
  version: 1, enabled: false, enabledAt: 0, preferences: {...defaultNetPreferences}, items: [], seen: {}, lastRunAt: 0, lastError: '', stats: {},
});
