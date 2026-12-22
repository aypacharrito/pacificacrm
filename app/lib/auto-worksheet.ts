const injuryLimits=['$30,000 / $60,000', '$50,000 / $100,000', '$100,000 / $300,000', '$250,000 / $500,000', '$500,000 / $500,000'] as const;
export const coverageChoices = {
  bodilyInjury: injuryLimits,
  uninsuredInjury: ['Not requested',...injuryLimits],
  medicalPayments: ['Not requested','$1,000','$2,000','$5,000','$10,000'],
  towing: ['Not requested','$25','$35','$50','$75','$100','$150'],
  propertyDamage: ['$15,000', '$25,000', '$50,000', '$100,000', '$250,000', '$500,000'],
  comprehensive: ['Not requested', '$100', '$250', '$500', '$1,000', '$2,500'],
  collision: ['Not requested', '$100', '$250', '$500', '$1,000', '$2,500'],
} as const;

export const emptyWorksheet = {
  name:'', phone:'', email:'', street:'', city:'', state:'', zip:'', effectiveDate:'', vehicle:'', vin:'', annualMiles:'',
  modelYear:'', bodyType:'', liabilitySymbol:'', physicalDamageSymbol:'', vehicleUse:'', commuteMiles:'', term:'',
  maritalStatus:'', yearsLicensed:'', points:'',
  // Driver and current insurance (2026-12-18): what a carrier portal asks before it shows a premium.
  dateOfBirth:'', gender:'', licenseNumber:'', licenseState:'', ownership:'',
  priorCarrier:'', priorBodilyInjury:'', priorExpiration:'', yearsInsured:'',
  bodilyInjury:'', propertyDamage:'', comprehensive:'', collision:'', uninsuredInjury:'', medicalPayments:'', towing:'',
  // Starting values nobody has confirmed yet, as a comma list of field names (quote-defaults.ts).
  assumed:'',
};
/** Rating choices for the Home & Auto quoter (see rate-books/coast-national-ca.ts). */
export const ratingChoices = {
  bodyType: ['Sedan','Coupe','SUV','Truck','Van','Station wagon'],
  vehicleUse: ['Pleasure / commute','Business','Artisan','Rideshare'],
  term: ['6 months','12 months'],
  maritalStatus: ['Single','Married'],
  gender: ['Male','Female','Not specified'],
  ownership: ['Owned','Financed','Leased'],
  priorBodilyInjury: ['No prior insurance', ...injuryLimits],
  points: ['0','2','3','4','5','6','7','8','9','10','11','12','13','14','15+'],
} as const;
export const lifeDefaults={product:'Final expense',tier:'',benefit:'',state:'',birthDate:'',age:'',sex:'',nicotine:'',faceAmount:'',amountBasis:'Face amount',premium:'',termLength:'',returnOfPremium:''};
export type LifeFields=typeof lifeDefaults;
export const emptyOffer={carrier:'',plan:'',coverage:'',premium:'',frequency:'Monthly',quotedOn:'',reference:''};
export type LifeOffer=typeof emptyOffer;
export type WorksheetFields = typeof emptyWorksheet & {contactId:number|null;life?:LifeFields;lifeOffers?:LifeOffer[]};
export type AutoWorksheet = {id:string; revision:number; updatedAt:string; fields:WorksheetFields};
export type WorksheetSummary = Pick<AutoWorksheet,'id'|'revision'|'updatedAt'> & {name:string};
export type WorksheetContact = {id:number; name:string; phone?:string; email?:string; zip?:string; vehicle?:string; vin?:string; state?:string; dateOfBirth?:string};
export const newWorksheet = (contact?:WorksheetContact):WorksheetFields=>({...emptyWorksheet,
  contactId:contact?.id??null, name:contact?.name||'', phone:contact?.phone||'', email:contact?.email||'',
  zip:contact?.zip||'', vehicle:contact?.vehicle||'', vin:contact?.vin||'',
  state:contact?.state?.match(/^[A-Za-z]{2}$/)?.[0]?.toUpperCase()||''});
export const worksheetSummary = ({id,revision,updatedAt,fields}:AutoWorksheet):WorksheetSummary=>({id,revision,updatedAt,name:fields.name});
export const isWorksheetId = (id:unknown):id is string=>typeof id==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id);

export class WorksheetError extends Error {
  constructor(message:string,readonly status=400){super(message);}
}

export function worksheetFields(raw:unknown):WorksheetFields {
  if (!raw||typeof raw!=='object') throw new WorksheetError('Enter customer details.');
  const input=raw as Record<string,unknown>;
  const fields=newWorksheet();
  for(const key of Object.keys(emptyWorksheet) as (keyof typeof emptyWorksheet)[]) {
    const value=input[key]??'';
    if(typeof value!=='string'||value.length>180)throw new WorksheetError('Check the length of the customer and vehicle fields.');
    fields[key]=value.trim();
  }
  if(!fields.name)throw new WorksheetError('Enter the customer’s name to save this draft.');
  if(fields.phone&&!/^(?:1)?\d{10}$/.test(fields.phone.replace(/\D/g,'')))throw new WorksheetError('Enter a 10-digit phone number.');
  if(fields.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email))throw new WorksheetError('Check the email address.');
  if(fields.zip&&!/^\d{5}(?:-\d{4})?$/.test(fields.zip))throw new WorksheetError('Check the ZIP code.');
  if(fields.assumed&&!/^(?:maritalStatus|yearsLicensed|commuteMiles|annualMiles)(?:,(?:maritalStatus|yearsLicensed|commuteMiles|annualMiles))*$/.test(fields.assumed))throw new WorksheetError('Check the starting values.');
  fields.state=fields.state.toUpperCase();
  if(fields.state&&!/^[A-Z]{2}$/.test(fields.state))throw new WorksheetError('Enter a two-letter state.');
  if(fields.modelYear&&!/^(19|20)\d{2}$/.test(fields.modelYear))throw new WorksheetError('Check the model year.');
  if(fields.yearsLicensed&&!/^\d{1,2}$/.test(fields.yearsLicensed))throw new WorksheetError('Enter years licensed as a whole number.');
  if(fields.yearsInsured&&!/^\d{1,2}$/.test(fields.yearsInsured))throw new WorksheetError('Enter years continuously insured as a whole number.');
  fields.licenseState=fields.licenseState.toUpperCase();
  if(fields.licenseState&&!/^[A-Z]{2}$/.test(fields.licenseState))throw new WorksheetError('Enter a two-letter license state.');
  fields.licenseNumber=fields.licenseNumber.toUpperCase().replace(/[\s-]/g,'');
  if(fields.licenseNumber&&!/^[A-Z0-9]{4,20}$/.test(fields.licenseNumber))throw new WorksheetError('Check the driver’s license number.');
  for(const [key,label] of [['dateOfBirth','date of birth'],['priorExpiration','current policy’s expiration date']] as const){
    const value=fields[key];if(!value)continue;
    const date=new Date(value+'T00:00:00Z');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==value)throw new WorksheetError('Check the '+label+'.');
    if(key==='dateOfBirth'&&+date>Date.now())throw new WorksheetError('Check the date of birth.');
  }
  for(const key of ['liabilitySymbol','physicalDamageSymbol'] as const)if(fields[key]&&!/^\d{1,2}$/.test(fields[key]))throw new WorksheetError('Vehicle symbols are whole numbers.');
  for(const key of Object.keys(ratingChoices) as (keyof typeof ratingChoices)[]){
    if(fields[key]&&!(ratingChoices[key] as readonly string[]).includes(fields[key]))throw new WorksheetError('Choose a listed driver or vehicle option.');
  }
  fields.vin=fields.vin.toUpperCase();
  if(fields.vin&&!/^[A-HJ-NPR-Z0-9]{17}$/.test(fields.vin))throw new WorksheetError('Enter a 17-character VIN or leave it blank and describe the vehicle.');
  if(fields.annualMiles&&!/^\d{1,6}$/.test(fields.annualMiles))throw new WorksheetError('Enter annual mileage as a whole number.');
  if(fields.commuteMiles&&!/^\d{1,4}$/.test(fields.commuteMiles))throw new WorksheetError('Enter one-way commute miles as a whole number.');
  if(fields.effectiveDate){
    const date=new Date(fields.effectiveDate+'T00:00:00Z');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(fields.effectiveDate)||!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==fields.effectiveDate)throw new WorksheetError('Check the effective date.');
  }
  for(const key of Object.keys(coverageChoices) as (keyof typeof coverageChoices)[]){
    if(fields[key]&&!(coverageChoices[key] as readonly string[]).includes(fields[key]))throw new WorksheetError('Choose a listed coverage amount.');
  }
  if(input.contactId!=null){
    if(!Number.isSafeInteger(input.contactId))throw new WorksheetError('Select an existing contact.');
    fields.contactId=input.contactId as number;
  }
  if(input.life!==undefined){
    if(!input.life||typeof input.life!=='object')throw new WorksheetError('Invalid life quote.');
    const data=input.life as Record<string,unknown>, life={...lifeDefaults};
    for(const key of Object.keys(life) as (keyof LifeFields)[]){
      const value=data[key]??'';
      if(typeof value!=='string'||value.length>80)throw new WorksheetError('Invalid life quote details.');
      life[key]=value.trim();
    }
    life.state=life.state.toUpperCase();
    if(life.state&&!/^[A-Z]{2}$/.test(life.state))throw new WorksheetError('Enter a two-letter state.');
    if(!['Term life','Final expense'].includes(life.product)||!['','Male','Female'].includes(life.sex)||!['','Yes','No'].includes(life.nicotine))throw new WorksheetError('Choose a listed life quote option.');
    if(!['Face amount','Premium budget'].includes(life.amountBasis))throw new WorksheetError('Choose a quote basis.');
    if(life.amountBasis==='Face amount')life.premium='';else life.faceAmount='';
    if(life.premium&&(!/^\d{1,8}(?:\.\d{1,2})?$/.test(life.premium)||Number(life.premium)<=0))throw new WorksheetError('Enter a positive premium budget.');
    if(life.faceAmount&&(!/^\d{1,10}$/.test(life.faceAmount)||Number(life.faceAmount)<1))throw new WorksheetError('Enter a positive whole-dollar face amount.');
    if(life.birthDate)life.age='';
    if(life.age&&(!/^\d{1,3}$/.test(life.age)||Number(life.age)>120))throw new WorksheetError('Enter an age from 0 to 120.');
    if(life.birthDate){
      const date=new Date(life.birthDate+'T00:00:00Z');
      if(!Number.isFinite(+date)||date.toISOString().slice(0,10)!==life.birthDate||+date>Date.now())throw new WorksheetError('Check the date of birth.');
    }
    if(life.product==='Term life')life.benefit='';
    if(!['','Level','Graded','Modified'].includes(life.benefit))throw new WorksheetError('Choose a listed benefit type.');
    if(life.product==='Final expense'){life.termLength='';life.returnOfPremium='';}
    if(!['','10','15','20','25','30'].includes(life.termLength)||!['','Yes','No'].includes(life.returnOfPremium))throw new WorksheetError('Choose a listed term option.');
    fields.life=life;
    if(input.lifeOffers!==undefined){
      if(!Array.isArray(input.lifeOffers)||input.lifeOffers.length>8)throw new WorksheetError('Use up to eight carrier offers per worksheet.');
      fields.lifeOffers=input.lifeOffers.map(raw=>{
        if(!raw||typeof raw!=='object')throw new WorksheetError('Check the carrier offer.');
        const offer={...emptyOffer};
        for(const key of Object.keys(offer) as (keyof LifeOffer)[]){
          const value=raw[key];if(typeof value!=='string'||!value.trim()||value.length>150)throw new WorksheetError('Complete each carrier offer or remove the unfinished row.');
          offer[key]=value.trim();
        }
        const date=new Date(offer.quotedOn+'T00:00Z');
        if(!Number.isFinite(+date)||date.toISOString().slice(0,10)!==offer.quotedOn||+date>Date.now()
          ||!['Monthly','Quarterly','Semiannual','Annual'].includes(offer.frequency)||!/^\d{1,8}(?:\.\d{1,2})?$/.test(offer.premium)||Number(offer.premium)<=0
          ||!/^\d{1,10}$/.test(offer.coverage)||Number(offer.coverage)<=0)throw new WorksheetError('Check the carrier premium, coverage, frequency and quote date.');
        return offer;
      });
    }
  }
  return fields;
}

export function saveWorksheet(rows:AutoWorksheet[],id:string,revision:number,fields:WorksheetFields,now:string) {
  const previous=rows.find(row=>row.id===id);
  if(previous&&Boolean(previous.fields.life)!==Boolean(fields.life))throw new WorksheetError('Open the draft in its original quote line.',409);
  if(previous&&JSON.stringify(previous.fields)===JSON.stringify(fields))return rows;
  if((previous?.revision??0)!==revision)throw new WorksheetError('A newer version is saved. Reopen the saved quote to review it before editing.',409);
  return [{id,revision:revision+1,updatedAt:now,fields},...rows.filter(row=>row.id!==id)];
}
