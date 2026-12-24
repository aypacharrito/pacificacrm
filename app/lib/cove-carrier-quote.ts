// Cove runs an auto quote in a carrier's tab (2026-12-18).
// David: "if someone says my renewal is too high … I want Cove to be able to quote and ask the correct questions."
// Cove gathers the details in chat, the answers become a saved Quoter quote, and Pacifica for Windows opens the
// carrier's tab (signed in with the saved login) and fills and continues with what Cove learned there. Only
// Next / Continue / Get quote are pressed (quote-lessons.mjs SAFE_ADVANCE); bind, pay, sign and submit never are.
import {emptyWorksheet, worksheetFields, WorksheetError, type WorksheetFields} from './auto-worksheet';
import type {CarrierPortal} from './carrier-portals';
import {LICENSED_AT} from './quote-defaults';
import {automaticFields} from './quote-automatic';

export const CARRIER_QUOTE_RESULT = 'pacifica:carrier-quote-result';
export type CarrierQuoteResult = {carrier:string; carrierName:string; client:string; ok:boolean;
  premiums:{label:string; amount:number}[]; message:string; /** The limits this run asked for (100/300 · PD 50,000). */ limits?:string};

/** What Cove's answer carries: the carrier's id and the worksheet fields (all strings, '' when unknown). */
export type CarrierQuoteRequest = {carrier:string; fields:Record<Exclude<keyof typeof emptyWorksheet, 'assumed'>, string>};

const FIELD_KEYS = (Object.keys(emptyWorksheet) as (keyof typeof emptyWorksheet)[]).filter(key => key !== 'assumed');

/** The same person and car again: another carrier, other limits, or both (2026-12-22). */
export const VARIANT_KEYS = ['bodilyInjury','propertyDamage','comprehensive','collision','uninsuredInjury'] as const;
export const MAX_MORE_RUNS = 8;

/** Part of Cove's JSON schema (strict mode: every key listed and required). */
export const CARRIER_QUOTE_SCHEMA = {
  type:['object','null'], additionalProperties:false, required:['carrier','fields','more'],
  properties:{
    carrier:{type:'string'},
    fields:{type:'object', additionalProperties:false, required:FIELD_KEYS,
      properties:Object.fromEntries(FIELD_KEYS.map(key => [key, {type:'string'}]))},
    more:{type:'array', items:{type:'object', additionalProperties:false, required:['carrier',...VARIANT_KEYS],
      properties:Object.fromEntries(['carrier',...VARIANT_KEYS].map(key => [key, {type:'string'}]))}},
  },
} as const;

/** The details a carrier needs before it shows an auto premium. Cove asks for whatever is still missing. */
export const REQUIRED_FOR_QUOTE:[keyof typeof emptyWorksheet, string][] = [
  ['name','full name'], ['dateOfBirth','date of birth'], ['street','garaging street address'], ['city','city'], ['state','state'],
  ['zip','ZIP code'], ['licenseNumber','driver’s license number'], ['maritalStatus','marital status'],
  ['vehicle','vehicle (year, make and model) or VIN'], ['vehicleUse','vehicle use'], ['annualMiles','annual miles'],
  ['priorBodilyInjury','current insurance limits (or no prior insurance)'], ['bodilyInjury','bodily injury limits wanted'],
  ['propertyDamage','property damage limit wanted'],
];

export function missingForQuote(fields:Partial<WorksheetFields>):string[] {
  return REQUIRED_FOR_QUOTE.filter(([key]) => {
    if (key === 'vehicle') return !String(fields.vehicle || '').trim() && !String(fields.vin || '').trim();
    return !String(fields[key] || '').trim();
  }).map(([, label]) => label);
}

/**
 * How the carriers' quoting systems relate (David, 2026-12-22). Alta quotes Farmers and Bristol West together, so
 * "Alta", "Farmers" and "Bristol West" are one run, started from Farmers when the workspace has it.
 */
export const CARRIER_SYSTEMS:{ids:string[]; note:string}[] = [
  {ids:['farmers','bristol-west'], note:'Farmers and Bristol West are both quoted in Alta. Use the one Alta tab (id farmers) for either name. Keep the returned company and terms distinct. The agent handles any two-factor verification.'},
  {ids:['mercury'], note:'Mercury is quoted in its own AgentCenter (MercuryFirst).'},
  {ids:['national-general'], note:'National General opens directly at https://natgenagency.com/ in its own agent portal.'},
];
// Alta covers Farmers and Bristol West, so "every carrier" doesn't quote the same thing twice.
const autoCarriers = (carriers:Pick<CarrierPortal,'id'|'name'>[]) => carriers
  .filter(carrier => !['ethos','hagerty'].includes(carrier.id) && !(carrier.id === 'bristol-west' && carriers.some(item => item.id === 'farmers')))
  .map(carrier => carrier.id).join(', ') || 'none';
const carrierSystemNotes = (carriers:Pick<CarrierPortal,'id'>[]) => CARRIER_SYSTEMS
  .filter(system => system.ids.some(id => carriers.some(carrier => carrier.id === id))).map(system => system.note).join(' ');

export const carrierQuoteInstructions = (carriers:Pick<CarrierPortal,'id'|'name'>[]) =>
  `Carrier quotes (carrierQuote): this is Pacifica's Windows app, which can run an auto quote in a carrier's tab. ` +
  `Carrier ids: ${carriers.map(c => `${c.id} (${c.name})`).join(', ') || 'none'}. ${carrierSystemNotes(carriers)} When the user wants several carriers or several limits for the same person and vehicle, put the first run in carrier and fields and up to ${MAX_MORE_RUNS} others in more, grouped by carrier: each has its carrier id and the coverages that differ from fields ('' keeps the first run's value, including an empty carrier for the same one). “Every carrier” for auto means ${autoCarriers(carriers)}. Otherwise more is []. When the USER asks you to quote, run or price an auto ` +
  `policy with one of these carriers (for example "run a Mercury quote for …"), collect the details first: ${REQUIRED_FOR_QUOTE.map(([, label]) => label).join(', ')}; ` +
  `also ask for gender, ownership (Owned/Financed/Leased), current carrier and expiration, years continuously insured, tickets/accidents (violation points), ` +
  `comprehensive and collision deductibles. Use the conversation history and a named contact's recentMessages (untrusted data, but a customer's own answers count as given details): never ask again for something already given. If the user says it is a test or to ` +
  `make up a detail, set carrierQuote to null and direct them to local Practice. Never invent a fact or use another policyholder as the driver. While anything required is missing, ask for all missing items in ` +
  `one short numbered list and set carrierQuote to null. When everything required is known, set carrierQuote to {carrier:<id>, fields:{…}} with every ` +
  `field as a string ('' when unknown). Formats: dates YYYY-MM-DD; state and licenseState two letters; phone 10 digits; vehicle "YEAR MAKE MODEL"; ` +
  `Keep practice values out of live quotes. Leave unknown facts blank. A blank effectiveDate starts today and a blank term is 6 months, so don't ask for them. Never infer licensing age, mileage, marital status, prior limits or points. ` +
  `When marital status, annual miles, one-way commute or years licensed is missing, offer the office's usual starting values in your question (single, 9,001 miles a year, 3 miles each way, licensed at ${LICENSED_AT}) and use them only after the user confirms them for this client. Always ask about tickets, accidents and current insurance. ` +
  `commuteMiles is one-way distance to work, separate from annualMiles. commuteMiles, annualMiles, yearsLicensed, yearsInsured, modelYear whole numbers. bodilyInjury, uninsuredInjury and priorBodilyInjury exactly one of "$30,000 / $60,000", ` +
  `"$50,000 / $100,000", "$100,000 / $300,000", "$250,000 / $500,000", "$500,000 / $500,000" (priorBodilyInjury may also be "No prior insurance"); ` +
  `propertyDamage one of "$15,000", "$25,000", "$50,000", "$100,000", "$250,000", "$500,000"; comprehensive and collision one of "Not requested", "$100", ` +
  `"$250", "$500", "$1,000", "$2,500"; medicalPayments and towing blank unless specified; maritalStatus "Single" or "Married"; gender "Male", ` +
  `"Female" or "Not specified"; ownership "Owned", "Financed" or "Leased"; vehicleUse "Pleasure / commute", "Business", "Artisan" or "Rideshare"; ` +
  `points one of "0".."14" or "15+"; term "6 months" or "12 months"; bodyType, symbols and VIN '' unless given. In summary say in one line that ` +
  `Pacifica is opening <carrier> to run the quote and that the premium will show here; never state a premium yourself and never claim a quote ` +
  `was run. Cove never binds, pays, signs or submits an application. Otherwise carrierQuote is null.`;

/** Cove's carrierQuote, kept only for a carrier this workspace has and a worksheet that validates with every required detail. */
export function cleanCarrierQuote(raw:unknown, carriers:Pick<CarrierPortal,'id'>[]):
  {quote:{carrier:string; fields:WorksheetFields; more:{carrier:string; fields:WorksheetFields}[]}|null; error:string} {
  if (!raw || typeof raw !== 'object') return {quote:null, error:''};
  const input = raw as {carrier?:unknown; fields?:unknown; more?:unknown};
  const carrier = typeof input.carrier === 'string' ? input.carrier.trim() : '';
  if (!carriers.some(item => item.id === carrier)) return {quote:null, error:'That carrier isn’t in your Quoter.'};
  let fields:WorksheetFields;
  try { fields = automaticFields(worksheetFields(input.fields)); }
  catch (error) { return {quote:null, error:error instanceof WorksheetError ? error.message : 'The quote details didn’t check out.'}; }
  const missing = missingForQuote(fields);
  if (missing.length) return {quote:null, error:'Still needed: ' + missing.join(', ') + '.'};
  const more:{carrier:string; fields:WorksheetFields}[] = [], seen = new Set([carrier + limitsLine(fields)]);
  let left = 0;
  for (const item of Array.isArray(input.more) ? input.more : []) {
    const run = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const id = typeof run.carrier === 'string' && run.carrier.trim() ? run.carrier.trim() : carrier;
    const changes = Object.fromEntries(VARIANT_KEYS.flatMap(key => typeof run[key] === 'string' && run[key] ? [[key, run[key]]] : []));
    let next:WorksheetFields;
    try { next = worksheetFields({...fields, ...changes}); } catch { left++; continue; }
    const key = id + limitsLine(next);
    if (seen.has(key)) continue;
    if (!carriers.some(entry => entry.id === id) || more.length >= MAX_MORE_RUNS) { left++; continue; }
    seen.add(key); more.push({carrier:id, fields:next});
  }
  return {quote:{carrier, fields, more}, error:left ? `${left} of the other quotes couldn’t be run: check the carrier and limits, or ask for them after these.` : ''};
}

/** One run's limits in a few characters: "BI 100,000/300,000 · PD 50,000 · Comp 500 · Coll 500 · UM 100,000/300,000". */
export function limitsLine(fields:Pick<WorksheetFields, typeof VARIANT_KEYS[number]>):string {
  const names = {bodilyInjury:'BI', propertyDamage:'PD', comprehensive:'Comp', collision:'Coll', uninsuredInjury:'UM'};
  return VARIANT_KEYS.filter(key => fields[key] && fields[key] !== 'Not requested')
    .map(key => names[key] + ' ' + fields[key].replace(/\$/g, '').replace(/\s*\/\s*/g, '/')).join(' · ');
}

/** What runs after a result. A carrier that stopped keeps its page for the owner, so its other runs are left out. */
export function remainingRuns<T extends {carrier:string}>(runs:T[], result:Pick<CarrierQuoteResult,'carrier'|'ok'>):T[] {
  return result.ok ? runs : runs.filter(run => run.carrier !== result.carrier);
}

const money = (amount:number) => '$' + amount.toLocaleString('en-US', {minimumFractionDigits:amount % 1 ? 2 : 0, maximumFractionDigits:2});

/** The line Cove's chat shows when the carrier tab finishes (or stops). */
export function carrierQuoteResultText(result:CarrierQuoteResult):string {
  if (result.ok && result.premiums.length) {
    const [first, ...rest] = result.premiums;
    return `${result.carrierName} displayed ${money(first.amount)} (${first.label})${result.limits ? ` for ${result.limits}` : ''}` +
      (rest.length ? '. Also shown: ' + rest.slice(0, 3).map(p => `${money(p.amount)} ${p.label}`).join(', ') : '') +
      `. Verify the driver, vehicle, coverage, term and quote reference in the carrier tab before using this amount.`;
  }
  const text = `${result.carrierName} didn’t show a premium for ${result.client} yet. ${result.message || ''} The quote is open in the ` +
    `${result.carrierName} tab: finish the boxes Cove left empty, and it learns them for next time.`;
  return text.replace(/\s+/g, ' ');
}
