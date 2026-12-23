import type {WorksheetFields} from './auto-worksheet';

// The office's starting values for a new auto quote (David, 2026-12-22). They save typing; they are not the client's
// answers. Each one stays listed in fields.assumed until the agent edits or confirms it, and an unconfirmed value is
// never typed into a carrier's page.
export const LICENSED_AT = 17;
export const startingValues = {maritalStatus:'Single', commuteMiles:'3', annualMiles:'9001'} as const;
export const ASSUMABLE = ['maritalStatus','yearsLicensed','commuteMiles','annualMiles'] as const;
export type AssumedKey = typeof ASSUMABLE[number];

export function assumedKeys(fields:Pick<WorksheetFields,'assumed'>):AssumedKey[] {
  const listed = (fields.assumed || '').split(',');
  return ASSUMABLE.filter(key => listed.includes(key));
}

/** Whole years since the driver's 17th birthday, or '' without a usable date of birth. */
export function yearsSinceLicensed(dateOfBirth:string, today = new Date()):string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOfBirth);
  if (!match) return '';
  const [year, month, day] = match.slice(1).map(Number);
  const before = today.getMonth() + 1 < month || (today.getMonth() + 1 === month && today.getDate() < day);
  const years = today.getFullYear() - year - (before ? 1 : 0) - LICENSED_AT;
  return years >= 0 && years < 100 ? String(years) : '';
}

/** Fill only what is blank or still a starting value. An answer someone typed is never replaced. */
export function withStartingValues(fields:WorksheetFields, today = new Date()):WorksheetFields {
  const assumed = new Set<AssumedKey>(assumedKeys(fields)), next = {...fields};
  const values:Record<AssumedKey,string> = {...startingValues, yearsLicensed:yearsSinceLicensed(fields.dateOfBirth, today)};
  for (const key of ASSUMABLE) {
    if (next[key] && !assumed.has(key)) continue;
    next[key] = values[key];
    if (values[key]) assumed.add(key); else assumed.delete(key);
  }
  return {...next, assumed:ASSUMABLE.filter(key => assumed.has(key)).join(',')};
}

/** One field typed by the agent. It becomes the client's answer; a date of birth also sets years licensed. */
export function editField<K extends keyof WorksheetFields>(fields:WorksheetFields, key:K, value:WorksheetFields[K], today = new Date()):WorksheetFields {
  if (key === 'assumed') return {...fields, [key]:value};
  const listed = assumedKeys(fields).filter(item => item !== key);
  const next = {...fields, [key]:value, assumed:listed.join(',')};
  if (key !== 'dateOfBirth' || (fields.yearsLicensed && !listed.includes('yearsLicensed'))) return next;
  const years = yearsSinceLicensed(next.dateOfBirth, today);
  return {...next, yearsLicensed:years,
    assumed:ASSUMABLE.filter(item => item === 'yearsLicensed' ? Boolean(years) : listed.includes(item)).join(',')};
}

/** The worksheet without its unconfirmed values: the only version a carrier page may be filled from. */
export function confirmedFields(fields:WorksheetFields):WorksheetFields {
  return {...fields, ...Object.fromEntries(assumedKeys(fields).map(key => [key, ''])), assumed:''};
}

/** "Single, licensed at 17 (5 years), 3 miles each way to work, 9,001 miles a year" */
/** `say` puts the words in the chosen language: ("{0} miles a year", "9,001"). */
export function assumedLine(fields:WorksheetFields, say=(text:string,...values:string[])=>text.replace(/\{(\d)\}/g,(_,i)=>values[Number(i)])):string {
  const words:Record<AssumedKey,string> = {maritalStatus:say(fields.maritalStatus.toLowerCase()),
    yearsLicensed:say('licensed at {0} ({1} years)',String(LICENSED_AT),fields.yearsLicensed), commuteMiles:say('{0} miles each way to work',fields.commuteMiles),
    annualMiles:say('{0} miles a year',Number(fields.annualMiles).toLocaleString('en-US'))};
  return assumedKeys(fields).map(key => words[key]).join(', ');
}
