import type {WorksheetFields} from './auto-worksheet';

// Boxes the Quoter fills by itself, so the form only asks what a carrier or the rate book can't work out
// (David, 2026-12-23: "we need less things on the quoter"). Only blanks and past start dates change here.
// Facts about the client (tickets, prior insurance, use, ownership) are never filled this way.
const localDay = (date:Date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');

export function automaticFields(fields:WorksheetFields, today = new Date()):WorksheetFields {
  const day = localDay(today), next = {...fields};
  if (!next.effectiveDate || next.effectiveDate < day) next.effectiveDate = day;
  next.term ||= '6 months';
  next.modelYear ||= /^(?:19|20)\d{2}(?=\s)/.exec(next.vehicle)?.[0] || '';
  // One letter and seven digits is California's license format; other formats are left for the agent.
  if (!next.licenseState && next.state === 'CA' && /^[A-Z]\d{7}$/.test(next.licenseNumber)) next.licenseState = 'CA';
  return next;
}

/** "No prior insurance" answers every other question about the current policy. */
export function withPriorInsurance(fields:WorksheetFields):WorksheetFields {
  return fields.priorBodilyInjury === 'No prior insurance' ? {...fields, priorCarrier:'None', priorExpiration:'', yearsInsured:'0'}
    : fields.priorCarrier === 'None' ? {...fields, priorCarrier:'', yearsInsured:fields.yearsInsured === '0' ? '' : fields.yearsInsured} : fields;
}

/** A different car: what the old VIN or description filled in no longer applies. */
export const withoutVehicleDetails = (fields:WorksheetFields):WorksheetFields =>
  ({...fields, modelYear:'', bodyType:'', liabilitySymbol:'', physicalDamageSymbol:''});
