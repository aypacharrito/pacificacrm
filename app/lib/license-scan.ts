import {documentLeadName,type DocumentLeadExtraction} from './document-lead';
import type {WorksheetFields} from './auto-worksheet';
import {editField} from './quote-defaults';

/** What the Quoter takes from a driver license, in the order it's printed on the review card. */
export const LICENSE_FIELDS = [
  ['name','Full name'], ['dateOfBirth','Date of birth'], ['street','Street address'], ['city','City'], ['state','State'], ['zip','ZIP code'],
  ['licenseNumber','Driver’s license number'], ['licenseState','License state'], ['gender','Gender'],
] as const;
export type LicenseField = typeof LICENSE_FIELDS[number][0];
export type LicenseScan = {values:Record<LicenseField,string>; /** Blank, or read differently each time. */ check:LicenseField[]};

// Photos print M or F; the barcode on the back says 1 or 2.
const GENDERS:Record<string,string> = {M:'Male', 1:'Male', F:'Female', 2:'Female', X:'Not specified', 9:'Not specified'};
const SOURCES:Partial<Record<string,LicenseField>> = {fullName:'name', dateOfBirth:'dateOfBirth', address:'street', zip:'zip', licenseNumber:'licenseNumber'};

export function licenseScan(extraction:DocumentLeadExtraction, unsure:string[] = []):LicenseScan {
  const sex = extraction.otherFields.find(field => field.label === 'Sex')?.value.trim().toUpperCase() || '';
  const values:Record<LicenseField,string> = {name:documentLeadName(extraction), dateOfBirth:extraction.dateOfBirth, street:extraction.address,
    city:extraction.city, state:extraction.state, zip:extraction.zip.slice(0,5), licenseNumber:extraction.licenseNumber.toUpperCase().replace(/[\s-]/g,''),
    licenseState:extraction.licenseState, gender:GENDERS[sex] || ''};
  const doubtful = unsure.map(key => SOURCES[key]);
  return {values, check:LICENSE_FIELDS.map(([key]) => key).filter(key => !values[key] || doubtful.includes(key))};
}

/** Copy the reviewed card into the quote. A value the card didn't give never erases one already there. */
export function applyLicense(fields:WorksheetFields, values:Record<LicenseField,string>):WorksheetFields {
  return LICENSE_FIELDS.reduce((next, [key]) => values[key].trim() ? editField(next, key, values[key].trim()) : next, fields);
}
