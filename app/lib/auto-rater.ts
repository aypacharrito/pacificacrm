import type {WorksheetFields} from './auto-worksheet';
import {bodyTypes, rateCoastNational, RateError, type RateInput, type RateResult} from './rate-books/coast-national-ca';

export {RateError, type RateResult};

/** Turns the Quoter worksheet into a rate-book request. Missing items are listed together. */
export function rateWorksheet(fields:WorksheetFields):RateResult {
  const missing:string[] = [];
  if (!fields.zip) missing.push('ZIP code');
  if (!fields.maritalStatus) missing.push('marital status');
  if (!fields.yearsLicensed) missing.push('years licensed');
  if (!fields.modelYear) missing.push('model year');
  if (!fields.bodyType) missing.push('body type');
  if (!fields.annualMiles) missing.push('annual miles');
  if (!fields.bodilyInjury) missing.push('bodily injury limits');
  if (!fields.propertyDamage) missing.push('property damage limit');
  if (missing.length) throw new RateError('To quote, add: '+missing.join(', ')+'.');
  if (fields.state && fields.state!=='CA') throw new RateError('The loaded rate books are California only. This customer is in '+fields.state+'.');
  const number = (text:string)=>text===''?undefined:Number(text);
  const input:RateInput = {
    zip: fields.zip,
    maritalStatus: fields.maritalStatus==='Married'?'Married':'Single',
    yearsLicensed: Number(fields.yearsLicensed),
    points: fields.points==='15+'?15:Number(fields.points||0),
    modelYear: Number(fields.modelYear),
    bodyType: fields.bodyType as keyof typeof bodyTypes,
    liabilitySymbol: number(fields.liabilitySymbol),
    physicalDamageSymbol: number(fields.physicalDamageSymbol),
    annualMiles: Number(fields.annualMiles),
    use: fields.vehicleUse==='Business'?'Business':fields.vehicleUse==='Artisan'?'Artisan':fields.vehicleUse==='Rideshare'?'Rideshare':'Pleasure',
    term: fields.term==='12 months'?'12':'6',
    coverages: {
      bodilyInjury:fields.bodilyInjury, propertyDamage:fields.propertyDamage, uninsuredInjury:fields.uninsuredInjury,
      medicalPayments:fields.medicalPayments, comprehensive:fields.comprehensive, collision:fields.collision, towing:fields.towing,
    },
  };
  const result = rateCoastNational(input);
  // A blank answer still gets a price, so say what the price took for granted.
  if (!fields.points) result.notes.unshift('Violation points are blank, so this price assumes no tickets or at-fault accidents.');
  if (!fields.vehicleUse) result.notes.unshift('Vehicle use is blank, so this price assumes pleasure / commute.');
  return result;
}

/** NHTSA body class → the rate book's vehicle type. */
export function bodyTypeFrom(bodyClass:string):string {
  const text = bodyClass.toLowerCase();
  if (/wagon/.test(text)) return 'Station wagon';
  if (/coupe|convertible|roadster/.test(text)) return 'Coupe';
  if (/sport utility|suv|crossover/.test(text)) return 'SUV';
  if (/pickup|truck/.test(text)) return 'Truck';
  if (/van|minivan/.test(text)) return 'Van';
  if (/sedan|saloon|hatchback|liftback|notchback/.test(text)) return 'Sedan';
  return '';
}
