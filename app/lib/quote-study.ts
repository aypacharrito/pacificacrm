import {coverageChoices as options, ratingChoices} from './auto-worksheet';

// Practice data only. No person, address, login, live draft or carrier connection.
export const practiceDefaults = {
  modelYear:'2021', vehicle:'2021 BMW 330i', bodyType:'Sedan', vehicleUse:'Pleasure / commute',
  commuteMiles:'3', annualMiles:'9000', maritalStatus:'Single', points:'0', term:'6 months',
  driverAge:22, firstLicensed:17
} as const;
const {driverAge,firstLicensed,...base}=practiceDefaults;
export const studyMiles=[base.annualMiles,'12000','18000'];
export const studyYears=[String(driverAge-firstLicensed),'3','1'];
const off='Not requested';
const start={...base,yearsLicensed:studyYears[0],bodilyInjury:options.bodilyInjury[2] as string,
  propertyDamage:'$50,000',comprehensive:'$500',collision:'$500',uninsuredInjury:off,medicalPayments:off,towing:off};
type StudyInput=Record<keyof typeof start,string>;
export type StudyRow={group:string;title:string;fields:StudyInput};
export function studyCases():StudyRow[] {
  const rows:StudyRow[]=[];
  function add(group:string,title:string,changes:Partial<StudyInput>){
    rows.push({group,title,fields:{...start,...changes}});
  }
  for(const annualMiles of studyMiles)for(const yearsLicensed of studyYears)for(const bodilyInjury of options.bodilyInjury){
    const shared={annualMiles,yearsLicensed,bodilyInjury};
    add('Comparison','Liability only',{...shared,comprehensive:off,collision:off});
    add('Comparison','With comprehensive and collision',shared);
  }
  function vary(group:string,key:keyof StudyInput,values:readonly string[]){
    for(const value of values)if(value!==start[key])add(group,value,{[key]:value});
  }
  vary('Property damage','propertyDamage',options.propertyDamage);
  for(const [i,value] of options.bodilyInjury.entries())
    add('Uninsured injury',value,{uninsuredInjury:value,bodilyInjury:options.bodilyInjury[Math.max(2,i)]});
  vary('Medical payments','medicalPayments',options.medicalPayments);
  vary('Towing','towing',options.towing);
  for(const comp of options.comprehensive.slice(1))for(const coll of options.collision.slice(1)){
    if(comp===start.comprehensive&&coll===start.collision)continue;
    add('Deductibles',comp+' / '+coll,{comprehensive:comp,collision:coll});
  }
  vary('Term','term',ratingChoices.term);
  vary('Marital status','maritalStatus',ratingChoices.maritalStatus);
  vary('Violation points','points',ratingChoices.points);
  vary('Commute miles','commuteMiles',['8','15']);
  vary('Vehicle use','vehicleUse',ratingChoices.vehicleUse);
  return rows;
}
