import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {newWorksheet} from '../app/lib/auto-worksheet.ts';
import {sourceVehicles,linkedDriver,attachVehicle} from '../app/lib/quote-source.ts';
import {localQuoteMappings} from '../app/lib/quote-field-lookup.ts';
import {cleanMappings,recipeFor,fillPlan} from '../desktop/quote-planning.mjs';
const record={id:99,name:'Example Policyholder',licenseNumber:'DEMO123',vin:'A'.repeat(17),vehicle:'2019 Test One',importedFields:{
  'vehicles[1].vin':'B'.repeat(17),'vehicles[1].year':'2020','vehicles[1].makeModel':'BMW 330i',
  'drivers[1].firstName':'Example','drivers[1].lastName':'Driver','drivers[1].licenseNumber':'TEST123','drivers[1].licenseState':'CA',
  'drivers[1].dateOfBirth':'1990-11-11'
}};
const applicant={...newWorksheet(),name:'Example Driver',contactId:30,annualMiles:'2000',vehicleUse:'Business',ownership:'Owned',bodyType:'old',licenseNumber:'TEST123'};
test('declaration vehicles retain their own year, model and VIN even when the same make appears several times',()=>{
  const importedFields={'Vehicle 3':'2021 BMW X3','Vehicle 2 VIN':'B'.repeat(17),'Vehicle 1':'2018 BMW 530i',
    'Vehicle 1 VIN':'A'.repeat(17),'Vehicle 2':'2019 Test One','Vehicle 3 VIN':'C'.repeat(17),
    'Vehicle 4':'2023 BMW 330i','Vehicle 4 VIN':'D'.repeat(17),'Listed drivers':'Example Driver; Test Person'};
  const source={id:51,name:'Test Policyholder',vin:'A'.repeat(17),importedFields};
  const cars=sourceVehicles(source);
  assert.deepEqual(cars.map(c=>c.vehicle),['2018 BMW 530i','2019 Test One','2021 BMW X3','2023 BMW 330i']);
  assert.equal(cars[2].modelYear,'2021');
  assert.equal(attachVehicle(applicant,cars[2]).vin,'C'.repeat(17));
  assert.equal(linkedDriver(source,{...applicant,licenseNumber:''}),null);
});
test('a second car from an imported household record leaves the applicant and source intact',()=>{
  const before=JSON.stringify(record);
  const cars=sourceVehicles(record);
  assert.equal(cars.length,2);
  const selected=attachVehicle(applicant,cars.find(c=>c.number===2));
  assert.equal(selected.vehicle,'2020 BMW 330i');
  assert.equal(selected.vin,'B'.repeat(17));
  assert.deepEqual([selected.name,selected.contactId,selected.licenseNumber],[applicant.name,30,'TEST123']);
  assert.deepEqual([selected.ownership,selected.vehicleUse,selected.annualMiles,selected.bodyType],['','','','']);
  assert.equal(JSON.stringify(record),before);
  assert.equal(sourceVehicles({name:'test',id:2,vin:'short'}).length,0);
});
test('linked driver requires an exact unique full name and compatible identifying data',()=>{
  assert.deepEqual(linkedDriver(record,{...applicant,licenseNumber:''}),{licenseNumber:'TEST123',licenseState:'CA',dateOfBirth:'1990-11-11'});
  for(const changes of [{name:'Example'},{name:'Other Driver'},{licenseNumber:'TEST999'},{dateOfBirth:'1990-11-12'},{licenseState:'FL'}])
    assert.equal(linkedDriver(record,{...applicant,...changes}),null);
  assert.equal(linkedDriver({...record,name:applicant.name},applicant),null);
  assert.equal(linkedDriver({...record,importedFields:{}},applicant),null);
});
test('local mapping skips duplicate labels and never uses a private field as another value',()=>{
  const labels=['Driver License Number *','SSN','Occupation','Date of birth','VIN','VIN','Uninsured bodily injury','BI','Collision deductible','Comprehensive deductible','license expiration','Last Name and SSN'];
  const boxes=labels.map((label,i)=>({selector:'#f'+i,label,page:'example.invalid',kind:'text'}));
  const map=localQuoteMappings(boxes);
  assert.deepEqual(map.map(item=>item.key),['licenseNumber','dateOfBirth','uninsuredInjury','bodilyInjury','collision','comprehensive']);
  const steps=cleanMappings(map,boxes);
  const plan=fillPlan(recipeFor([{carrier:'test',steps,at:'1'}],'test'),'example.invalid',{...applicant,dateOfBirth:'1990-11-11',collision:'$500',comprehensive:'$250'});
  assert.deepEqual(plan.fields.map(f=>f.value),['TEST123','11/11/1990','$500','$250']);
  assert.doesNotMatch(JSON.stringify(steps),/TEST123|1990/);
  const source=readFileSync(new URL('../app/components/CarrierWorkspace.tsx',import.meta.url),'utf8');
  // Labels nobody recognizes go to the field mapper as labels only, never with the client's details.
  const request=source.slice(source.indexOf("fetch('/api/ai/quote-fields'")).split('\n')[0];
  assert.match(request,/body:JSON\.stringify\(\{carrier:active,fields:rest\}\)/);
  assert.doesNotMatch(request,/draft|client|run\b/);
});

import {vehicleSourceRequest} from '../app/lib/client-navigation.ts';
test('a local vehicle command opens only a unique active source without including its contents',()=>{
  const lead={...record,clientStatus:'active'};
  assert.deepEqual(vehicleSourceRequest('Use the BMW from Clients / Sample Policyholder',[{...lead,name:'Sample Policyholder'}]),{kind:'open',id:99});
  assert.equal(vehicleSourceRequest('quote my BMW under Example Policyholder',[lead,{...lead,id:100}]).kind,'review');
  assert.equal(vehicleSourceRequest('use the car from Example Policyholder',[{...lead,deletedAt:'2026-01-01'}]).kind,'review');
  assert.equal(vehicleSourceRequest('open client Example Policyholder',[lead]),null);
  assert.equal(vehicleSourceRequest('show auto leads from Facebook',[lead]),null);
  assert.equal(vehicleSourceRequest('use the BMW from Clients / Nobody Here',[lead]).kind,'review');
});
