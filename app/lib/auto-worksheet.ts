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
  name:'', phone:'', email:'', zip:'', effectiveDate:'', vehicle:'', vin:'', annualMiles:'',
  bodilyInjury:'', propertyDamage:'', comprehensive:'', collision:'', uninsuredInjury:'', medicalPayments:'', towing:'',
};
export type WorksheetFields = typeof emptyWorksheet & {contactId:number|null};
export type AutoWorksheet = {id:string; revision:number; updatedAt:string; fields:WorksheetFields};
export type WorksheetSummary = Pick<AutoWorksheet,'id'|'revision'|'updatedAt'> & {name:string};
export type WorksheetContact = {id:number; name:string; phone?:string; email?:string; zip?:string; vehicle?:string; vin?:string};
export const newWorksheet = (contact?:WorksheetContact):WorksheetFields=>({...emptyWorksheet,
  contactId:contact?.id??null, name:contact?.name||'', phone:contact?.phone||'', email:contact?.email||'',
  zip:contact?.zip||'', vehicle:contact?.vehicle||'', vin:contact?.vin||''});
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
  if(fields.zip&&!/^\d{5}(?:-\d{4})?$/.test(fields.zip))throw new WorksheetError('Check the garaging ZIP code.');
  fields.vin=fields.vin.toUpperCase();
  if(fields.vin&&!/^[A-HJ-NPR-Z0-9]{17}$/.test(fields.vin))throw new WorksheetError('Enter a 17-character VIN or leave it blank and describe the vehicle.');
  if(fields.annualMiles&&!/^\d{1,6}$/.test(fields.annualMiles))throw new WorksheetError('Enter annual mileage as a whole number.');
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
  return fields;
}

export function saveWorksheet(rows:AutoWorksheet[],id:string,revision:number,fields:WorksheetFields,now:string) {
  const previous=rows.find(row=>row.id===id);
  if(previous&&JSON.stringify(previous.fields)===JSON.stringify(fields))return rows;
  if((previous?.revision??0)!==revision)throw new WorksheetError('A newer version is saved. Reopen the saved quote to review it before editing.',409);
  return [{id,revision:revision+1,updatedAt:now,fields},...rows.filter(row=>row.id!==id)];
}
