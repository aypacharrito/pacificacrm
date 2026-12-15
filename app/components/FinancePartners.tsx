'use client';
import { useState } from 'react';
import { estimate, milestones, nextSteps, type Book, type Command, type Progress } from '../lib/finance';
export type Source = {
  name: string;
  group: string;
  url: string;
  finding: string;
  gap: string;
  category: string;
  reviewed: string;
  features: string[];
};
type Props = { section: string; book: Book; directory: Source[]; send: (c: Command) => void };
const checks = [
  [
    'Credit reports',
    'Dealer purpose, individual authorization, provider approval and restricted report display',
  ],
  ['Loan applications', 'Dealer enrollment, written lender routing permission and decision verification'],
  ['Identity and fraud', 'Identity assurance, freeze escalation and manual review'],
  ['Income and employment', 'Separate provider consent and minimum necessary response'],
  ['Contracts and signatures', 'Approved forms, electronic delivery consent, vault and assignment'],
  ['Funding', 'Verified settlement messages, reconciliation and reversal handling'],
];
const controls = [
  ['Dealer isolation', 'Authenticated account, industry and role checks. Tenant-bound encrypted records.'],
  ['Credit', 'Simulator only. No real personal identifiers, credentials or reports accepted.'],
  ['Decisions', 'No live adapters. All offers are fixed test scenarios. No decision is binding.'],
  ['Documents', 'Only the supplied synthetic text is accepted. No real file storage or transmission.'],
  [
    'Review required',
    'Counsel, licensing, dealer authorization, MFA, independent audit, incident response, retention and security sign-off remain open.',
  ],
];
function ProgressEditor({ index, book, send }: { index: number; book: Book; send: Props['send'] }) {
  const events = book.progress.filter((p) => p.index === index);
  const [form, set] = useState<Progress>(
    events[0] || { index, status: 0, next: 0, followUp: '', setup: null, monthly: null, unit: null, time: 0 },
  );
  return (
    <>
      <h3>Partnership log</h3>
      <p>Manual business records only. A log entry never grants provider access or sends a message.</p>
      <div className="pf-grid">
        <label>
          Status
          <select value={form.status} onChange={(e) => set({ ...form, status: Number(e.target.value) })}>
            {milestones.map((s, i) => (
              <option value={i} key={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label>
          Next step
          <select value={form.next} onChange={(e) => set({ ...form, next: Number(e.target.value) })}>
            {nextSteps.map((s, i) => (
              <option value={i} key={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label>
          Follow-up
          <input
            type="date"
            value={form.followUp}
            onChange={(e) => set({ ...form, followUp: e.target.value })}
          />
        </label>
        {(['setup', 'monthly', 'unit'] as const).map((k) => (
          <label key={k}>
            Quoted {k} fee ($)
            <input
              type="number"
              min="0"
              step="0.01"
              placeholder="Unknown"
              value={form[k] ?? ''}
              onChange={(e) => set({ ...form, [k]: e.target.value === '' ? null : e.target.valueAsNumber })}
            />
          </label>
        ))}
      </div>
      <button className="pf-main" onClick={() => send({ action: 'partner', progress: form })}>
        Record update
      </button>
      {events.map((e) => (
        <div key={e.time} className="pf-line">
          <span>
            {milestones[e.status]} · {nextSteps[e.next]} {e.followUp}
          </span>
          <small>{new Date(e.time).toLocaleDateString()}</small>
        </div>
      ))}
    </>
  );
}
export default function FinancePartners({ section, book, directory, send }: Props) {
  const [search, query] = useState(''),
    [active, choose] = useState(-1);
  if (section === 'Reports')
    return (
      <article>
        <h2>Test portfolio</h2>
        <p>
          {book.deals.length} applications · {book.deals.reduce((a, d) => a + d.inquiries.length, 0)}{' '}
          simulated inquiries · No live charges
        </p>
        {Array.from(new Set(book.deals.map((d) => d.stage))).map((s) => {
          const list = book.deals.filter((d) => d.stage === s);
          return (
            <div className="pf-line" key={s}>
              <b>
                {s} · {list.length}
              </b>
              <span>
                {list
                  .reduce((a, d) => a + estimate(d.figures).amount, 0)
                  .toLocaleString('en-US', { style: 'currency', currency: 'USD' })}
              </span>
            </div>
          );
        })}
      </article>
    );
  if (section === 'Settings')
    return (
      <article>
        <h2>Test environment</h2>
        <p>
          Real data collection and live transactions are disabled. The simulator uses your workspace’s
          encrypted store. Test records and manual research updates expire after 30 days without a change.
          Keep authoritative partner correspondence in the business mailbox.
        </p>
        <h3>Access</h3>
        <p>
          Only the platform owner sees this directory. Dealership owners and managers see their own test
          deals. An owner can ask Cove to hide or restore a dealership tab.
        </p>
      </article>
    );
  if (section === 'Integrations' || section === 'Compliance')
    return (
      <article>
        <h2>{section === 'Compliance' ? 'Release checks' : 'Connection requirements'}</h2>
        <p>Live access blocked · no credentials connected</p>
        {(section === 'Compliance' ? controls : checks).map(([title, detail]) => (
          <div key={title}>
            <h3>{title}</h3>
            <p>{detail}</p>
          </div>
        ))}
        {section === 'Integrations' && (
          <>
            <h3>Sample VIN lookup</h3>
            <p>
              Inventory uses Pacifica’s existing NHTSA lookup on request. No applicant information is
              included.
            </p>
          </>
        )}
      </article>
    );
  const group = section === 'Lenders' ? 'lenders' : section === 'Credit Bureaus' ? 'bureaus' : '';
  const filtered = directory
    .map((r, i) => ({ ...r, i }))
    .filter(
      (r) =>
        (!group || r.group === group) &&
        (group !== 'bureaus' || /^(Experian|Equifax|TransUnion)/.test(r.name)) &&
        [r.name, r.category, r.finding, ...r.features].join(' ').toLowerCase().includes(search.toLowerCase()),
    );
  const selected = filtered.find((r) => r.i === active) || filtered[0];
  return (
    <div className="pf-split pf-directory">
      <article>
        <h2>{section}</h2>
        <input
          aria-label="Search directory"
          type="search"
          placeholder="Search organizations and capabilities"
          value={search}
          onChange={(e) => query(e.target.value)}
        />
        <p>{filtered.length} research entries · select a source</p>
        <div className="pf-list">
          {filtered.map((r) => {
            const saved = book.progress.find((p) => p.index === r.i);
            return (
              <button
                key={r.i}
                className="pf-case"
                aria-pressed={r.i === selected?.i}
                onClick={() => choose(r.i)}
              >
                <span>
                  <b>{r.name}</b>
                  <small>
                    {r.category} {saved ? ' · ' + milestones[saved.status] : ''}
                  </small>
                </span>
              </button>
            );
          })}
        </div>
      </article>
      {selected && (
        <article>
          <h2>{selected.name}</h2>
          <p>{selected.finding}</p>
          <a href={selected.url} target="_blank" rel="noreferrer">
            Source · {selected.reviewed}
          </a>
          <h3>Open questions</h3>
          <p>{selected.gap}</p>
          <p>
            Confirm dealer eligibility, state coverage, direct access, sandbox, costs and timing in writing.
            Listing does not imply a partnership.
          </p>
          <ProgressEditor key={selected.i} index={selected.i} book={book} send={send} />
        </article>
      )}
    </div>
  );
}
