import {leadVehicles} from './lead-vehicles';
import type {WorksheetContact,WorksheetFields} from './auto-worksheet';

type Source = WorksheetContact & {licenseNumber?:string; licenseState?:string; extraFields?:Record<string,string>; importedFields?:Record<string,string>};
const normalize=(s:string)=>s.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[’']/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const vinPattern=/^[A-HJ-NPR-Z0-9]{17}$/;

export function sourceVehicles(c:Source) {
  const cars=leadVehicles(c);
  if(c.vin && !cars.some(car=>car.vin.toUpperCase()===c.vin!.toUpperCase()))
    cars.push({number:0,makeModel:c.vehicle||'',year:'',vin:c.vin,use:'',annualMiles:''});
  return cars.flatMap(car=>{
    const vin=car.vin.trim().toUpperCase();
    if(!vinPattern.test(vin))return [];
    const year=car.year||car.makeModel.match(/^(?:19|20)\d{2}\b/)?.[0]||'';
    const vehicle=(year&&!car.makeModel.startsWith(year)?year+' ':'')+car.makeModel;
    return [{number:car.number,vin,vehicle:vehicle.trim(),modelYear:year}];
  });
}

// The bound Quoter resolves this inside its existing workspace. Never use Windows
// input, a new login, a second browser session, or the policyholder as the driver.
export function stageRequestedVehicle(source:Source,description:string,draft:{revision:number;fields:WorksheetFields}){
  const f=draft.fields;
  if(draft.revision!==0||f.contactId!=null||f.life||f.lifeOffers||
    Object.entries(f).some(([k,v])=>k!=='name'&&k!=='contactId'&&Boolean(v)))return null;
  const label=normalize(description);
  if(!/^(?:19|20)\d{2} [a-z][a-z0-9]* [a-z0-9 ]+$/.test(label))return null;
  const matches=sourceVehicles(source).filter(car=>normalize(car.vehicle)===label);
  if(matches.length!==1)return null;
  return attachVehicle(f,matches[0]);
}

// The insured and the person being quoted can differ. Never copy household facts with a car.
export function attachVehicle(fields:WorksheetFields,car:ReturnType<typeof sourceVehicles>[number]):WorksheetFields {
  if(!vinPattern.test(car.vin))throw Error('Choose a vehicle with a complete VIN.');
  return {...fields,vin:car.vin,vehicle:car.vehicle,modelYear:car.modelYear,bodyType:'',annualMiles:'',vehicleUse:'',
    ownership:'',commuteMiles:'',physicalDamageSymbol:'',liabilitySymbol:''};
}

// Only exact, named drivers in this record. Read the matching driver's own row, never combine different people.
export function linkedDriver(c:Source, fields:Pick<WorksheetFields,'name'|'dateOfBirth'|'licenseNumber'|'licenseState'>) {
  const target=normalize(fields.name);
  if(!target.includes(' '))return null;
  type Driver = {name?:string;firstName?:string;lastName?:string;licenseNumber?:string;licenseState?:string;dateOfBirth?:string};
  const rows=new Map<string,Driver>();
  for(const [key,value] of Object.entries({...c.extraFields,...c.importedFields})){
    const m=key.match(/(?:^|\.)(drivers?\s*[.\[_ -]?\d+)[\] ._-]+(.+)$/i);
    if(!m||typeof value!=='string')continue;
    const id=m[1].toLowerCase(), row=rows.get(id)||{};
    const k=m[2].replace(/[^a-z]/gi,'').toLowerCase();
    if(['name','fullname','drivername'].includes(k))row.name=value;
    if(k==='firstname')row.firstName=value;
    if(k==='lastname')row.lastName=value;
    if(['licensenumber','driverslicensenumber','dlno','dln'].includes(k))row.licenseNumber=value;
    if(['licensestate','dlstate'].includes(k))row.licenseState=value;
    if(['dateofbirth','dob'].includes(k))row.dateOfBirth=value;
    rows.set(id,row);
  }
  const hits=[c,...rows.values()].filter((r:Driver)=>normalize(r.name||[r.firstName,r.lastName].filter(Boolean).join(' '))===target);
  if(hits.length!==1)return null;
  const driver=hits[0];
  const licenseNumber=driver.licenseNumber?.trim().toUpperCase().replace(/\s/g,'')||'';
  const licenseState=driver.licenseState?.trim().toUpperCase()||'';
  const dateOfBirth=driver.dateOfBirth?.trim()||'';
  if(!/^[A-Z0-9]{4,20}$/.test(licenseNumber)||!/^([A-Z]{2})?$/.test(licenseState))return null;
  if(fields.licenseNumber&&fields.licenseNumber!==licenseNumber)return null;
  if(fields.licenseState&&licenseState&&fields.licenseState!==licenseState)return null;
  if(fields.dateOfBirth&&dateOfBirth&&fields.dateOfBirth!==dateOfBirth)return null;
  return {licenseNumber,licenseState:licenseState||fields.licenseState,
    dateOfBirth:/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)?dateOfBirth:fields.dateOfBirth};
}
