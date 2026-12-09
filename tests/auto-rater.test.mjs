import test from 'node:test';
import assert from 'node:assert/strict';
import {rateWorksheet,bodyTypeFrom,RateError} from '../app/lib/auto-rater.ts';
import {newWorksheet,worksheetFields} from '../app/lib/auto-worksheet.ts';
import * as T from '../app/lib/rate-books/coast-national-ca-tables.ts';

const fields={...newWorksheet(),name:'Test',street:'14520 Vanowen St',city:'Van Nuys',state:'CA',zip:'91405',
  maritalStatus:'Single',yearsLicensed:'10',points:'0',modelYear:'2021',bodyType:'Sedan',annualMiles:'9001',
  vehicleUse:'Pleasure / commute',term:'6 months',bodilyInjury:'$30,000 / $60,000',propertyDamage:'$15,000',
  comprehensive:'$500',collision:'$500',uninsuredInjury:'Not requested',medicalPayments:'Not requested',towing:'Not requested'};

test('rate book tables were read completely from the filed manual',()=>{
  assert.equal(Object.keys(T.driverClass).length,142); // M0-M70, S0-S70
  assert.equal(T.zipBands.split(';').length,2179);
  assert.deepEqual(T.driverClass.S10,[1.173,1.201,1.148,1.156,1.169,1.158,1.117]);
  assert.ok(T.zipBands.includes(';91405tnsttnsktnnrsk;')); // p. 234: 91405 → 20 14 19 20 20 14 19 11 20 14 14 18 19 11
  assert.equal(T.mileage.length,40);
});

test('bodily injury follows the manual’s order of calculation exactly',()=>{
  const q=rateWorksheet(worksheetFields(fields));
  // Safety record = points(0) + clean aging rows - 3; driver class = S10 + safety - 1 (p. 226).
  const safety=0.934+0.995+0.999+1.006-3, driver=1.173+safety-1;
  // ZIP 91405 BI bands: frequency 20, severity 14 (p. 234); 9001 miles = band 16; liability symbol 11 (estimate).
  const bi=286.793*1.5*0.894*0.992*1.175*1.061*1.157*1.561*1.120*driver*0.999*1*1*1*0.911*1.019*1.004*0.5;
  assert.equal(q.lines.find(l=>l.key==='bodilyInjury').premium,Math.round(bi));
  assert.equal(q.termMonths,6);assert.equal(q.goodDriver,true);assert.equal(q.policyFee,18.08);
  assert.equal(q.total,q.premium+18.08);
  assert.ok(q.notes.some(n=>/symbols are estimated/.test(n)));
});

test('choices the program does not write are flagged, not guessed',()=>{
  const q=rateWorksheet(worksheetFields({...fields,bodilyInjury:'$500,000 / $500,000',comprehensive:'$100'}));
  assert.equal(q.lines.find(l=>l.key==='bodilyInjury').premium,null);
  assert.match(q.lines.find(l=>l.key==='comprehensive').note,/Not offered/);
});

test('missing details, unknown ZIPs and other states are explained',()=>{
  assert.throws(()=>rateWorksheet(worksheetFields({...fields,yearsLicensed:'',modelYear:''})),/years licensed, model year/);
  assert.throws(()=>rateWorksheet(worksheetFields({...fields,zip:'10001'})),RateError);
  assert.throws(()=>rateWorksheet(worksheetFields({...fields,state:'NV'})),/California only/);
  const risky=rateWorksheet(worksheetFields({...fields,points:'3'}));
  assert.equal(risky.goodDriver,false);assert.equal(risky.policyFee,22.6);
  assert.ok(risky.total>rateWorksheet(worksheetFields(fields)).total);
});

test('worksheet keeps the address and rating details; VIN body classes map to rate book types',()=>{
  const saved=worksheetFields(fields);
  assert.equal(saved.street,'14520 Vanowen St');assert.equal(saved.city,'Van Nuys');assert.equal(saved.state,'CA');
  assert.throws(()=>worksheetFields({...fields,state:'Cal'}),/two-letter/);
  assert.throws(()=>worksheetFields({...fields,points:'1'}),/listed/);
  assert.equal(bodyTypeFrom('Sedan/Saloon'),'Sedan');assert.equal(bodyTypeFrom('Sport Utility Vehicle (SUV)/Multi-Purpose Vehicle (MPV)'),'SUV');
  assert.equal(bodyTypeFrom('Pickup'),'Truck');assert.equal(bodyTypeFrom('Coupe'),'Coupe');assert.equal(bodyTypeFrom('Minivan'),'Van');
});

test('license number and date of birth are kept; a contact fills the address and license',()=>{
  const saved=worksheetFields({...fields,licenseNumber:'d4821937',dateOfBirth:'1990-04-02'});
  assert.equal(saved.licenseNumber,'D4821937');assert.equal(saved.dateOfBirth,'1990-04-02');
  assert.throws(()=>worksheetFields({...fields,dateOfBirth:'2999-01-01'}),/date of birth/);
  assert.throws(()=>worksheetFields({...fields,licenseNumber:'D-48'}),/license number/);
  const fromContact=newWorksheet({id:1,name:'Ana',address:'221 E Walnut St',city:'Pasadena',state:'ca',zip:'91101',licenseNumber:'d4821937',dateOfBirth:'1990-04-02'});
  assert.deepEqual([fromContact.street,fromContact.city,fromContact.state,fromContact.zip,fromContact.licenseNumber,fromContact.dateOfBirth],['221 E Walnut St','Pasadena','CA','91101','D4821937','1990-04-02']);
  assert.equal(newWorksheet({id:2,name:'B',city:'Imported'}).city,'');
});
