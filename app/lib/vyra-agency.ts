import {isClerkConfigured} from './clerk-config';
import {getPacificaAccess, insuranceBusinessEmail, isPrimaryWorkspaceOwner} from './clerk-access';
import {accessScope, managedAccessState} from './account-access-policy';
import {canOpenArchon} from './archon-owner';
import {getPlatformFeatures} from './platform-feature-store';
import type {Owner} from './connected/types';
import {providerFetch} from './connected/oauth';

// The pilot is private to the agency owner. No customer workspace inherits its identity or ad authority.
export async function agencyOwner(): Promise<Owner | null> {
  if (!isClerkConfigured()) return null;
  const a = await getPacificaAccess();
  if (!a.allowed || a.role !== 'owner' || a.teamRole || !a.userId || a.userId !== a.accountUserId ||
      ![a.accessMetadata, a.memberMetadata].every(m => accessScope(m ?? {}) === 'full' && managedAccessState(m ?? {}) !== 'paused')) return null;
  if (!isPrimaryWorkspaceOwner(a) && !canOpenArchon(a) && a.email !== insuranceBusinessEmail) return null;
  if ((await getPlatformFeatures()).vyra === false) return null;
  return {workspace: a.userId, member: a.accountUserId};
}
export const agency = {name: 'David’s Insurance', url: 'https://davidsinsurance.org/contact'};

// Read only the fixed public destination. Conflicting or missing numbers require review.
export async function websitePhone() {
  const response = await providerFetch(agency.url);
  if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) return null;
  const markup = (await response.text()).replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,'');
  const phones = new Set(Array.from(markup.matchAll(/<a\b[^>]*?\shref=["']tel:([^"']*)["']/gi), m=>m[1].replace(/[ ().-]/g,'')));
  const [number] = phones;
  return phones.size===1 && /^\+1[2-9]\d{9}$/.test(number) ? number : null;
}
