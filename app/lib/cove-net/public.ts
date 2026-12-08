import {sortItems} from './detect';
import type {NetState} from './types';

/** What the Cove panel needs: open items first, a few recently closed ones, the brief and the net's health. */
export function publicNet(state: NetState, now = Date.now()) {
  const open = sortItems(state.items.filter(item => item.status === 'open'));
  const closed = state.items.filter(item => item.status !== 'open').sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 15);
  return {
    enabled: state.enabled, preferences: state.preferences, lastRunAt: state.lastRunAt, lastError: state.lastError,
    brief: state.brief && now - state.brief.createdAt < 20 * 3_600_000 ? state.brief : null,
    items: open, closed, counts: {open: open.length, urgent: open.filter(item => item.level === 'urgent').length},
  };
}
export type PublicNet = ReturnType<typeof publicNet> & {ready?: boolean; aiReady?: boolean; error?: string};
