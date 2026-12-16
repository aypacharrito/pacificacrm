import test from 'node:test';
import assert from 'node:assert/strict';
import { assignmentDefaults, estimateAssignment } from '../app/lib/assignment.ts';

const sample = { buyer: '$306,750.01', seller: '300000', costs: '1750.01', target: '5000' };

test('assignment uses integer cents and derives the buyer total needed for target', () => {
  assert.deepEqual(estimateAssignment(sample), {
    buyer: 30_675_001,
    seller: 30_000_000,
    costs: 175_001,
    target: 500_000,
    gross: 675_001,
    net: 500_000,
    requiredBuyer: 30_675_001,
    difference: 0,
  });
  const higherTarget = estimateAssignment({ ...sample, target: '10000' });
  assert.equal(higherTarget.requiredBuyer, 31_175_001);
  assert.equal(higherTarget.difference, -500_000);
});

test('unknown prices and costs remain unknown with independent results where possible', () => {
  assert.deepEqual(estimateAssignment(assignmentDefaults), {
    buyer: null, seller: null, costs: null, target: 500_000,
    gross: null, net: null, requiredBuyer: null, difference: null,
  });
  const withoutBuyer = estimateAssignment({ ...sample, buyer: '' });
  assert.equal(withoutBuyer.net, null);
  assert.equal(withoutBuyer.requiredBuyer, 30_675_001);
  const withoutCosts = estimateAssignment({ ...sample, costs: '' });
  assert.equal(withoutCosts.gross, 675_001);
  assert.equal(withoutCosts.net, null);
  assert.equal(withoutCosts.requiredBuyer, null);
  const withoutTarget = estimateAssignment({ ...sample, target: '' });
  assert.equal(withoutTarget.net, 500_000);
  assert.equal(withoutTarget.requiredBuyer, null);
  assert.equal(withoutTarget.difference, null);
});

test('negative net and break-even display exact arithmetic with explicit zero costs and target', () => {
  const breakEven = { buyer: '10.00', seller: '9.99', costs: '0.01', target: '0' };
  assert.equal(estimateAssignment(breakEven).net, 0);
  assert.equal(estimateAssignment(breakEven).requiredBuyer, 1000);
  assert.equal(estimateAssignment({ ...breakEven, buyer: '9.99' }).net, -1);
  const loss = estimateAssignment({ buyer: '9.00', seller: '10.00', costs: '0', target: '0' });
  assert.equal(loss.gross, -100);
  assert.equal(loss.net, -100);
  assert.equal(loss.difference, -100);
});

test('negative and malformed amounts and zero prices fail validation', () => {
  for (const invalid of ['-1', 'Infinity', '10e2', '20abc', '1,00', '1.231', '1000000001', '0']) {
    assert.equal(estimateAssignment({ ...sample, buyer: invalid }).net, null, invalid);
    assert.equal(estimateAssignment({ ...sample, seller: invalid }).requiredBuyer, null, invalid);
  }
  assert.equal(estimateAssignment({ ...sample, costs: '-1' }).net, null);
  assert.equal(estimateAssignment({ ...sample, target: '-1' }).difference, null);
});
