// node --import tsx scripts/quote-practice-rate.mjs
// Run Pacifica's own rate book on synthetic inputs only. Keep this server-side.
import {rateWorksheet} from '../app/lib/auto-rater.ts';
import {newWorksheet,worksheetFields} from '../app/lib/auto-worksheet.ts';
import {scenarios} from '../app/lib/quote-practice.ts';
import {practiceDefaults,studyYears} from '../app/lib/quote-study.ts';

const fixed={...newWorksheet(),name:'Example Driver',state:'CA',zip:'90012',...practiceDefaults,
  yearsLicensed:studyYears[0],medicalPayments:'Not requested',towing:'Not requested'};
const rows=scenarios.map(({name,limits})=>{
  const result=rateWorksheet(worksheetFields({...fixed,...limits}));
  const {rateBook,termMonths,total,notes}=result;
  if(!Number.isFinite(total)||total<=0||termMonths!==6||result.lines.some(x=>x.premium===null))throw new Error('Unverified local result');
  return {name,limits,rateBook:rateBook.carrier,termMonths,total,notes};
});
console.log(JSON.stringify({stage:'Synthetic Pacifica rate book estimates only',realPeople:0,liveQuotes:0,
  assumptions:{state:fixed.state,zip:fixed.zip,vehicle:fixed.vehicle,bodyType:fixed.bodyType,annualMiles:fixed.annualMiles,
    yearsLicensed:fixed.yearsLicensed,maritalStatus:fixed.maritalStatus,points:fixed.points,use:fixed.vehicleUse,
    term:fixed.term,medicalPayments:fixed.medicalPayments,towing:fixed.towing,vehicleSymbols:'Estimated'},
  rows},null,2));
