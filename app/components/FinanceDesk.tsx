'use client';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  transition,
  people,
  cars,
  scenarios,
  banks,
  bureaus,
  flow,
  estimate,
  fields,
  labels,
  validFigures,
  editable,
  currentConsent,
  fixtureDoc,
  profileOptions,
  type Deal,
  type Book,
  type Command,
  type Kind,
  type Figures,
} from '../lib/finance';
import FinancePartners, { type Source } from './FinancePartners';

const sections = [
  'Overview',
  'Credit',
  'Loans',
  'Applications',
  'Lenders',
  'Credit Bureaus',
  'Partnerships',
  'Outreach',
  'Integrations',
  'Documents',
  'Funding',
  'Compliance',
  'Reports',
  'Settings',
  'Testing',
];
const dealer = ['Applications', 'Inventory', 'Credit', 'Loans', 'Documents', 'Funding'];
const usd = (v: number) => v.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const date = (v: number) => new Date(v).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
const toggle = (a: number[], n: number) => (a.includes(n) ? a.filter((i) => i !== n) : [...a, n]);
type Submit = (c: Command, section?: string) => void;
type Panel = { d: Deal; send: Submit; go: (title: string) => void };

function Select({
  label,
  value,
  options,
  onChange,
  empty,
}: {
  label: string;
  value: number;
  options: readonly string[];
  onChange: (i: number) => void;
  empty?: string;
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {empty && <option value={-1}>{empty}</option>}
        {options.map((name, i) => (
          <option key={i} value={i}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}
function Checks({
  items,
  values,
  change,
}: {
  items: string[];
  values: number[];
  change: (v: number[]) => void;
}) {
  return (
    <div className="pf-row">
      {items.map((name, i) => (
        <label className="pf-check" key={name}>
          <input type="checkbox" checked={values.includes(i)} onChange={() => change(toggle(values, i))} />
          {name}
        </label>
      ))}
    </div>
  );
}
function NewCase({ send, car = 0 }: { send: Submit; car?: number }) {
  const [person, pick] = useState(0),
    [co, joint] = useState(-1),
    [vehicle, select] = useState(car),
    [scenario, test] = useState(0);
  return (
    <article>
      <h2>New test application</h2>
      <p>Choose sample records. Real customer details stay out of this simulator.</p>
      <div className="pf-grid">
        <Select label="Applicant" value={person} options={people} onChange={pick} />
        <Select
          label="Co-applicant"
          value={co}
          options={people}
          onChange={joint}
          empty="Individual application"
        />
        <Select label="Vehicle" value={vehicle} options={cars.map((c) => c.name)} onChange={select} />
        <Select label="Test scenario" value={scenario} options={scenarios} onChange={test} />
      </div>
      {co === person ? (
        <p role="alert">Choose two different applicants.</p>
      ) : (
        <button
          className="pf-main"
          onClick={() => send({ action: 'new', person, co, car: vehicle, scenario }, 'Credit')}
        >
          Create application
        </button>
      )}
    </article>
  );
}
function Inquiry({ d, send, go }: Panel) {
  const [kind, choose] = useState<Kind>('Soft'),
    [sources, set] = useState([0]),
    [confirmed, confirm] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  // The response can arrive between clock ticks. Respect the latest server event immediately.
  const allowed = currentConsent(d, kind, Math.max(now, d.log[d.log.length - 1].time));
  return (
    <>
      <article>
        <h2>Credit authorization</h2>
        <p>
          Vehicle financing only. Each applicant authorizes one inquiry type for 24 hours in this exercise.
        </p>
        <div className="pf-row">
          {(['Soft', 'Hard'] as const).map((k) => (
            <button
              key={k}
              aria-pressed={kind === k}
              onClick={() => {
                choose(k);
                confirm(false);
              }}
            >
              {k} inquiry
            </button>
          ))}
        </div>
        <p>
          {kind === 'Soft'
            ? 'Prequalification only. A soft check does not affect a credit score.'
            : 'A real hard inquiry may affect credit. Separate authorization and confirmation are required.'}
        </p>
        {editable(d) && (
          <>
            {[d.person, d.co]
              .filter((i) => i >= 0)
              .map((person) => {
                const authorized = d.consents.some(
                  (a) => a.kind === kind && a.person === person && now - a.time < 86400000,
                );
                return (
                  <div key={person} className="pf-line">
                    <b>{people[person]}</b>
                    {authorized ? (
                      'Authorized'
                    ) : (
                      <button
                        onClick={() =>
                          send({ action: 'authorize', kind, person, purpose: 'auto-purchase', confirm: true })
                        }
                      >
                        Authorize test {kind.toLowerCase()} inquiry
                      </button>
                    )}
                  </div>
                );
              })}
            <h3>Simulated sources</h3>
            <Checks items={bureaus} values={sources} change={set} />
            {kind === 'Hard' && (
              <label className="pf-check">
                <input type="checkbox" checked={confirmed} onChange={(e) => confirm(e.target.checked)} />
                Confirm a separate simulated hard inquiry
              </label>
            )}
            <button
              className="pf-main"
              disabled={
                d.inquiries.some((i) => i.result !== 'Clear') ||
                !allowed ||
                !sources.length ||
                (kind === 'Hard' && !confirmed)
              }
              onClick={() => {
                send({ action: 'inquire', kind, sources, confirm: confirmed });
                confirm(false);
              }}
            >
              Run simulated {kind.toLowerCase()} inquiry
            </button>
          </>
        )}
        {d.stage === 'Error' && <p role="alert">Service unavailable. No inquiry was placed.</p>}
        {d.stage === 'Error' && (
          <button onClick={() => send({ action: 'resolve' })}>Restore test service</button>
        )}
      </article>
      <article>
        <h2>Inquiry history</h2>
        {!d.inquiries.length && <p>No inquiries on this application.</p>}
        {d.inquiries.map((q, i) => (
          <div key={i}>
            <h3>
              {q.kind} · {q.sources.map((s) => bureaus[s]).join(', ')}
            </h3>
            <p>{date(q.time)}</p>
            {q.result === 'Clear' ? (
              <>
                <strong>Sample score 712</strong>
                <p>
                  Identity matched in simulation. {q.kind === 'Soft' ? 'Prequalification complete. ' : ''}No
                  lender decision.
                </p>
              </>
            ) : (
              <p role="alert">{q.result} · Stop and verify with the provider. No report available.</p>
            )}
          </div>
        ))}
        <button onClick={() => go('Loans')}>Open loan worksheet</button>
      </article>
    </>
  );
}
function FiguresPanel({ f }: { f: Figures }) {
  const s = estimate(f);
  return (
    <aside aria-live="polite" className="pf-estimate">
      <span>Estimated monthly payment</span>
      {validFigures(f) ? (
        <>
          <strong>{usd(s.payment)}</strong>
          {Object.entries({
            'Amount financed': usd(s.amount),
            'Total payments': usd(s.total),
            'Loan to value': s.ltv + '%',
            'Payment to income': s.pti + '%',
            'Debt to income': s.dti + '%',
          }).map(([k, v]) => (
            <div className="pf-line" key={k}>
              <span>{k}</span>
              <b>{v}</b>
            </div>
          ))}
          <p>Fixed rate, equal monthly payments. DTI includes housing and this payment. Estimates only.</p>
        </>
      ) : (
        <p>Check income, value and amount financed. Use 6–96 months and 0–40% interest.</p>
      )}
    </aside>
  );
}
function Worksheet({ d, send, go, customer = false }: Panel & { customer?: boolean }) {
  const [f, change] = useState(d.figures),
    [employment, job] = useState(d.employment),
    [housing, home] = useState(d.housing),
    [lenders, set] = useState(d.lenders.length ? d.lenders : [0, 1]);
  const dirty =
    fields.some((k) => d.figures[k] !== f[k]) || employment !== d.employment || housing !== d.housing;
  return (
    <>
      <article>
        <h2>{customer ? 'Application details' : 'Structure the deal'}</h2>
        <div className="pf-grid">
          <Select label="Employment" options={profileOptions.employment} value={employment} onChange={job} />
          <Select label="Housing" options={profileOptions.housing} value={housing} onChange={home} />
          {fields
            .filter(
              (k) =>
                (d.co !== -1 || !k.startsWith('co')) &&
                (!customer || ['income', 'housingCost', 'debt', 'coIncome', 'coDebt'].includes(k)),
            )
            .map((k) => (
              <label key={k}>
                {labels[k]}
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step={k === 'term' ? 1 : 0.01}
                  value={Number.isFinite(f[k]) ? f[k] : ''}
                  onChange={(e) => change({ ...f, [k]: e.target.valueAsNumber })}
                />
              </label>
            ))}
        </div>
        <button
          disabled={!validFigures(f)}
          onClick={() =>
            send({ action: 'save', figures: f, employment, housing }, customer ? 'Credit' : undefined)
          }
        >
          {customer ? 'Save and continue' : 'Save worksheet'}
        </button>
        {!customer && (
          <>
            <h3>Simulated lenders</h3>
            <Checks items={banks} values={lenders} change={set} />
            {d.stage === 'Incomplete' && d.inquiries.some((i) => i.result !== 'Clear') ? (
              <p>
                Stop for provider review. Withdraw this test and start another scenario with a different
                applicant.
              </p>
            ) : dirty ? (
              <p>Save these changes before submitting.</p>
            ) : !d.inquiries.some((i) => i.result === 'Clear') ? (
              <button onClick={() => go('Credit')}>Complete credit check</button>
            ) : d.stage === 'Draft' ? (
              <button
                className="pf-main"
                disabled={!lenders.length}
                onClick={() => send({ action: 'ready', lenders })}
              >
                Mark ready to submit
              </button>
            ) : (
              <button onClick={() => send({ action: 'resolve' })}>
                Restore test service or missing details
              </button>
            )}
          </>
        )}
      </article>
      <FiguresPanel f={f} />
    </>
  );
}
function Documents({ d, send, go }: Panel) {
  const [error, set] = useState('');
  return (
    <article>
      <h2>Test documents</h2>
      <p>Only the exact sample file below is accepted. Never choose a real document.</p>
      {d.document ? (
        <p>Sample employment verification received.</p>
      ) : d.stage !== 'Conditional approval' ? (
        <p>There are no open document requests.</p>
      ) : (
        <>
          <h3>Income proof requested</h3>
          <a
            download="pacifica-sample.txt"
            href={'data:text/plain;charset=utf-8,' + encodeURIComponent(fixtureDoc)}
          >
            Download sample file
          </a>
          <label>
            Submit the sample file
            <input
              type="file"
              accept=".txt"
              onChange={async (e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = '';
                if (!file) return;
                if (
                  file.name !== 'pacifica-sample.txt' ||
                  file.size !== fixtureDoc.length ||
                  (await file.text()) !== fixtureDoc
                ) {
                  set('Choose the unmodified Pacifica sample. Nothing uploaded.');
                  return;
                }
                set('');
                send({ action: 'document', document: fixtureDoc });
              }}
            />
          </label>
          {error && <p role="alert">{error}</p>}
        </>
      )}
      <button onClick={() => go('Loans')}>Review terms</button>
    </article>
  );
}
function Decisions({ d, send, go }: Panel) {
  const action = (key: string, title: string, enabled = true) => (
    <button
      className="pf-main"
      disabled={!enabled}
      onClick={() => send({ action: key, confirm: key === 'sign' })}
    >
      {title}
    </button>
  );
  const selected = d.offers[d.selected];
  return (
    <article>
      <h2>{d.stage} · simulation</h2>
      {d.lenders.length > 0 && <p>{d.lenders.map((i) => banks[i]).join(' · ')}</p>}
      {d.stage === 'Ready to submit' && (
        <div className="pf-row">
          {action('submit', 'Submit to simulator')}
          <button onClick={() => send({ action: 'edit' })}>Return to draft</button>
        </div>
      )}
      {d.stage === 'Submitted' && action('review', 'Start simulated review')}
      {d.stage === 'Under review' && action('decision', 'Receive simulated decisions')}
      {d.stage === 'Declined' && (
        <>
          <p>
            Test reason · simulated collateral policy. Assign the responsible creditor to review reasons,
            notices, evidence and deadlines. Nothing was sent.
          </p>
          {d.notice ? 'Review recorded' : action('notice', 'Record test notice review')}
        </>
      )}
      {d.stage === 'Conditional approval' && (
        <>
          <p>Compare the test offers. Each requires sample income proof. Expires {date(d.expires)}.</p>
          <div className="pf-grid">
            {d.offers.map((o, i) => {
              const m = estimate({ ...d.figures, term: o.term, rate: o.rate });
              return (
                <section className="pf-offer" key={o.bank}>
                  <b>{banks[o.bank]}</b>
                  <p>
                    {o.counter ? 'Counteroffer' : 'Conditional'} · {o.term} months at {o.rate}%
                  </p>
                  <strong>{usd(m.payment)} / mo</strong>
                  <p>{usd(m.total)} total</p>
                  <button
                    aria-pressed={i === d.selected}
                    onClick={() => send({ action: 'choose', selected: i })}
                  >
                    {i === d.selected ? 'Selected' : 'Select offer'}
                  </button>
                </section>
              );
            })}
          </div>
          {d.document ? (
            action('approve', 'Simulate clearance of conditions', !!selected)
          ) : (
            <button onClick={() => go('Documents')}>Provide test document</button>
          )}
        </>
      )}
      {selected && !['Withdrawn', 'Expired'].includes(d.stage) && (
        <>
          <h3>{banks[selected.bank]} · test terms</h3>
          <p>
            {usd(estimate(d.figures).amount)} financed at {selected.rate}% for {selected.term} months ·{' '}
            {usd(estimate({ ...d.figures, ...selected }).payment)} monthly.
          </p>
        </>
      )}
      {d.stage === 'Approved' && (
        <>
          <p>Test agreement only. No legal signature or obligation.</p>
          {d.signed
            ? action('contract', 'Complete test contract')
            : action('sign', 'Simulate customer signature')}
        </>
      )}
      {d.stage === 'Contracted' && action('package', 'Submit test funding package')}
      {d.stage === 'Funding pending' && action('fund', 'Simulate receipt of funds')}
      {d.stage === 'Funded' && action('reconcile', 'Reconcile mock deposit')}
      {d.stage === 'Reconciled' && (
        <p>Test deposit reconciled against the selected contract. No funds moved.</p>
      )}
      {editable(d) && <button onClick={() => go('Loans')}>Open worksheet</button>}
    </article>
  );
}
function Trail({ d, send }: Panel) {
  return (
    <article>
      <h2>Activity</h2>
      {d.log
        .slice()
        .reverse()
        .map((e, i) => (
          <div key={i} className="pf-line">
            <span>{e.event}</span>
            <small>{date(e.time)}</small>
          </div>
        ))}
      <div className="pf-row">
        {['Approved', 'Conditional approval'].includes(d.stage) && (
          <button onClick={() => send({ action: 'revise' })}>Simulate changed decision</button>
        )}
        {['Ready to submit', 'Under review', 'Submitted', 'Approved', 'Conditional approval'].includes(
          d.stage,
        ) && <button onClick={() => send({ action: 'expire' })}>Expire case</button>}
        {[
          'Draft',
          'Error',
          'Incomplete',
          'Ready to submit',
          'Under review',
          'Submitted',
          'Approved',
          'Conditional approval',
        ].includes(d.stage) && (
          <button onClick={() => send({ action: 'withdraw' })}>Withdraw test case</button>
        )}
        {['Reconciled', 'Declined', 'Withdrawn', 'Expired'].includes(d.stage) && (
          <button onClick={() => send({ action: 'remove' }, 'Applications')}>Remove test case</button>
        )}
      </div>
    </article>
  );
}
function LinkPanel({ d, go }: Panel) {
  const [status, set] = useState('');
  const link = location.origin + '/dashboard?finance=preview#' + d.id;
  return (
    <article>
      <h2>Customer preview</h2>
      <p>
        This test link resumes the selected vehicle and application. It requires an authorized Pacifica
        session in this workspace. Public intake, embeds and messaging are off.
      </p>
      <div className="pf-row">
        <QRCodeSVG value={link} size={116} marginSize={3} title="Signed-in test preview link" />
        <button onClick={() => go('Preview')}>Preview application</button>
        <button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              set('Link copied');
            } catch {
              set(link);
            }
          }}
        >
          Copy test link
        </button>
      </div>
      <p role="status">{status}</p>
    </article>
  );
}
function Inventory({ create, preview }: { create: (i: number) => void; preview?: boolean }) {
  const [vin, set] = useState<Record<number, string>>({});
  async function decode(i: number) {
    set((s) => ({ ...s, [i]: 'Checking…' }));
    try {
      const r = await fetch('/api/vin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vin: cars[i].vin }),
      });
      const data = await r.json();
      if (!r.ok || !data.vehicle) throw Error();
      set((s) => ({ ...s, [i]: data.vehicle + ' · NHTSA vPIC ' + (data.warning || '') }));
    } catch {
      set((s) => ({ ...s, [i]: 'VIN lookup unavailable. Sample vehicle unchanged.' }));
    }
  }
  return (
    <article>
      <h2>Sample inventory</h2>
      {cars.map((car, i) => (
        <section key={car.vin}>
          <h3>
            {car.name} · {usd(car.price)}
          </h3>
          <p>{car.vin}</p>
          <div className="pf-row">
            {!preview && <button onClick={() => void decode(i)}>Decode sample VIN</button>}
            <button onClick={() => create(i)}>Start deal</button>
          </div>
          <p role="status">{vin[i]}</p>
        </section>
      ))}
    </article>
  );
}
// Mirror the server's timestamp and revision only when a sample action is submitted.
function applySampleCommand(book: Book, command: Command, id?: string) {
  return transition(book, { ...command, id }, Date.now(), crypto.randomUUID());
}
export default function FinanceDesk({
  workspace,
  entry,
  admin,
  brand,
  previewBook,
  onSampleChange,
  sampleState,
}: {
  sampleState?: Book;
  previewBook?: Book;
  onSampleChange?: (book?: Book) => void;
  workspace: string;
  entry: string;
  admin: boolean;
  brand: string;
}) {
  const [section, go] = useState(
    (
      {
        finance: 'Overview',
        deals: 'Applications',
        credit: 'Credit',
        loans: 'Loans',
        inventory: 'Inventory',
        'finance-documents': 'Documents',
        funding: 'Funding',
      } as Record<string, string>
    )[entry],
  );
  const [book, update] = useState<Book | undefined>(sampleState ?? previewBook),
    [directory, sources] = useState<Source[]>([]),
    [busy, wait] = useState(!previewBook),
    [error, fail] = useState(''),
    [query, search] = useState(''),
    [id, pick] = useState(''),
    [car, select] = useState(0);
  const load = useCallback(
    async (signal?: AbortSignal) => {
      if (previewBook) {
        onSampleChange?.();
        update(previewBook);
        search('');
        select(0);
        pick('');
        fail('');
        go('Inventory');
        return;
      }
      wait(true);
      fail('');
      try {
        const r = await fetch('/api/crm/finance', {
          headers: { 'x-pacifica-workspace': workspace },
          cache: 'no-store',
          signal,
        });
        const result = await r.json();
        if (!r.ok || !result.book) throw Error(result.error || 'Finance unavailable.');
        if (signal?.aborted) return;
        update(result.book);
        sources(result.directory || []);
        if (new URLSearchParams(location.search).get('finance') === 'preview' && location.hash) {
          pick(location.hash.slice(1));
          go('Preview');
        } else if (signal) {
          pick(sessionStorage.getItem('finance-test:' + workspace) || '');
        }
      } catch (e) {
        if (!signal?.aborted) {
          update(undefined);
          fail(e instanceof Error ? e.message : 'Refresh to reconnect.');
        }
      } finally {
        if (!signal?.aborted) wait(false);
      }
    },
    [workspace, previewBook, onSampleChange],
  );
  useEffect(() => {
    if (previewBook) return;
    const c = new AbortController();
    const id = setTimeout(() => void load(c.signal), 0);
    return () => {
      clearTimeout(id);
      c.abort();
    };
  }, [load, previewBook]);
  const d = book?.deals.find((a) => a.id === id) || (section === 'Preview' ? undefined : book?.deals[0]);
  function choose(value: string) {
    pick(value);
    if (!previewBook) sessionStorage.setItem('finance-test:' + workspace, value);
  }
  async function send(command: Command, next?: string) {
    if (!book || busy) return;
    if (previewBook) {
      try {
        const sample = applySampleCommand(book, command, d?.id);
        update(sample);
        onSampleChange?.(sample);
        if (command.action === 'new') choose(sample.deals[0].id);
        fail('');
        if (next) go(next);
      } catch (e) {
        fail(e instanceof Error ? e.message : 'Check the sample application.');
      }
      return;
    }
    wait(true);
    fail('');
    try {
      const r = await fetch('/api/crm/finance', {
        method: 'POST',
        headers: { 'x-pacifica-workspace': workspace, 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: book.revision, command: { ...command, id: d?.id } }),
      });
      const result = await r.json();
      if (!r.ok) {
        fail(result.error || 'Refresh before retrying.');
        return;
      }
      update(result.book);
      if (command.action === 'new') choose(result.book.deals[0].id);
      if (next) go(next);
    } catch {
      fail('Response lost. Refresh and check activity before retrying.');
    } finally {
      wait(false);
    }
  }
  const create = (i = 0) => {
    select(i);
    go('New');
  };
  const list =
    book?.deals.filter((a) =>
      (people[a.person] + ' ' + cars[a.car].name + ' ' + a.stage).toLowerCase().includes(query.toLowerCase()),
    ) || [];
  const applications = (
    <article>
      <div className="pf-line">
        <h2>Applications</h2>
        <button className="pf-main" onClick={() => create()}>
          New application
        </button>
      </div>
      <input
        type="search"
        aria-label="Find a test customer"
        placeholder="Search sample customers, vehicles or status"
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      {!list.length && (
        <p>{query ? 'No matching applications.' : 'Choose New application to start a simulated deal.'}</p>
      )}
      {list.map((a) => (
        <button
          className="pf-case"
          key={a.id}
          onClick={() => {
            choose(a.id);
            go(a.stage === 'Draft' && !a.inquiries.length ? 'Credit' : 'Loans');
          }}
        >
          <span>
            <b>{people[a.person]}</b>
            <small>
              {cars[a.car].name} · {a.id.slice(0, 6)}
            </small>
          </span>
          <span>{a.stage}</span>
        </button>
      ))}
    </article>
  );
  function detail(a: Deal): ReactNode {
    const props = { d: a, send, go };
    return (
      <>
        <div className="pf-line">
          <label>
            Selected application
            <select value={a.id} onChange={(e) => choose(e.target.value)}>
              {book?.deals.map((v) => (
                <option key={v.id} value={v.id}>
                  {people[v.person]} · {cars[v.car].name} · {v.id.slice(0, 6)}
                </option>
              ))}
            </select>
          </label>
          <button onClick={() => create()}>New application</button>
        </div>
        <div className="pf-steps" aria-label="Simulated pipeline">
          {flow.map((s, i) => (
            <span
              key={s}
              aria-current={a.stage === s ? 'step' : undefined}
              data-done={i < flow.findIndex((t) => t === a.stage)}
            >
              {s}
            </span>
          ))}
        </div>
        <h2>
          {people[a.person]}
          {a.co !== -1 ? ' & ' + people[a.co] : ''} · {a.stage}
        </h2>
        <p>
          {cars[a.car].name} · {scenarios[a.scenario]} · simulation
        </p>
        <div className="pf-split" key={a.id}>
          {section === 'Credit' ? (
            <Inquiry {...props} />
          ) : section === 'Documents' ? (
            <Documents {...props} />
          ) : section === 'Loans' && editable(a) ? (
            <Worksheet {...props} key={a.log.length} />
          ) : (
            <Decisions {...props} />
          )}
          {(section === 'Documents' || section === 'Funding' || (!editable(a) && section === 'Loans')) && (
            <FiguresPanel
              f={
                a.offers[a.selected]
                  ? { ...a.figures, term: a.offers[a.selected].term, rate: a.offers[a.selected].rate }
                  : a.figures
              }
            />
          )}
        </div>
        <div className="pf-split">
          {!previewBook && <LinkPanel {...props} />}
          <Trail {...props} />
        </div>
      </>
    );
  }
  return (
    <section className="pf" aria-label="Pacifica Finance">
      <header className="pf-line">
        <div>
          <b>Simulation only</b>
          <p>No live inquiries, lender decisions or payments. Use test data only.</p>
        </div>
        <button disabled={busy} onClick={() => void load()}>
          {previewBook ? 'Reset sample' : 'Refresh'}
        </button>
      </header>
      {section !== 'Preview' && (
        <nav aria-label="Finance sections">
          {(admin ? sections : dealer).map((name) => (
            <button
              key={name}
              aria-pressed={section === name}
              onClick={() => {
                fail('');
                go(name);
              }}
            >
              {name}
            </button>
          ))}
        </nav>
      )}
      {busy && <p role="status">{book ? 'Saving or refreshing…' : 'Opening finance…'}</p>}
      {error && (
        <p className="pf-error" role="alert">
          {error}
        </p>
      )}
      {book && (
        <fieldset disabled={busy}>
          {section === 'New' || section === 'Testing' ? (
            <NewCase send={send} car={car} />
          ) : section === 'Inventory' ? (
            <Inventory create={create} preview={!!previewBook} />
          ) : section === 'Overview' ? (
            <>
              <div className="pf-split">
                {applications}
                <article>
                  <h2>Test a complete deal</h2>
                  <p>
                    Choose an applicant and vehicle, authorize a test inquiry, compare offers and reconcile
                    mock funding.
                  </p>
                  <button onClick={() => go('Inventory')}>Browse sample inventory</button>
                  <h3>Provider access</h3>
                  <p>Zero live connections. {directory.length} public research entries.</p>
                  <button onClick={() => go('Partnerships')}>Explore partnerships</button>
                </article>
              </div>
            </>
          ) : section === 'Applications' ? (
            applications
          ) : section === 'Preview' ? (
            <div className="pf-preview">
              <h2>{brand || 'Pacifica'} · customer preview</h2>
              {d ? (
                <>
                  <p>
                    {people[d.person]} · {cars[d.car].name} · {d.stage}
                  </p>
                  {editable(d) ? (
                    <Worksheet key={d.id} d={d} go={go} send={send} customer />
                  ) : (
                    <Documents d={d} go={go} send={send} />
                  )}
                </>
              ) : (
                <p>Application unavailable in this workspace.</p>
              )}
              <button
                onClick={() => {
                  history.replaceState(null, '', location.pathname);
                  go('Applications');
                }}
              >
                Exit preview
              </button>
            </div>
          ) : ['Credit', 'Loans', 'Funding', 'Documents'].includes(section) ? (
            d ? (
              detail(d)
            ) : (
              <NewCase send={send} />
            )
          ) : admin ? (
            <FinancePartners key={section} section={section} book={book} directory={directory} send={send} />
          ) : null}
        </fieldset>
      )}
    </section>
  );
}
