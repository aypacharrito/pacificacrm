import test from 'node:test';
import assert from 'node:assert/strict';
import {newWorksheet, worksheetFields} from '../app/lib/auto-worksheet.ts';
import {automaticFields, withPriorInsurance} from '../app/lib/quote-automatic.ts';
import {missingForQuote} from '../app/lib/cove-carrier-quote.ts';
import {rateWorksheet} from '../app/lib/auto-rater.ts';

const today = new Date(2026, 11, 23);
const base = {...newWorksheet(), name:'Example Driver', state:'CA', zip:'91405', maritalStatus:'Single', yearsLicensed:'10', points:'0',
  modelYear:'2019', bodyType:'Sedan', annualMiles:'9001', vehicleUse:'Pleasure / commute', term:'6 months', bodilyInjury:'$30,000 / $60,000',
  propertyDamage:'$15,000', comprehensive:'$500', collision:'$500', uninsuredInjury:'$30,000 / $60,000', medicalPayments:'$1,000', towing:'$75'};
const total = change => rateWorksheet(worksheetFields({...base, ...change})).total;

test('the Quoter fills dates, term, model year and a California license state by itself', () => {
  const fields = automaticFields({...newWorksheet(), vehicle:'2021 BMW 330i', state:'CA', licenseNumber:'A0000000'}, today);
  assert.deepEqual([fields.effectiveDate, fields.term, fields.modelYear, fields.licenseState], ['2026-12-23', '6 months', '2021', 'CA']);
  assert.equal(automaticFields({...fields, effectiveDate:'2026-12-01'}, today).effectiveDate, '2026-12-23');
  assert.equal(automaticFields({...fields, effectiveDate:'2027-01-04', term:'12 months'}, today).effectiveDate, '2027-01-04');
  assert.equal(automaticFields({...newWorksheet(), state:'CA', licenseNumber:'12345678'}, today).licenseState, '');
});

test('facts about the client are never filled in', () => {
  const fields = automaticFields(newWorksheet(), today);
  for (const key of ['points','priorBodilyInjury','vehicleUse','ownership','annualMiles','dateOfBirth','gender']) assert.equal(fields[key], '');
  const missing = missingForQuote(fields).join();
  assert.match(missing, /current insurance limits/); assert.doesNotMatch(missing, /start date/);
});

test('no prior insurance answers the rest of that section, and changing it asks again', () => {
  const none = withPriorInsurance({...newWorksheet(), priorBodilyInjury:'No prior insurance', priorExpiration:'2026-01-01'});
  assert.deepEqual([none.priorCarrier, none.priorExpiration, none.yearsInsured], ['None', '', '0']);
  const insured = withPriorInsurance({...none, priorBodilyInjury:'$30,000 / $60,000'});
  assert.deepEqual([insured.priorCarrier, insured.yearsInsured], ['', '']);
});

test('every rating box changes the rate book price', () => {
  const price = total({});
  const changes = {zip:'93001', maritalStatus:'Married', yearsLicensed:'4', points:'3', modelYear:'2010', bodyType:'SUV', annualMiles:'18000',
    vehicleUse:'Business', term:'12 months', bodilyInjury:'$100,000 / $300,000', propertyDamage:'$50,000', comprehensive:'$1,000', collision:'$1,000',
    uninsuredInjury:'$50,000 / $100,000', medicalPayments:'$5,000', towing:'$50', liabilitySymbol:'5', physicalDamageSymbol:'20'};
  for (const [key, value] of Object.entries(changes)) assert.notEqual(total({[key]:value}), price, key);
  // Carrier paperwork the filed manual has no factor for.
  for (const [key, value] of Object.entries({commuteMiles:'20', gender:'Female', ownership:'Leased', priorBodilyInjury:'No prior insurance', email:'a@example.test'}))
    assert.equal(total({[key]:value}), price, key);
});

test('a price from blank answers says what it assumed', () => {
  const notes = rateWorksheet(worksheetFields({...base, points:'', vehicleUse:''})).notes.join(' ');
  assert.match(notes, /no tickets/); assert.match(notes, /pleasure \/ commute/);
});
