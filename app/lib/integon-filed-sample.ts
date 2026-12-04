// California filing 24-1139, GMMX-134127116, physical PDF page 288.
// These are the exhibit's historical sample inputs, independent of the later replacement manual.
export const sampleCoverages = [
  {name:'Bodily injury', driver:1051, years:980, safety:-30, base:25390, vehicle:1150, year:1000, limit:1583, miles:1500, frequency:1004, severity:1029, filed:573},
  {name:'Property damage', driver:1011, years:1100, safety:-20, base:21917, vehicle:1150, year:1000, limit:1280, miles:1500, frequency:1063, severity:1038, filed:466},
  {name:'Medical payments', driver:938, years:1183, safety:-20, base:4457, vehicle:1090, year:1000, limit:2550, miles:1450, frequency:1010, severity:1065, filed:168},
  {name:'Uninsured / underinsured BI', driver:972, years:1170, safety:-20, base:5337, vehicle:1100, year:1000, limit:1450, miles:1450, frequency:1020, severity:1000, filed:112},
  {name:'Comprehensive', driver:1084, years:950, safety:-40, base:16384, vehicle:740, year:1320, limit:1246, miles:1410, frequency:770, severity:960, filed:164},
  {name:'Collision', driver:1103, years:980, safety:-50, base:78547, vehicle:980, year:1355, limit:968, miles:1463, frequency:879, severity:1030, filed:1102},
] as const;

// Carry four decimal places through each printed line. Inputs above are integer
// thousandths, except base premium (cents) and the final comparison (dollars).
export function replayIntegonSample() {
  const rows = sampleCoverages.map(row=>{
    let amount = Math.round(row.driver * row.years / 100) + row.safety * 10;
    amount = Math.round(amount * 800 / 1000); // Good driver. Other sample discounts have factor 1.
    amount = Math.round(amount * row.base / 100);
    for (const factor of [row.vehicle, row.year, row.limit, row.miles, row.frequency, row.severity]) {
      amount = Math.round(amount * factor / 1000);
    }
    return {name:row.name, calculated:Math.floor(amount / 10000), filed:row.filed};
  });
  const premium = rows.reduce((total,row)=>total+row.calculated,0);
  const fee = 50;
  return {rows,premium,fee,total:premium+fee,matches:rows.every(row=>row.calculated===row.filed) && premium+fee===2635};
}
