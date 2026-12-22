// Cove asks OpenAI about carrier-portal boxes it hasn't learned yet (2026-12-05).
// Only the box labels and their dropdown options are sent: never the client's name, phone,
// address or any value. The answer names a Quoter worksheet field (or a listed option),
// which the desktop app then fills from the client's data and remembers for next time.
export const QUOTE_FIELD_KEYS = ['firstName','lastName','name','phone','email','zip','effectiveDate','vehicleYear','vehicleMake','vehicleModel','vehicle','vin','annualMiles','commuteMiles',
  'bodilyInjury','propertyDamage','comprehensive','collision','uninsuredInjury','medicalPayments','towing',
  // Driver and current insurance (2026-12-18). Mapping a label to a key sends no client data; the desktop app fills the value.
  'dateOfBirth','street','city','state','licenseNumber','licenseState','maritalStatus','gender','ownership','vehicleUse',
  'priorCarrier','priorBodilyInjury','priorExpiration','yearsLicensed','yearsInsured'] as const;
export type QuoteFieldKey = typeof QUOTE_FIELD_KEYS[number];
export type UnknownBox = {selector:string; label:string; kind:'text'|'select'|'radio'|'checkbox'|'date'; options:string[]};
export type BoxAnswer = {selector:string; key?:QuoteFieldKey; format?:number; choice?:string};

// Labels never sent. A driver's license number box is sent (its label only) so it can be mapped to licenseNumber.
const PRIVATE = /pass(?:word|code)?|ssn|social\s*sec|tax\s*id|bank|routing|account\s*(?:number|no|#)|card|cvv|cvc|\bpin\b/i;
const CARRIER_ID = /^[a-z0-9][a-z0-9-]{0,39}$/; // built-in portals and ones the owner added
const clip = (value:unknown, max:number) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';

export function cleanQuoteFieldRequest(raw:unknown):{carrier:string; boxes:UnknownBox[]}|null {
  if (!raw || typeof raw !== 'object') return null;
  const input = raw as {carrier?:unknown; fields?:unknown};
  const carrier = clip(input.carrier, 40);
  if (!CARRIER_ID.test(carrier) || !Array.isArray(input.fields)) return null;
  const boxes:UnknownBox[] = [];
  for (const item of input.fields.slice(0, 25)) {
    const box = item as Partial<UnknownBox>;
    const selector = clip(box?.selector, 200), label = clip(box?.label, 120);
    const kind = ['text','select','radio','checkbox','date'].includes(box?.kind as string) ? box!.kind! : null;
    if (!selector || !label || !kind || PRIVATE.test(label)) continue;
    const options = Array.isArray(box.options) ? box.options.slice(0, 30).map(o => clip(o, 80)).filter(Boolean) : [];
    boxes.push({selector, label, kind, options});
  }
  return boxes.length ? {carrier, boxes} : null;
}

export const QUOTE_FIELD_INSTRUCTIONS = `You map boxes on an insurance carrier's agent quoting portal to fields of an agent's quote worksheet.
Worksheet fields: firstName, lastName, name (full name), phone, email, zip (garaging ZIP), effectiveDate, vehicleYear, vehicleMake, vehicleModel, vehicle (year make model), vin, annualMiles, commuteMiles (only an explicit one-way commute distance),
bodilyInjury (limits like $100,000 / $300,000), propertyDamage, comprehensive (deductible), collision (deductible), uninsuredInjury, medicalPayments, towing.
Driver and current insurance fields: dateOfBirth, street (garaging street address), city, state (two letters), licenseNumber (driver's license number), licenseState,
maritalStatus (Single/Married), gender (Male/Female), ownership (Owned/Financed/Leased), vehicleUse, priorCarrier (current insurance company), priorBodilyInjury
(current bodily injury limits), priorExpiration (current policy expiration date), yearsLicensed, yearsInsured (years continuously insured).
For each box, answer with "key" only when the box clearly asks for that worksheet field. For a date box, use format 1 for MM/DD/YYYY and 0 for YYYY-MM-DD; for phone, 0 = (555) 010-0123, 1 = 555-010-0123, 2 = digits only; otherwise format 0.
For a dropdown or radio about a policy setting that is the same for most clients (policy term, payment plan, prior insurance carrier list default), you may answer "choice" with one of its listed options exactly.
Map a box asking for a personal detail to its key (the value comes from the worksheet), but never answer a personal question with "choice" (date of birth, gender, marital status, occupation, education, credit, driving history). Never map passwords, SSNs, bank or card numbers; a license number box maps only to licenseNumber. If unsure, leave both key and choice empty.`;

export const QUOTE_FIELD_SCHEMA = {type:'object', additionalProperties:false, required:['answers'], properties:{answers:{type:'array', items:{
  type:'object', additionalProperties:false, required:['selector','key','format','choice'], properties:{
    selector:{type:'string'}, key:{type:'string', enum:['', ...QUOTE_FIELD_KEYS]}, format:{type:'integer'}, choice:{type:'string'}}}}}} as const;

export function cleanQuoteFieldAnswers(raw:unknown, boxes:UnknownBox[]):BoxAnswer[] {
  const list = (raw as {answers?:unknown})?.answers;
  if (!Array.isArray(list)) return [];
  const bySelector = new Map(boxes.map(box => [box.selector, box]));
  const out:BoxAnswer[] = [];
  for (const item of list) {
    const answer = item as {selector?:unknown; key?:unknown; format?:unknown; choice?:unknown};
    const box = bySelector.get(answer?.selector as string);
    if (!box) continue;
    if (QUOTE_FIELD_KEYS.includes(answer.key as QuoteFieldKey)) out.push({selector:box.selector, key:answer.key as QuoteFieldKey, format:Number.isInteger(answer.format) && (answer.format as number) >= 0 && (answer.format as number) < 3 ? answer.format as number : 0});
    else if (typeof answer.choice === 'string' && answer.choice && box.kind !== 'text' && box.options.includes(answer.choice)) out.push({selector:box.selector, choice:answer.choice});
  }
  return out;
}
