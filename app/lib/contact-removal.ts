import {normalizedCsvEmail, normalizedCsvPhone} from "./csv-lead-merge";
import type {DeletionState} from "./lead-deletion";

type Automation = {automationEnabled?:boolean; automationNextAt?:string; automationStatus?:string; automationUpdatedAt?:string};
type Contact = DeletionState & Automation & {id:number; name:string; phone:string; email:string};
type PriorState = DeletionState & Automation;
export type ContactRemoval = {id:number; name:string; at:string; prior:Map<number,PriorState>};

export function planContactRemoval(contacts:Contact[], selected:Contact, now=Date.now()):ContactRemoval {
  const phone = normalizedCsvPhone(selected.phone), email = normalizedCsvEmail(selected.email);
  const prior = new Map<number,PriorState>();
  let time = now;
  for (const contact of contacts) {
    if (contact.id !== selected.id && !(phone.length >= 7 && normalizedCsvPhone(contact.phone) === phone)
      && !(email.includes("@") && normalizedCsvEmail(contact.email) === email)) continue;
    const {deletedAt, deletionUpdatedAt, automationEnabled, automationNextAt, automationStatus, automationUpdatedAt} = contact;
    prior.set(contact.id, {deletedAt, deletionUpdatedAt, automationEnabled, automationNextAt, automationStatus, automationUpdatedAt});
    time = Math.max(time, (Date.parse(deletionUpdatedAt || deletedAt || "") || 0) + 1);
  }
  return {id:selected.id, name:selected.name, at:new Date(time).toISOString(), prior};
}

export function applyContactRemoval<T extends Contact>(contacts:T[], change:ContactRemoval):T[] {
  return contacts.map(contact => {
    const before = change.prior.get(contact.id);
    if (!before || before.deletedAt || contact.deletedAt || contact.deletionUpdatedAt !== before.deletionUpdatedAt) return contact;
    return {...contact, deletedAt:change.at, deletionUpdatedAt:change.at,
      automationEnabled:false, automationNextAt:"", automationStatus:"deleted"};
  });
}

export function undoContactRemoval<T extends Contact>(contacts:T[], change:ContactRemoval, now=Date.now()):T[] {
  const at = new Date(Math.max(now, Date.parse(change.at) + 1)).toISOString();
  return contacts.map(contact => {
    const before = change.prior.get(contact.id);
    if (!before) return contact;
    if (before.deletedAt) {
      // Identity-based sync propagates restore decisions across vendor duplicates. Keep an older
      // independent tombstone explicit at the same revision as this restore.
      return contact.deletedAt === before.deletedAt && contact.deletionUpdatedAt === before.deletionUpdatedAt
        ? {...contact, deletionUpdatedAt:at} : contact;
    }
    if (contact.deletedAt !== change.at || contact.deletionUpdatedAt !== change.at) return contact;
    const automation = contact.automationUpdatedAt === before.automationUpdatedAt ? {
      automationEnabled:before.automationEnabled, automationNextAt:before.automationNextAt, automationStatus:before.automationStatus
    } : {};
    return {...contact, ...automation, deletedAt:"", deletionUpdatedAt:at};
  });
}
