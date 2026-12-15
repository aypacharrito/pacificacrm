import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import {
  defaults,
  estimate,
  validFigures,
  emptyBook,
  transition,
  requireFinanceAccess,
  fixtureDoc,
} from '../app/lib/finance.ts';
import { financeStore } from '../app/lib/finance-store.ts';
import { sidebarTabs, planLayoutChange, sidebarRequest } from '../app/lib/workspace-layout.ts';
const start = { action: 'new', person: 0, co: -1, car: 0, scenario: 0 };
const authorize = { action: 'authorize', kind: 'Soft', person: 0, confirm: true, purpose: 'auto-purchase' };
const soft = { action: 'inquire', kind: 'Soft', sources: [0, 1] };
const ready = { action: 'ready', lenders: [0, 1, 2] };
function demo(scenario = 0, co = -1) {
  let b = emptyBook(),
    n = 0,
    now = 123456789;
  function doIt(...steps) {
    for (const step of steps)
      b = transition(
        b,
        { id: b.deals[0]?.id, ...(typeof step === 'string' ? { action: step } : step) },
        now++,
        String(++n),
      );
  }
  doIt({ ...start, co, scenario });
  return { doIt, app: () => b.deals[0], day: () => (now += 86400000) };
}
test('admin, manager, unavailable industries, owner preferences and Cove', () => {
  const shown = (industry, admin = false, layout = {}) =>
    sidebarTabs(layout, undefined, industry, admin)
      .filter((t) => !t.hidden)
      .map((t) => t.label);
  for (const industry of ['legal', 'tax', 'insurance', 'financial-services', 'general', undefined]) {
    for (const name of ['Credit', 'Loans', 'Finance', 'Inventory', 'Funding'])
      assert.ok(!shown(industry).includes(name));
    assert.ok(shown(industry, true).includes('Finance'));
  }
  assert.deepEqual(shown('automotive').slice(0, 7), [
    'Customers',
    'Inventory',
    'Deals',
    'Credit',
    'Loans',
    'Documents',
    'Funding',
  ]);
  assert.ok(!shown('automotive', true).includes('Credit'));
  const hidden = planLayoutChange({}, sidebarRequest('hide loans', {}, 'automotive'), 'automotive').layout;
  assert.ok(!shown('automotive', false, hidden).includes('Loans'));
  const restored = planLayoutChange(
    hidden,
    sidebarRequest('add loans to my sidebar', hidden, 'automotive'),
    'automotive',
  ).layout;
  assert.ok(shown('automotive', false, restored).includes('Loans'));
  const a = { allowed: true, userId: 'A', accountUserId: 'A', role: 'owner' };
  assert.equal(requireFinanceAccess(a, 'A', true, 'general'), true);
  assert.equal(
    requireFinanceAccess({ ...a, role: 'manager', accountUserId: 'employee' }, 'A', false, 'automotive'),
    false,
  );
  assert.throws(() => requireFinanceAccess(a, 'B', true, 'automotive'));
  assert.throws(() => requireFinanceAccess(a, 'A', false, 'general'));
  assert.throws(() => requireFinanceAccess({ ...a, role: 'agent' }, 'A', false, 'automotive'));
  assert.throws(() => transition(emptyBook(), { action: 'partner', progress: {} }, 1, 'A', false, 4));
});
test('amortization, positive and negative equity, combined monthly obligations and invalid inputs', () => {
  const f = {
    ...defaults,
    price: 20000,
    down: 2000,
    trade: 3000,
    payoff: 4000,
    fees: 100,
    tax: 800,
    registration: 100,
    rate: 0,
    term: 50,
    value: 20000,
    income: 4000,
    coIncome: 1000,
    debt: 400,
    housingCost: 1000,
    coDebt: 200,
  };
  assert.deepEqual(estimate(f), { amount: 20000, payment: 400, total: 20000, ltv: 100, pti: 8, dti: 40 });
  assert.equal(estimate({ ...f, rate: 6, term: 60 }).payment, 386.66);
  for (const change of [
    { value: 0 },
    { term: -1 },
    { rate: Infinity },
    { income: 0 },
    { down: 50000 },
    { ssn: 'forbidden' },
    { tax: -0.5 },
  ])
    assert.equal(validFigures({ ...f, ...change }), false);
});
test('independent consent per person and type, duplicate protection and expiration', () => {
  const { doIt, app, day } = demo(0, 1);
  assert.throws(() => doIt(soft));
  doIt(authorize);
  assert.throws(() => doIt(soft));
  doIt({ ...authorize, person: 1 }, soft);
  assert.throws(() => doIt({ ...soft, sources: [1, 2] }), /Duplicate/);
  const hard = { ...soft, kind: 'Hard' };
  assert.throws(() => doIt({ ...hard, confirm: true }));
  doIt({ ...authorize, kind: 'Hard' }, { ...authorize, person: 1, kind: 'Hard' });
  assert.throws(() => doIt(hard));
  doIt({ ...hard, confirm: true }, ready);
  day();
  assert.throws(() => doIt('submit'), /expired/);
  doIt('edit');
  assert.throws(() => doIt(soft));
  assert.equal(app().inquiries.length, 2);
});
test('only the fixed test document and current terms can lead to funding', () => {
  const { doIt, app } = demo();
  doIt(authorize, soft, ready, 'submit');
  assert.throws(() => doIt('submit'));
  doIt('review', 'decision');
  assert.equal(app().offers.length, 3);
  assert.ok(app().offers[1].counter);
  assert.throws(() => doIt('approve'));
  assert.throws(() => doIt({ action: 'document', document: 'other' }));
  const qualify = [
    { action: 'choose', selected: 1 },
    { action: 'document', document: fixtureDoc },
    'approve',
    { action: 'sign', confirm: true },
  ];
  doIt(...qualify, 'revise');
  assert.throws(() => doIt('contract'));
  assert.equal(app().signed, false);
  doIt('decision', ...qualify, 'contract', 'package', 'fund', 'reconcile');
  assert.equal(app().stage, 'Reconciled');
  assert.throws(() => doIt('withdraw'));
  assert.throws(() => doIt('remove'));
});
test('withdrawal, negative decisions, freezes, errors, incomplete and expired offers fail closed', () => {
  for (const s of [2, 3, 4]) {
    const { doIt, app } = demo(s);
    doIt(authorize, soft);
    assert.throws(() => doIt(ready));
    assert.equal(app().stage, s === 4 ? 'Error' : 'Incomplete');
    if (s === 4) {
      doIt('resolve', soft, ready);
      assert.equal(app().stage, 'Ready to submit');
    }
  }
  const declined = demo(1);
  declined.doIt(authorize, soft, ready, 'submit', 'review', 'decision', 'notice');
  assert.equal(declined.app().stage, 'Declined');
  assert.equal(declined.app().offers.length, 0);
  const incomplete = demo(5);
  incomplete.doIt(authorize, soft, ready);
  assert.equal(incomplete.app().stage, 'Incomplete');
  incomplete.doIt('resolve', ready, 'submit', 'withdraw');
  assert.throws(() => incomplete.doIt('review'));
  const expired = demo();
  expired.doIt(authorize, soft, ready, 'submit', 'review', 'decision');
  for (let i = 0; i < 8; i++) expired.day();
  assert.throws(() => expired.doIt({ action: 'choose', selected: 0 }), /expired/);
});
test('encrypted tenant separation, CAS, tamper rejection and recovery from lost reply', async () => {
  const prior = process.env.WORKSPACE_ENCRYPTION_KEY;
  try {
    process.env.WORKSPACE_ENCRYPTION_KEY = randomBytes(32).toString('hex');
    const rows = new Map();
    let lose = false;
    const send = async ([op, ...args]) => {
      if (op === 'GET') return rows.get(args[0]) ?? null;
      assert.equal(op, 'EVAL');
      const [, count, key, old, next] = args;
      assert.equal(count, 1);
      if ((rows.get(key) || '') !== old) return 0;
      rows.set(key, next);
      if (lose) throw Error('response lost');
      return 1;
    };
    const open = (id = 'a') => financeStore(id, false, send);
    const first = await open();
    const stale = await open();
    const saved = await first.apply('0', start);
    await assert.rejects(stale.apply('0', start));
    assert.equal((await open('b')).read().deals.length, 0);
    const [key, value] = [...rows][0];
    assert.ok(value.startsWith('pfenc:v1:'));
    assert.ok(!value.includes('Draft'));
    rows.set(key.slice(0, -1) + 'b', value);
    await assert.rejects(open('b'));
    const cmd = { action: 'withdraw', id: saved.deals[0].id };
    lose = true;
    await assert.rejects((await open()).apply(saved.revision, cmd));
    lose = false;
    const fresh = await open();
    assert.equal(fresh.read().deals[0].stage, 'Withdrawn');
    await assert.rejects(fresh.apply(saved.revision, cmd));
    assert.equal(fresh.read().deals[0].log.length, 2);
  } finally {
    if (prior === undefined) delete process.env.WORKSPACE_ENCRYPTION_KEY;
    else process.env.WORKSPACE_ENCRYPTION_KEY = prior;
  }
});
