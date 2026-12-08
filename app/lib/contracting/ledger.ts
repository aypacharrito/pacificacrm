/**
 * Commission accounting core (planning-grade library, not yet wired to screens or payouts).
 * Money is integer minor units, rates are exact decimal strings, every transaction balances
 * per currency, posted history is never edited (corrections are linked reversals), and a
 * statement imported twice has one economic effect.
 */

export type Account = "carrier_receivable" | "cash" | "commission_income" | "producer_payable" | "reserve_liability" | "advance_receivable" | "disputed";
export type Entry = { account: Account; payee?: string; debit: number; credit: number; currency: string };
export type Transaction = { id: string; idempotencyKey: string; effectiveDate: string; source: string; memo: string; entries: Entry[]; reversalOf?: string };
export type Ledger = { transactions: Transaction[] };

const CURRENCY = /^[A-Z]{3}$/;
const B0 = BigInt(0), B1 = BigInt(1), B2 = BigInt(2), B10 = BigInt(10);

export class LedgerError extends Error { constructor(public code: string, message: string) { super(message); } }

/** Parses "0.70" into an exact fraction. Up to 8 decimal places; no floats anywhere. */
export function parseRate(rate: string) {
  if (!/^\d+(\.\d{1,8})?$/.test(rate)) throw new LedgerError("RATE_INVALID", `"${rate}" isn't an exact decimal rate.`);
  const [whole, frac = ""] = rate.split(".");
  return { num: BigInt(whole + frac), den: B10 ** BigInt(frac.length) };
}

/** amount × rate, rounded half-to-even to a whole minor unit. Works for negative amounts symmetrically. */
export function applyRate(amountMinor: number, rate: string): number {
  if (!Number.isSafeInteger(amountMinor)) throw new LedgerError("AMOUNT_INVALID", "Amounts must be whole minor units.");
  const { num, den } = parseRate(rate);
  const sign = amountMinor < 0 ? -B1 : B1;
  const product = BigInt(Math.abs(amountMinor)) * num;
  let q = product / den;
  const r = product % den;
  if (r * B2 > den || (r * B2 === den && q % B2 === B1)) q += B1;
  return Number(sign * q);
}

export function validateTransaction(tx: Transaction) {
  if (!tx.entries.length) throw new LedgerError("EMPTY", "A transaction needs entries.");
  const totals = new Map<string, bigint>();
  for (const e of tx.entries) {
    if (!CURRENCY.test(e.currency)) throw new LedgerError("CURRENCY_INVALID", `Unknown currency ${e.currency}.`);
    if (!Number.isSafeInteger(e.debit) || !Number.isSafeInteger(e.credit) || e.debit < 0 || e.credit < 0 || (e.debit > 0) === (e.credit > 0))
      throw new LedgerError("ENTRY_INVALID", "Each entry is a positive debit or a positive credit in whole minor units.");
    totals.set(e.currency, (totals.get(e.currency) ?? B0) + BigInt(e.debit) - BigInt(e.credit));
  }
  for (const [currency, net] of totals) if (net !== B0) throw new LedgerError("UNBALANCED", `Debits and credits don't balance in ${currency}.`);
}

/** Appends a transaction. Repeating the same idempotency key returns the original instead of posting twice. */
export function post(ledger: Ledger, tx: Transaction): { ledger: Ledger; transaction: Transaction; duplicate: boolean } {
  const existing = ledger.transactions.find(t => t.idempotencyKey === tx.idempotencyKey);
  if (existing) return { ledger, transaction: existing, duplicate: true };
  validateTransaction(tx);
  return { ledger: { transactions: [...ledger.transactions, tx] }, transaction: tx, duplicate: false };
}

export function reverse(ledger: Ledger, transactionId: string, effectiveDate: string, memo: string) {
  const original = ledger.transactions.find(t => t.id === transactionId);
  if (!original) throw new LedgerError("NOT_FOUND", "Transaction not found.");
  if (original.reversalOf) throw new LedgerError("REVERSAL_OF_REVERSAL", "Reverse the original transaction instead.");
  if (ledger.transactions.some(t => t.reversalOf === transactionId)) throw new LedgerError("ALREADY_REVERSED", "This transaction was already reversed.");
  return post(ledger, { id: `${transactionId}-rev`, idempotencyKey: `reverse:${transactionId}`, effectiveDate, source: original.source, memo, reversalOf: transactionId,
    entries: original.entries.map(e => ({ ...e, debit: e.credit, credit: e.debit })) });
}

export function balance(ledger: Ledger, account: Account, currency: string, payee?: string) {
  let net = 0;
  for (const t of ledger.transactions) for (const e of t.entries)
    if (e.account === account && e.currency === currency && (payee === undefined || e.payee === payee)) net += e.debit - e.credit;
  return net;
}

// ---- Allocation ------------------------------------------------------------------------

export type Schedule = {
  id: string; status: "draft" | "under_review" | "approved_for_signature" | "signed" | "effective" | "superseded" | "terminated";
  /** The denominator must be explicit. A percentage without its base is incomplete. */
  basis: "carrier_commission_received" | "eligible_premium";
  producer: string; producerRate: string;
  overrides: { payee: string; rate: string; model: "additive" | "spread"; parentRate?: string }[];
};
export type Allocation = { payee: string; amount: number; rule: string };

/** Splits a carrier commission line. The agency keeps the exact residual so allocations always sum to the source. */
export function allocate(amountMinor: number, schedule: Schedule, agency = "agency"): Allocation[] {
  if (schedule.status !== "effective") throw new LedgerError("SCHEDULE_NOT_EFFECTIVE", "Only a signed, effective schedule can allocate money.");
  if (schedule.basis !== "carrier_commission_received") throw new LedgerError("BASIS_UNSUPPORTED", "This calculator only handles schedules based on commission received.");
  const rates = [schedule.producerRate, ...schedule.overrides.map(o => o.model === "additive" ? o.rate : spread(o))];
  const sum = rates.reduce((acc, r) => { const { num, den } = parseRate(r); return acc + Number(num) / Number(den); }, 0);
  if (sum > 1 + 1e-12) throw new LedgerError("OVER_ALLOCATED", "Shares add up to more than the commission received; an approved funding basis is required.");
  const out: Allocation[] = [{ payee: schedule.producer, amount: applyRate(amountMinor, schedule.producerRate), rule: `${schedule.id}:producer` }];
  for (const o of schedule.overrides)
    out.push({ payee: o.payee, amount: applyRate(amountMinor, o.model === "additive" ? o.rate : spread(o)), rule: `${schedule.id}:${o.model}:${o.payee}` });
  out.push({ payee: agency, amount: amountMinor - out.reduce((a, x) => a + x.amount, 0), rule: `${schedule.id}:residual` });
  return out;
}
function spread(o: Schedule["overrides"][number]) {
  if (!o.parentRate) throw new LedgerError("SPREAD_INVALID", "A spread override needs the parent's rate on the same base.");
  const p = parseRate(o.parentRate), c = parseRate(o.rate);
  const den = p.den > c.den ? p.den : c.den;
  const diff = p.num * (den / p.den) - c.num * (den / c.den);
  if (diff < B0) throw new LedgerError("SPREAD_INVALID", "The parent's rate is below the producer's; the spread would be negative.");
  const s = diff.toString().padStart(den.toString().length, "0");
  const decimals = den.toString().length - 1;
  return decimals ? `${s.slice(0, -decimals) || "0"}.${s.slice(-decimals)}` : s;
}

/** A chargeback reverses the original allocations in proportion, never recovering more than was allocated. */
export function chargeback(original: Allocation[], originalAmount: number, chargebackAmount: number): Allocation[] {
  if (chargebackAmount <= 0 || chargebackAmount > Math.abs(originalAmount)) throw new LedgerError("CHARGEBACK_INVALID", "A chargeback can't exceed the original commission.");
  if (chargebackAmount === Math.abs(originalAmount)) return original.map(a => ({ ...a, amount: -a.amount, rule: `chargeback:${a.rule}` }));
  const out = original.slice(0, -1).map(a => ({ ...a, amount: -Number((BigInt(a.amount) * BigInt(chargebackAmount)) / BigInt(originalAmount)), rule: `chargeback:${a.rule}` }));
  const last = original[original.length - 1];
  out.push({ ...last, amount: -chargebackAmount - out.reduce((s, a) => s + a.amount, 0), rule: `chargeback:${last.rule}` });
  return out;
}

// ---- Statement import ------------------------------------------------------------------

export type StatementLine = { externalLineId: string; policyRef: string; transactionType: "new" | "renewal" | "chargeback" | "adjustment"; grossMinor: number; payMode: "agency_pay" | "direct_pay"; reversalOf?: string };
export type Statement = { carrierId: string; externalStatementId: string; period: string; fileSha256: string; currency: string; declaredTotalMinor: number; declaredRowCount: number; lines: StatementLine[] };
export type Batch = { id: string; statement: Statement; status: "control_mismatch" | "imported"; matched: string[]; unmatched: string[]; directPayInformational: string[] };
export type Book = { batches: Batch[]; ledger: Ledger; attributions: Record<string, { producer: string; scheduleId: string }> };

export function importStatement(book: Book, statement: Statement, effectiveDate: string): { book: Book; batch: Batch; duplicate: boolean } {
  const dup = book.batches.find(b => b.statement.fileSha256 === statement.fileSha256 || (b.statement.carrierId === statement.carrierId && b.statement.externalStatementId === statement.externalStatementId));
  if (dup) return { book, batch: dup, duplicate: true };
  if (!CURRENCY.test(statement.currency)) throw new LedgerError("CURRENCY_INVALID", "Unknown statement currency.");
  const id = `batch:${statement.carrierId}:${statement.externalStatementId}`;
  const total = statement.lines.reduce((s, l) => s + l.grossMinor, 0);
  if (total !== statement.declaredTotalMinor || statement.lines.length !== statement.declaredRowCount) {
    const batch: Batch = { id, statement, status: "control_mismatch", matched: [], unmatched: statement.lines.map(l => l.externalLineId), directPayInformational: [] };
    return { book: { ...book, batches: [...book.batches, batch] }, batch, duplicate: false };
  }
  let ledger = book.ledger;
  const matched: string[] = [], unmatched: string[] = [], direct: string[] = [];
  for (const line of statement.lines) {
    if (line.payMode === "direct_pay") { direct.push(line.externalLineId); continue; } // informational: no agency cash or payout
    if (!book.attributions[line.policyRef]) { unmatched.push(line.externalLineId); continue; }
    matched.push(line.externalLineId);
    const amount = Math.abs(line.grossMinor), positive = line.grossMinor >= 0;
    if (!amount) continue;
    ledger = post(ledger, { id: `${id}:${line.externalLineId}`, idempotencyKey: `line:${statement.carrierId}:${statement.externalStatementId}:${line.externalLineId}`,
      effectiveDate, source: id, memo: `${line.transactionType} ${line.policyRef}`, entries: [
        { account: "carrier_receivable", debit: positive ? amount : 0, credit: positive ? 0 : amount, currency: statement.currency },
        { account: "commission_income", debit: positive ? 0 : amount, credit: positive ? amount : 0, currency: statement.currency }] }).ledger;
  }
  const batch: Batch = { id, statement, status: "imported", matched, unmatched, directPayInformational: direct };
  return { book: { ...book, ledger, batches: [...book.batches, batch] }, batch, duplicate: false };
}
