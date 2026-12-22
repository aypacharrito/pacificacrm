// Known carrier labels only. No worksheet values, customer answers or remote model requests.
const labels:Record<string,string[]> = {
  firstName:['first name','driver first name'],lastName:['last name','driver last name'],
  name:['driver name','driver full name'],dateOfBirth:['date of birth','dob','driver date of birth'],
  licenseNumber:['driver license number','drivers license number','dl number','license number'],
  licenseState:['license state','driver license state','state licensed'],
  maritalStatus:['marital status'],gender:['gender'],email:['email address','email'],phone:['phone number'],
  zip:['zip','zip code','garaging zip','garaging zip code'],city:['city','garaging city'],
  state:['state','garaging state'],street:['garaging address','garaging street','garaging street address'],
  vehicleYear:['vehicle year','model year'],vehicleMake:['vehicle make'],vehicleModel:['vehicle model'],
  vehicleUse:['vehicle use'],ownership:['vehicle ownership'],vin:['vin','vehicle identification number'],
  annualMiles:['annual mileage','annual miles'],effectiveDate:['policy effective date','effective date'],
  commuteMiles:['one-way commute miles','one way commute miles','miles to work one way'],
  bodilyInjury:['bodily injury','bodily injury liability','bodily injury limits','bi'],
  uninsuredInjury:['uninsured motorist bodily injury','uninsured bodily injury','umbi'],
  propertyDamage:['property damage','property damage liability','pd'],
  comprehensive:['comprehensive','comprehensive deductible','other than collision deductible'],
  collision:['collision','collision deductible'],medicalPayments:['medical payments'],towing:['towing'],
  priorBodilyInjury:['prior bodily injury limits','current bodily injury limits'],
  priorCarrier:['prior carrier','current carrier'],priorExpiration:['prior policy expiration'],
  yearsInsured:['years continuously insured'],yearsLicensed:['years licensed']
};
const keys=new Map(Object.entries(labels).flatMap(([key,values])=>values.map(label=>[label,key] as const)));
type Box={selector:string;label:string;kind:string};
export function localQuoteMappings(boxes:Box[]) {
  const identified=boxes.flatMap(box=>{
    if(!['text','date','select','radio','pick'].includes(box.kind))return [];
    const label=box.label.toLowerCase().replace(/['’]/g,'').replace(/\s+/g,' ').replace(/[\s*:]+$/,'').trim();
    const key=keys.get(label);
    if(!key||!box.selector)return [];
    const format=box.kind==='text'&&['dateOfBirth','effectiveDate','priorExpiration'].includes(key)?1:0;
    return [{selector:box.selector,key,format}];
  });
  return identified.filter(answer=>identified.filter(other=>other.key===answer.key||other.selector===answer.selector).length===1);
}
