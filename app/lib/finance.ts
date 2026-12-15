// Synthetic records only. No transport, raw customer, document or provider response fields.
export const people = [
  'Alex Sample',
  'Riley Example',
  'Taylor Demo',
  'Jordan Fixture',
  'Sam Test',
  'Morgan Preview',
];
export const cars = [
  { name: '2021 BMW 330i', vin: 'WBA5R1C06MFK55877', price: 22400 },
  { name: '2003 Honda Accord', vin: '1HGCM82633A004352', price: 6200 },
  { name: '2015 Ford F-150', vin: '1FTEW1EG1FFA00001', price: 18450 },
];
export const bureaus = ['Experian', 'Equifax', 'TransUnion'];
export const scenarios = [
  'Compare offers',
  'Decline',
  'Frozen file',
  'Fraud alert',
  'Provider outage',
  'Incomplete',
] as const;
export const banks = ['Harbor demo', 'Summit demo', 'Orchard demo'];
export const flow = [
  'Draft',
  'Ready to submit',
  'Submitted',
  'Under review',
  'Conditional approval',
  'Approved',
  'Contracted',
  'Funding pending',
  'Funded',
  'Reconciled',
] as const;
export type Stage = (typeof flow)[number] | 'Declined' | 'Withdrawn' | 'Expired' | 'Incomplete' | 'Error';
export const profileOptions = {
  employment: ['Employed', 'Self-employed', 'Retired'],
  housing: ['Rent', 'Own', 'Other'],
};
export const defaults = {
  price: 22400,
  down: 2500,
  trade: 3000,
  payoff: 1200,
  tax: 1650,
  registration: 275,
  fees: 85,
  products: 0,
  value: 23000,
  term: 60,
  rate: 6.5,
  income: 5800,
  housingCost: 1350,
  debt: 460,
  coIncome: 0,
  coDebt: 0,
};
export type Figures = typeof defaults;
export const labels: Record<keyof Figures, string> = {
  price: 'Purchase price',
  down: 'Down payment',
  trade: 'Trade allowance',
  payoff: 'Trade payoff',
  tax: 'Taxes',
  registration: 'Registration',
  fees: 'Dealer fees',
  products: 'Optional products',
  value: 'Vehicle value',
  term: 'Months',
  rate: 'Annual rate (%)',
  income: 'Monthly gross income',
  housingCost: 'Monthly housing',
  debt: 'Other monthly debt',
  coIncome: 'Co-applicant income',
  coDebt: 'Co-applicant debt',
};
export const fields = Object.keys(defaults) as (keyof Figures)[];
const round = (v: number) => Math.round(v * 100) / 100;
export function estimate(f: Figures) {
  const amount = round(f.price + f.payoff + f.tax + f.registration + f.fees + f.products - f.down - f.trade);
  const r = f.rate / 1200;
  const payment = round(r === 0 ? amount / f.term : (amount * r) / -Math.expm1(-f.term * Math.log1p(r)));
  const gross = f.income + f.coIncome;
  return {
    amount,
    payment,
    total: round(payment * f.term),
    ltv: round((amount / f.value) * 100),
    pti: round((payment / gross) * 100),
    dti: round(((payment + f.housingCost + f.debt + f.coDebt) / gross) * 100),
  };
}
export function validFigures(f: Figures) {
  return (
    !!f &&
    Object.keys(f).length === fields.length &&
    fields.every((k) => Number.isFinite(f[k]) && f[k] >= 0 && f[k] <= 1000000 && round(f[k]) === f[k]) &&
    f.term >= 6 &&
    f.term <= 96 &&
    Number.isInteger(f.term) &&
    f.rate <= 40 &&
    f.price > 0 &&
    f.value > 0 &&
    f.income > 0 &&
    estimate(f).amount > 0
  );
}
export type Kind = 'Soft' | 'Hard';
export type Inquiry = {
  kind: Kind;
  sources: number[];
  time: number;
  result: 'Clear' | 'Frozen file' | 'Fraud alert';
};
export type Offer = { bank: number; term: number; rate: number; counter: boolean };
export type Deal = {
  id: string;
  person: number;
  co: number;
  car: number;
  figures: Figures;
  employment: number;
  housing: number;
  scenario: number;
  stage: Stage;
  consents: { kind: Kind; person: number; time: number }[];
  inquiries: Inquiry[];
  lenders: number[];
  offers: Offer[];
  selected: number;
  document: boolean;
  signed: boolean;
  expires: number;
  log: { event: string; time: number }[];
  notice: boolean;
};
export const milestones = [
  'Researched',
  'Contacted',
  'Awaiting response',
  'Access requested',
  'Terms received',
  'Testing requested',
  'Blocked',
];
export const nextSteps = [
  'Verify contact',
  'Check response',
  'Review terms',
  'Confirm costs',
  'Request test access',
  'Review certification',
  'Hold',
];
export type Progress = {
  index: number;
  status: number;
  next: number;
  followUp: string;
  setup: number | null;
  monthly: number | null;
  unit: number | null;
  time: number;
};
export type Book = { revision: string; deals: Deal[]; progress: Progress[] };
export function emptyBook(): Book {
  return { revision: '0', deals: [], progress: [] };
}
export const fixtureDoc =
  'PACIFICA TEST DOCUMENT\nSynthetic employment verification only. No personal information.\n';
export class FinanceError extends Error {}
function ensure(ok: unknown, message = 'Check the test application.'): asserts ok {
  if (!ok) throw new FinanceError(message);
}
function index(n: unknown, items: readonly unknown[]): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < items.length;
}
function choices(v: unknown, items: readonly unknown[]): v is number[] {
  return (
    Array.isArray(v) &&
    v.length > 0 &&
    v.length <= items.length &&
    v.every((i) => index(i, items)) &&
    new Set(v).size === v.length
  );
}
export const currentConsent = (d: Deal, k: Kind, now: number) =>
  [d.person, d.co]
    .filter((i) => i >= 0)
    .every((person) =>
      d.consents.some((c) => c.kind === k && c.person === person && c.time <= now && now - c.time < 86400000),
    );
export const clearInquiry = (d: Deal, now: number) =>
  d.inquiries.length > 0 &&
  d.inquiries.every((i) => i.result === 'Clear') &&
  d.inquiries.some((i) => now - i.time < 86400000 && currentConsent(d, i.kind, now));
export const editable = (d: Deal) => ['Draft', 'Incomplete', 'Error'].includes(d.stage);
export function requireFinanceAccess(
  a: { allowed: boolean; userId: string; accountUserId: string; role: string },
  workspace: string | null,
  platform: boolean,
  industry: string,
) {
  const admin = platform && a.accountUserId === a.userId && a.role === 'owner';
  ensure(
    a.allowed &&
      a.userId &&
      a.accountUserId &&
      workspace === a.userId &&
      (admin ||
        (industry === 'automotive' &&
          ((a.role === 'owner' && a.userId === a.accountUserId) || a.role === 'manager'))),
    'Finance access denied.',
  );
  return admin;
}
// One deterministic adapter per fictional lender. Never infer eligibility from an applicant's attributes.
export function simulateDecision(lenders: number[], term: number): Offer[] {
  return lenders.map((bank) => ({
    bank,
    rate: [6.25, 5.9, 7.1][bank],
    term: bank === 1 ? (term === 48 ? 60 : 48) : term,
    counter: bank === 1,
  }));
}
export type Command = {
  action: string;
  id?: string;
  person?: number;
  co?: number;
  car?: number;
  scenario?: number;
  figures?: Figures;
  employment?: number;
  housing?: number;
  kind?: Kind;
  purpose?: string;
  confirm?: boolean;
  sources?: number[];
  lenders?: number[];
  selected?: number;
  document?: string;
  progress?: Progress;
};
export function transition(
  previous: Book,
  c: Command,
  now: number,
  revision: string,
  admin = false,
  partners = 0,
): Book {
  const book = structuredClone(previous);
  book.revision = revision;
  ensure(c && typeof c.action === 'string');
  if (c.action === 'partner') {
    const p = c.progress;
    ensure(
      admin &&
        p &&
        Number.isInteger(p.index) &&
        p.index >= 0 &&
        p.index < partners &&
        index(p.status, milestones) &&
        index(p.next, nextSteps),
    );
    ensure(
      typeof p.followUp === 'string' &&
        (p.followUp === '' ||
          (/^20\d\d-\d\d-\d\d$/.test(p.followUp) && Number.isFinite(Date.parse(p.followUp)))),
    );
    ensure(
      [p.setup, p.monthly, p.unit].every(
        (n) =>
          n === null ||
          (typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 10000000 && round(n) === n),
      ),
    );
    book.progress.unshift({
      index: p.index,
      status: p.status,
      next: p.next,
      followUp: p.followUp,
      setup: p.setup,
      monthly: p.monthly,
      unit: p.unit,
      time: now,
    });
    return book;
  }
  if (c.action === 'new') {
    ensure(
      index(c.person, people) &&
        index(c.car, cars) &&
        index(c.scenario, scenarios) &&
        (c.co === -1 || (index(c.co, people) && c.co !== c.person)),
    );
    ensure(book.deals.length < 100, 'The test workspace is full. Remove a finished test case.');
    const price = cars[c.car].price;
    book.deals.unshift({
      id: revision,
      person: c.person,
      co: c.co,
      car: c.car,
      scenario: c.scenario,
      stage: 'Draft',
      figures: { ...defaults, price, value: price + 600, coIncome: c.co === -1 ? 0 : 3200 },
      employment: 0,
      housing: 0,
      lenders: [],
      inquiries: [],
      consents: [],
      offers: [],
      selected: -1,
      document: false,
      signed: false,
      expires: 0,
      notice: false,
      log: [{ event: 'Test application created', time: now }],
    });
    return book;
  }
  const d = book.deals.find((item) => item.id === c.id);
  ensure(d, 'Select a test application.');
  const at = (...stages: Stage[]) =>
    ensure(stages.includes(d.stage), 'Status changed. Refresh before continuing.');
  let event = c.action;
  const test = scenarios[d.scenario];
  if (
    ['Conditional approval', 'Approved'].includes(d.stage) &&
    now >= d.expires &&
    c.action !== 'expire' &&
    c.action !== 'withdraw'
  )
    throw new FinanceError('Offer expired. Mark it expired first.');
  switch (c.action) {
    case 'save': {
      ensure(
        editable(d) &&
          c.figures &&
          validFigures(c.figures) &&
          index(c.employment, profileOptions.employment) &&
          index(c.housing, profileOptions.housing),
        'Check amounts, income, rate and term.',
      );
      ensure(d.co !== -1 || (!c.figures.coIncome && !c.figures.coDebt));
      d.figures = { ...c.figures };
      d.employment = c.employment;
      d.housing = c.housing;
      event = 'Application details saved';
      break;
    }
    case 'authorize': {
      ensure(
        editable(d) &&
          (c.kind === 'Soft' || c.kind === 'Hard') &&
          c.purpose === 'auto-purchase' &&
          c.confirm === true &&
          index(c.person, people) &&
          (c.person === d.person || c.person === d.co),
        'Confirm purpose and individual authorization.',
      );
      d.consents = d.consents.filter((a) => a.kind !== c.kind || a.person !== c.person);
      d.consents.push({ kind: c.kind, person: c.person, time: now });
      event = c.kind + ' · ' + people[c.person] + ' authorized a simulated auto purchase inquiry · v1';
      break;
    }
    case 'inquire': {
      ensure(
        editable(d) &&
          choices(c.sources, bureaus) &&
          (c.kind === 'Soft' || c.kind === 'Hard') &&
          currentConsent(d, c.kind, now),
        'Each applicant needs current authorization for this inquiry type.',
      );
      ensure(!d.inquiries.some((i) => i.result !== 'Clear'), 'Provider review is required.');
      ensure(c.kind !== 'Hard' || c.confirm === true, 'Confirm the hard inquiry separately.');
      const ids = [d.person, d.co].filter((i) => i >= 0);
      const sources = c.sources;
      ensure(
        !book.deals.some(
          (other) =>
            ids.some((i) => i === other.person || i === other.co) &&
            other.inquiries.some(
              (i) =>
                i.kind === c.kind && now - i.time < 86400000 && i.sources.some((s) => sources.includes(s)),
            ),
        ),
        'Duplicate inquiry blocked for 24 hours.',
      );
      if (test === 'Provider outage') {
        d.stage = 'Error';
        event = 'Test provider unavailable · no inquiry';
        break;
      }
      const result = test === 'Frozen file' || test === 'Fraud alert' ? test : 'Clear';
      d.inquiries.push({ kind: c.kind, sources, time: now, result });
      d.stage = result === 'Clear' ? 'Draft' : 'Incomplete';
      event = c.kind + ' · ' + sources.map((s) => bureaus[s]).join(', ') + ' · ' + result;
      break;
    }
    case 'resolve':
      at('Error', 'Incomplete');
      ensure(test === 'Provider outage' || test === 'Incomplete');
      d.scenario = 0;
      d.stage = 'Draft';
      event = 'Test service or missing information restored';
      break;
    case 'ready':
      at('Draft');
      ensure(
        clearInquiry(d, now) && choices(c.lenders, banks),
        'Complete an authorized test inquiry and select a lender.',
      );
      d.lenders = c.lenders;
      d.stage = test === 'Incomplete' ? 'Incomplete' : 'Ready to submit';
      event = d.stage;
      break;
    case 'edit':
      at('Ready to submit');
      d.stage = 'Draft';
      event = 'Returned for edits';
      break;
    case 'submit':
      at('Ready to submit');
      ensure(clearInquiry(d, now), 'Authorization expired. Return to draft and renew.');
      d.stage = 'Submitted';
      event = 'Submitted to simulator';
      break;
    case 'review':
      at('Submitted');
      d.stage = 'Under review';
      event = d.stage;
      break;
    case 'decision':
      at('Under review');
      if (test === 'Decline') {
        d.stage = 'Declined';
        event = 'Simulated decline · review notices';
        break;
      }
      d.offers = simulateDecision(d.lenders, d.figures.term);
      d.expires = now + 7 * 86400000;
      d.stage = 'Conditional approval';
      event = 'Simulated offers received · income proof requested';
      break;
    case 'choose':
      at('Conditional approval');
      ensure(index(c.selected, d.offers));
      d.selected = c.selected;
      event = 'Selected ' + banks[d.offers[c.selected].bank];
      break;
    case 'document':
      at('Conditional approval');
      ensure(c.document === fixtureDoc && !d.document, 'Only the supplied synthetic document is accepted.');
      d.document = true;
      event = 'Customer submitted sample income proof';
      break;
    case 'approve':
      at('Conditional approval');
      ensure(d.selected >= 0 && d.document, 'Select terms and check the document first.');
      d.stage = 'Approved';
      event = 'Simulator cleared income condition';
      break;
    case 'revise':
      at('Approved', 'Conditional approval');
      d.stage = 'Under review';
      d.offers = [];
      d.selected = -1;
      d.document = false;
      d.signed = false;
      event = 'Decision replaced · prior terms and signatures void';
      break;
    case 'sign':
      at('Approved');
      ensure(c.confirm === true && !d.signed);
      d.signed = true;
      event = 'Test signature recorded';
      break;
    case 'contract':
      at('Approved');
      ensure(d.signed && d.document && d.offers[d.selected], 'A current signed test offer is required.');
      d.stage = 'Contracted';
      event = 'Simulated contract complete';
      break;
    case 'package':
      at('Contracted');
      d.stage = 'Funding pending';
      event = 'Test package submitted';
      break;
    case 'fund':
      at('Funding pending');
      d.stage = 'Funded';
      event = 'Mock funding received';
      break;
    case 'reconcile':
      at('Funded');
      d.stage = 'Reconciled';
      event = 'Mock funding reconciled';
      break;
    case 'notice':
      at('Declined');
      ensure(!d.notice);
      d.notice = true;
      event = 'Notice review recorded · nothing sent';
      break;
    case 'expire':
      at('Ready to submit', 'Submitted', 'Under review', 'Conditional approval', 'Approved');
      d.stage = 'Expired';
      event = 'Test case expired';
      break;
    case 'withdraw':
      at(
        'Draft',
        'Error',
        'Incomplete',
        'Ready to submit',
        'Submitted',
        'Under review',
        'Conditional approval',
        'Approved',
      );
      d.stage = 'Withdrawn';
      event = 'Test case withdrawn';
      break;
    case 'remove':
      at('Withdrawn', 'Expired', 'Reconciled', 'Declined');
      ensure(
        !d.inquiries.some((i) => now - i.time < 86400000),
        'Wait for the 24-hour duplicate protection window.',
      );
      book.deals = book.deals.filter((item) => item.id !== d.id);
      return book;
    default:
      throw new FinanceError('Unsupported simulator action.');
  }
  ensure(d.log.length < 300, 'Start another test case.');
  d.log.push({ event, time: now });
  return book;
}
