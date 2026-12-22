import test from 'node:test';
import assert from 'node:assert/strict';
import {newWorksheet, worksheetFields} from '../app/lib/auto-worksheet.ts';
import {assumedLine, confirmedFields, editField, withStartingValues, yearsSinceLicensed} from '../app/lib/quote-defaults.ts';
import {CARRIER_QUOTE_SCHEMA, carrierQuoteInstructions} from '../app/lib/cove-carrier-quote.ts';

const today = new Date(2026, 11, 22);

test('years licensed counts from the 17th birthday', () => {
  assert.equal(yearsSinceLicensed('2004-12-22', today), '5');
  assert.equal(yearsSinceLicensed('2004-12-23', today), '4');
  assert.equal(yearsSinceLicensed('2012-01-01', today), '');
  assert.equal(yearsSinceLicensed('', today), '');
});

test('starting values fill blanks only, and stay marked until someone answers', () => {
  let fields = withStartingValues({...newWorksheet(), name:'Example Driver', maritalStatus:'Married'}, today);
  assert.deepEqual([fields.maritalStatus, fields.annualMiles, fields.commuteMiles, fields.assumed], ['Married', '9001', '3', 'commuteMiles,annualMiles']);
  fields = editField(fields, 'dateOfBirth', '2000-01-05', today);
  assert.deepEqual([fields.yearsLicensed, fields.assumed], ['9', 'yearsLicensed,commuteMiles,annualMiles']);
  fields = editField(fields, 'annualMiles', '14000', today);
  assert.equal(fields.assumed, 'yearsLicensed,commuteMiles');
  assert.equal(assumedLine(fields), 'licensed at 17 (9 years), 3 miles each way to work');
  assert.deepEqual(worksheetFields(fields).assumed, fields.assumed);
  assert.throws(() => worksheetFields({...fields, assumed:'points'}));
  const sent = confirmedFields(fields);
  assert.deepEqual([sent.yearsLicensed, sent.commuteMiles, sent.annualMiles, sent.maritalStatus, sent.assumed], ['', '', '14000', 'Married', '']);
  fields = editField(fields, 'yearsLicensed', '2', today);
  assert.equal(editField(fields, 'dateOfBirth', '1990-01-05', today).yearsLicensed, '2');
});

test('tickets and prior insurance are never assumed, and Cove asks before using a starting value', () => {
  const fields = withStartingValues(newWorksheet(), today);
  assert.deepEqual([fields.points, fields.priorBodilyInjury, fields.yearsInsured, fields.ownership], ['', '', '', '']);
  assert.ok(!('assumed' in CARRIER_QUOTE_SCHEMA.properties.fields.properties));
  assert.match(carrierQuoteInstructions([]), /only after the user confirms them for this client/);
});
