/**
 * Coast National Insurance Company (Bristol West, Farmers group) — California Personal Auto.
 * The manual in force through 2025: prior-approved CA file 23-763, effective October 19, 2023. Read from the
 * "current" manual in SERFF BRWS-134878085 (CA 26-486, CDI copy PRA-2026-00949, physical pp. 226-287,
 * CDI-00020578 to CDI-00020638). The pending 26-486 filing (requested June 30, 2026) is not used.
 *
 * Follows the manual's "Rate Order of Calculation" (p. 226). This is a test rater for agency practice: the
 * carrier's own vehicle symbols and underwriting decide the real premium, so every result says so.
 */
import * as T from './coast-national-ca-tables';

export const RATE_BOOK = {
  id: 'coast-national-ca-23-763',
  carrier: 'Bristol West',
  insurer: 'Coast National Insurance Company',
  program: 'Personal Auto',
  state: 'CA',
  filing: 'CA file 23-763',
  effective: '2023-10-19',
  summary: 'Bristol West (Coast National) California Personal Auto rates in force through 2025, effective October 19, 2023.',
} as const;

type Col = 0|1|2|3|4|5|6; // BI, PD, UMBI, UMPD, MED, COMP, COLL
const BI=0, PD=1, UMBI=2, MED=4, COMP=5, COLL=6;

const base = {BI:286.793, PD:386.354, UMBI:73.726, UMPD:15.333, MED:23.673, COMP:296.830, COLL:1099.269, TOWING:13.440, RENTAL:18.830};
const policyFee = {good:18.08, other:22.60};

/** Limit and deductible factors (p. 270-271). Missing keys are not offered by this program. */
const limitFactors: Record<'BI'|'PD'|'UMBI'|'MED'|'COMP'|'COLL'|'TOWING', Record<string,number>> = {
  BI: {'30/60':1.5,'50/100':1.7,'100/300':2.0,'250/500':2.49},
  PD: {'15':1.055,'25':1.1,'50':1.2,'100':1.25},
  UMBI: {'30/60':1.5,'50/100':1.9,'100/300':2.5,'250/500':3.5},
  MED: {'500':0.83,'1000':1.0,'2000':1.5,'5000':2.5,'10000':3.5},
  COMP: {'250':1.35,'500':1.0,'750':0.9,'950':0.88,'1000':0.76,'1500':0.75,'2500':0.67,'5000':0.42},
  COLL: {'250':1.29,'500':1.0,'750':0.93,'950':0.88,'1000':0.86,'1500':0.75,'2500':0.67,'5000':0.42},
  TOWING: {'50':0.71,'75':1.0},
};
// Discounts and surcharges (p. 279-280), columns BI PD UMBI UMPD MED COMP COLL.
const goodDriver = {Y:[0.911,0.911,0.903,0.909,0.913,0.921,0.914], N:[1.139,1.139,1.129,1.136,1.141,1.151,1.143]};
const goodDriverOther = {Y:0.8, N:1.0}; // Rental, towing, custom equipment, Mexico
const matureDriver = {Y:[0.847,0.895,0.847,0.847,1,0.942,0.988], N:[1,1,1,1,1,1,1]};
const antiTheftComp = {Y:0.932, N:1.013};
const businessUse = {Pleasure:[0.999,0.999,1,0.998,0.999,1,1], Business:[1.128,1.12,1.175,1.126,1.128,1.128,1.128], Artisan:[1.246,1.239,1.175,1.246,1.246,1.247,1.247], Rideshare:[1.08,1.08,1.08,1.08,1.08,1.08,1.08]};
const nonOwnerNo = [1.004,1.004,1,1,1,1,1];
const permissiveNo = [1,0.999,1,1,1,1,1];
const severePriorDamageNo = [1,1,1,1,1,1,1];
const multiPolicyAutoOnly = [1.019,1.028,1.014,1.013,1.029,1.035,1.033];
const termFactor = {'6':0.5,'12':1.0} as const;

export type RateInput = {
  zip: string;
  maritalStatus: 'Single'|'Married';
  yearsLicensed: number;
  points: number;          // 0 or 2-15 (15 = 15+)
  matureDriverCourse?: boolean;
  modelYear: number;
  bodyType: keyof typeof bodyTypes;
  liabilitySymbol?: number;
  physicalDamageSymbol?: number;
  annualMiles: number;
  use: keyof typeof businessUse;
  antiTheft?: boolean;
  term: keyof typeof termFactor;
  coverages: {bodilyInjury:string; propertyDamage:string; uninsuredInjury:string; medicalPayments:string; comprehensive:string; collision:string; towing:string};
};
export const bodyTypes = {Sedan:'S', Coupe:'C', SUV:'U', Truck:'T', Van:'V', 'Station wagon':'W'} as const;
export const DEFAULT_SYMBOLS = {liability:11, physicalDamage:10};
export const POINT_CHOICES = [0,2,3,4,5,6,7,8,9,10,11,12,13,14,15];

export type RatedLine = {key:string; label:string; limit:string; premium:number|null; note?:string};
export type RateResult = {
  rateBook: typeof RATE_BOOK;
  termMonths: 6|12;
  lines: RatedLine[];
  policyFee: number;
  premium: number;
  total: number;
  goodDriver: boolean;
  notes: string[];
};

export class RateError extends Error {}

const money = (text:string)=>text.replace(/[$,\s]/g,'');
/** "$30,000 / $60,000" → "30/60"; "$15,000" → "15" (thousands). */
function thousands(text:string){
  const parts = text.split('/').map(part=>Number(money(part)));
  if (!parts.every(n=>Number.isFinite(n)&&n>0)) return '';
  return parts.map(n=>String(n/1000)).join('/');
}
function bandsFor(zip:string){
  const five = zip.slice(0,5);
  if (five==='99999') return null;
  const at = T.zipBands.indexOf(five);
  if (at<0) return null;
  const letters = T.zipBands.slice(at+5, at+19);
  return [...letters].map(letter=>letter.charCodeAt(0)-96);
}
function mileageFactors(miles:number){
  return T.mileage.find(row=>miles>=row.from && (row.to===null || miles<=row.to))!.f;
}
function modelYearFactors(year:number, notes:string[]){
  const years = Object.keys(T.modelYear).map(Number);
  const newest = Math.max(...years), oldest = Math.min(...years);
  if (year>newest) notes.push(`The ${RATE_BOOK.carrier} manual's model-year table ends at ${newest}; a ${year} vehicle uses the ${newest} row.`);
  return T.modelYear[String(Math.min(newest, Math.max(oldest, year)))];
}
const round = (n:number)=>Math.round(n);

/** Rate one driver on one vehicle (the manual's 1 vehicle / 1 driver exposure). */
export function rateCoastNational(input:RateInput):RateResult {
  const notes:string[] = [];
  const bands = bandsFor(input.zip);
  if (!bands) throw new RateError(`ZIP ${input.zip||'(blank)'} isn't in the ${RATE_BOOK.carrier} California rate book. Use the California garaging ZIP.`);
  if (!Number.isInteger(input.yearsLicensed) || input.yearsLicensed<0) throw new RateError('Enter the driver’s years licensed.');
  if (!POINT_CHOICES.includes(input.points)) throw new RateError('Choose the driver’s violation points.');
  if (!Number.isInteger(input.modelYear) || input.modelYear<1900) throw new RateError('Enter the vehicle’s model year (or decode the VIN).');
  if (!bodyTypes[input.bodyType]) throw new RateError('Choose the vehicle’s body type.');
  if (!Number.isFinite(input.annualMiles) || input.annualMiles<0) throw new RateError('Enter annual miles.');
  const liab = input.liabilitySymbol ?? DEFAULT_SYMBOLS.liability;
  const phys = input.physicalDamageSymbol ?? DEFAULT_SYMBOLS.physicalDamage;
  if (!T.symbol[String(liab)] || T.symbol[String(liab)][BI]===0) throw new RateError('Liability symbols run 1-16 in this rate book.');
  if (!T.symbol[String(phys)] || T.symbol[String(phys)][COMP]===0 && T.symbol[String(phys)][COLL]===0) throw new RateError('Physical damage symbols run 1-31 in this rate book.');
  if (input.liabilitySymbol===undefined || input.physicalDamageSymbol===undefined)
    notes.push(`Vehicle symbols are estimated (liability ${liab}, physical damage ${phys}). The carrier assigns the real symbols from the VIN, so check its portal before quoting a customer.`);

  const key = input.maritalStatus==='Married' ? 'M' : 'S';
  const yl = Math.min(input.yearsLicensed, 70);
  if (input.yearsLicensed>70) notes.push('Years licensed above 70 use the 70-year row.');
  const classRow = T.driverClass[key+yl];
  const pointsRow = T.points[input.points>=15 ? '15+' : String(input.points)];
  const good = input.points===0 && input.yearsLicensed>=3;
  if (!good) notes.push(input.yearsLicensed<3 ? 'Not a California good driver: licensed under 3 years.' : 'Not a California good driver: violation points on record.');
  // Safety record = points + violation aging (clean record rows) - 3; driver class = YL/marital + safety record - 1.
  const safety = (c:Col)=>pointsRow[c] + T.aging.major['000'][c] + T.aging.minor['000'][c] + T.aging.dui['000'][c] - 3;
  const driver = (c:Col)=>classRow[c] + safety(c) - 1;

  const type = bodyTypes[input.bodyType];
  const ymf = modelYearFactors(input.modelYear, notes);
  const dve = T.driverVehicleExposure['1:#D=1'];
  const term = termFactor[input.term];
  const gd = good ? 'Y' : 'N';
  const mature = input.matureDriverCourse ? 'Y' : 'N';

  const common = (c:Col, symbolNumber:number)=>
    mileageFactors(input.annualMiles)[c] * T.symbol[String(symbolNumber)][c] * ymf[c] * T.vehicleType[type][c] * dve[c]
    * T.frequency[String(bands[c*2])][c] * T.severity[String(bands[c*2+1])][c] * driver(c)
    * businessUse[input.use][c] * permissiveNo[c] * severePriorDamageNo[c] * matureDriver[mature][c]
    * goodDriver[gd][c] * multiPolicyAutoOnly[c] * nonOwnerNo[c] * term;

  const lines:RatedLine[] = [];
  const add = (keyName:string, label:string, choice:string, table:keyof typeof limitFactors, c:Col|null, baseRate:number, symbolNumber:number, form:'limit'|'deductible'|'flat')=>{
    if (!choice || choice==='Not requested') return;
    const k = form==='limit' ? thousands(choice) : money(choice);
    const factor = limitFactors[table][k];
    if (factor===undefined) {
      const offered = Object.keys(limitFactors[table]).map(v=>form==='limit'?'$'+v.split('/').map(n=>Number(n)*1000).map(n=>n.toLocaleString('en-US')).join(' / $'):'$'+Number(v).toLocaleString('en-US')).join(', ');
      lines.push({key:keyName,label,limit:choice,premium:null,note:`Not offered. Choose ${offered}.`});
      return;
    }
    let amount:number;
    if (c===null) amount = baseRate * factor * goodDriverOther[gd] * term;
    else amount = baseRate * factor * common(c, symbolNumber) * (c===COMP ? antiTheftComp[input.antiTheft?'Y':'N'] : 1);
    lines.push({key:keyName,label,limit:choice,premium:round(amount)});
  };
  const cov = input.coverages;
  if (!cov.bodilyInjury || !cov.propertyDamage) throw new RateError('Choose bodily injury and property damage limits.');
  add('bodilyInjury','Bodily injury',cov.bodilyInjury,'BI',BI,base.BI,liab,'limit');
  add('propertyDamage','Property damage',cov.propertyDamage,'PD',PD,base.PD,liab,'limit');
  add('uninsuredInjury','Uninsured / underinsured BI',cov.uninsuredInjury,'UMBI',UMBI,base.UMBI,liab,'limit');
  add('medicalPayments','Medical payments',cov.medicalPayments,'MED',MED,base.MED,liab,'deductible');
  add('comprehensive','Comprehensive',cov.comprehensive,'COMP',COMP,base.COMP,phys,'deductible');
  add('collision','Collision',cov.collision,'COLL',COLL,base.COLL,phys,'deductible');
  add('towing','Towing and labor',cov.towing,'TOWING',null,base.TOWING,phys,'deductible');
  if ((cov.comprehensive&&cov.comprehensive!=='Not requested') !== (cov.collision&&cov.collision!=='Not requested'))
    notes.push('Bristol West usually writes comprehensive and collision together; confirm in the portal.');

  const premium = lines.reduce((sum,line)=>sum+(line.premium??0),0);
  const fee = good ? policyFee.good : policyFee.other;
  return {rateBook:RATE_BOOK, termMonths:input.term==='6'?6:12, lines, policyFee:fee, premium, total:Math.round((premium+fee)*100)/100, goodDriver:good, notes};
}
