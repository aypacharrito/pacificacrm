import test from 'node:test';
import assert from 'node:assert/strict';
import {CARRIER_QUOTE_SCHEMA, carrierQuoteInstructions, carrierQuoteResultText, cleanCarrierQuote, limitsLine, remainingRuns, missingForQuote} from '../app/lib/cove-carrier-quote.ts';
import {emptyWorksheet} from '../app/lib/auto-worksheet.ts';

const carriers = [{id:'mercury', name:'Mercury'}, {id:'progressive', name:'Progressive'}];
const complete = {...emptyWorksheet, name:'Test Driver', dateOfBirth:'2000-01-15', street:'100 Test St', city:'Van Nuys', state:'CA', zip:'91405',
  licenseNumber:'a123 4567', licenseState:'ca', maritalStatus:'Single', gender:'Male', vehicle:'2020 Toyota Camry LE', vehicleUse:'Pleasure / commute',
  annualMiles:'12000', ownership:'Owned', priorCarrier:'Progressive', priorBodilyInjury:'$30,000 / $60,000', priorExpiration:'2026-12-31', yearsInsured:'3',
  bodilyInjury:'$100,000 / $300,000', propertyDamage:'$50,000', comprehensive:'$500', collision:'$500', uninsuredInjury:'$100,000 / $300,000',
  medicalPayments:'Not requested', towing:'Not requested', effectiveDate:'2026-12-20', points:'0'};

test('a complete quote for a carrier in the workspace is kept, cleaned', () => {
  const {quote, error} = cleanCarrierQuote({carrier:'mercury', fields:complete}, carriers);
  assert.equal(error, '');
  assert.equal(quote.carrier, 'mercury');
  assert.deepEqual([quote.fields.licenseNumber, quote.fields.licenseState], ['A1234567', 'CA']);
});

test('an unknown carrier, a bad value or a missing detail runs nothing and says why', () => {
  assert.equal(cleanCarrierQuote(null, carriers).quote, null);
  assert.match(cleanCarrierQuote({carrier:'geico', fields:complete}, carriers).error, /isn’t in your Quoter/);
  assert.match(cleanCarrierQuote({carrier:'mercury', fields:{...complete, dateOfBirth:'2099-01-01'}}, carriers).error, /date of birth/);
  assert.match(cleanCarrierQuote({carrier:'mercury', fields:{...complete, priorBodilyInjury:'$1 / $2'}}, carriers).error, /listed/);
  const missing = cleanCarrierQuote({carrier:'mercury', fields:{...complete, licenseNumber:'', vehicle:''}}, carriers);
  assert.equal(missing.quote, null);
  assert.match(missing.error, /driver’s license number/);
  assert.match(missing.error, /vehicle/);
  assert.deepEqual(missingForQuote({...complete, vehicle:'', vin:'4T1B11HK5KU123456'}), []);
});

test('the schema lists every worksheet field and the instructions forbid binding or inventing a premium', () => {
  assert.deepEqual(CARRIER_QUOTE_SCHEMA.properties.fields.required, Object.keys(emptyWorksheet).filter(key => key !== 'assumed'));
  const text = carrierQuoteInstructions(carriers);
  assert.match(text, /mercury \(Mercury\)/);
  assert.match(text, /never state a premium yourself/);
  assert.match(text, /never binds, pays, signs or submits/);
});

test('the result line shows the premium, or where the quote stopped', () => {
  const base = {carrier:'mercury', carrierName:'Mercury', client:'Test Driver'};
  assert.equal(carrierQuoteResultText({...base, ok:true, premiums:[{label:'6-month premium', amount:812.4}], message:''}),
    'Mercury displayed $812.40 (6-month premium). Verify the driver, vehicle, coverage, term and quote reference in the carrier tab before using this amount.');
  assert.match(carrierQuoteResultText({...base, ok:false, premiums:[], message:'Cove hasn’t learned this page yet.'}),
    /didn’t show a premium for Test Driver yet\. Cove hasn’t learned this page yet\. The quote is open in the Mercury tab/);
});

test('several carriers and limits: each run keeps the person and car and changes only its limits', () => {
  const {quote, error} = cleanCarrierQuote({carrier:'mercury', fields:complete, more:[
    {carrier:'', bodilyInjury:'$30,000 / $60,000', propertyDamage:'$15,000', comprehensive:'', collision:'', uninsuredInjury:''},
    {carrier:'progressive', bodilyInjury:'', propertyDamage:'', comprehensive:'', collision:'', uninsuredInjury:''},
    {carrier:'mercury', bodilyInjury:'', propertyDamage:'', comprehensive:'', collision:'', uninsuredInjury:''},
    {carrier:'geico', bodilyInjury:'', propertyDamage:'', comprehensive:'', collision:'', uninsuredInjury:''},
    {carrier:'mercury', bodilyInjury:'$1', propertyDamage:'', comprehensive:'', collision:'', uninsuredInjury:''}]}, carriers);
  assert.deepEqual(quote.more.map(run => [run.carrier, run.fields.bodilyInjury, run.fields.propertyDamage, run.fields.vehicle]), [
    ['mercury', '$30,000 / $60,000', '$15,000', complete.vehicle], ['progressive', complete.bodilyInjury, '$50,000', complete.vehicle]]);
  assert.match(error, /^2 of the other quotes/);
  assert.equal(limitsLine(quote.more[0].fields), 'BI 30,000/60,000 · PD 15,000 · Comp 500 · Coll 500 · UM 100,000/300,000');
  // A carrier that stopped keeps its page: only the other carriers go on.
  assert.deepEqual(remainingRuns(quote.more, {carrier:'mercury', ok:false}).map(run => run.carrier), ['progressive']);
  assert.equal(remainingRuns(quote.more, {carrier:'mercury', ok:true}).length, 2);
});

test('“every carrier” counts Alta once and leaves out life and collector cars', () => {
  const text = carrierQuoteInstructions(['mercury','national-general','farmers','bristol-west','hagerty','ethos'].map(id => ({id, name:id})));
  assert.match(text, /for auto means mercury, national-general, farmers\./);
});
