import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {addVotes, cityForZip, emptyVotes, isLicense, readLicense} from '../app/lib/license-reader.ts';
import {applyLicense, licenseScan} from '../app/lib/license-scan.ts';
import {newWorksheet} from '../app/lib/auto-worksheet.ts';
import {parseAamvaBarcode} from '../app/lib/local-document-parser.ts';

// A made-up card. The misreads are the kinds a real photo gives.
const cities = JSON.parse(readFileSync(new URL('../public/zip-cities/us.json', import.meta.url), 'utf8'));
const today = new Date('2026-12-23T00:00:00Z');
const reads = [
  ['California', 'DRIVER LICENSE', 'pL Y1234567', 'exp 04/17/2030', 'por04/17/1986', 'LN SAMPLETON', 'FN MARISOL JUNE |', '12750 ORANGE GROVEST', 'PASADEMA, CA 91107', 'SEX F', 'HAIR BRN EYES GRN', 'DD 03/02/202512345/AAFD/30 03/02/2025'],
  ['DRIVER LICENSE', 'DL Y1234567', '04/17/2030', 'DOB 04/17/198', 'W SAMPLETON', '"Fv MARISOL JUNE', '12750 ORANGE GROVE 87 a', 'PASADENA, CA 91107', 'SEX: F'],
  ['DL', 'EXP', 'DOB 04/17/1988', 'SAMPLETON', 'MARISOL JUNE', '12760 ORANGE GROVE ST', 'V CA 91107', "HGT 5'-04 WGT 130 Ib"],
];
function votes(extra = []) { const all = emptyVotes(); for (const read of [...reads, ...extra]) addVotes(all, read); return all; }

test('the value most reads agree on wins, and a split birthday is marked to check', () => {
  const all = votes();
  assert.ok(isLicense(all));
  const {extraction, unsure} = readLicense(all, cities, today);
  assert.deepEqual([extraction.fullName, extraction.address, extraction.city, extraction.state, extraction.zip, extraction.licenseNumber, extraction.licenseExpiration],
    ['Marisol June Sampleton', '12750 Orange Grove St', 'Pasadena', 'CA', '91107', 'Y1234567', '2030-04-17']);
  assert.ok(unsure.includes('dateOfBirth'));
  assert.ok(!unsure.includes('licenseNumber'));
  const settled = votes(); settled.date.push('DOB 04/17/1988', 'DOB 04/17/1988');
  const clear = readLicense(settled, cities, today);
  assert.equal(clear.extraction.dateOfBirth, '1988-04-17');
  assert.ok(!clear.unsure.includes('dateOfBirth'));
});

test('issue and expiration dates are never the birthday, and an under-21 card settles the year', () => {
  const all = emptyVotes();
  addVotes(all, ['California', 'DRIVER LICENSE', 'EXP 05/09/2028', 'ISS 06/01/2024', '05/09/2008', '05/09/2006', '05/09/2008', 'AGE 21 IN 2027']);
  assert.equal(readLicense(all, null, today).extraction.dateOfBirth, '2006-05-09');
  const none = emptyVotes();
  addVotes(none, ['California', 'DRIVER LICENSE', 'EXP 05/09/2028', 'ISS 06/01/2024', '13/45/1990']);
  assert.equal(readLicense(none, null, today).extraction.dateOfBirth, '');
});

test('the ZIP corrects a near miss, fills an unread city and leaves a different name alone', () => {
  assert.equal(cityForZip('PASADEMA', 'CA', '91107', cities), 'Pasadena');
  assert.equal(cityForZip('', 'CA', '91107', cities), 'Pasadena');
  assert.equal(cityForZip('N HOLLYWOOD', 'CA', '91605', cities), 'N Hollywood');
  assert.equal(cityForZip('PASADEMA', 'CA', '91107', null), 'Pasadema');
});

test('a policy page is not taken for a license', () => {
  const all = emptyVotes();
  addVotes(all, ['Auto Policy Declarations', 'Policy Number AB123', 'DOB 01/02/1990', 'EXP 01/02/2028']);
  assert.equal(isLicense(all), false);
});

test('the Quoter gets every value on the card, and blanks never erase what is there', () => {
  const {extraction, unsure} = readLicense(votes(), cities, today);
  const scan = licenseScan(extraction, unsure);
  const fields = applyLicense({...newWorksheet(), email:'example@example.com', city:'Old'}, {...scan.values, dateOfBirth:'1988-04-17', city:''});
  assert.deepEqual([fields.name, fields.street, fields.city, fields.state, fields.zip, fields.licenseNumber, fields.licenseState, fields.gender, fields.dateOfBirth],
    ['Marisol June Sampleton', '12750 Orange Grove St', 'Old', 'CA', '91107', 'Y1234567', 'CA', 'Female', '1988-04-17']);
  assert.ok(Number(fields.yearsLicensed) >= 21);
  assert.equal(fields.assumed, 'yearsLicensed');
  const barcode = licenseScan(parseAamvaBarcode('@\nDCSDOE\nDACJANE\nDAG123 MAIN ST\nDAIPASADENA\nDAJCA\nDAK911070000\nDAQD1234567\nDBB01021990\nDBC2'));
  assert.deepEqual([barcode.values.gender, barcode.values.zip, barcode.check], ['Female', '91107', []]);
});
