'use client';

import { useId, useState } from 'react';
import { assignmentCents, assignmentDefaults, estimateAssignment, type AssignmentInputs } from '../lib/assignment';
import css from './InstagramWorkspace.module.css';
import s from './PaperDesk.module.css';
import chart from './AssignmentCalculator.module.css';

const dollars = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});
const dollarsAndCents = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money = (cents: number | null) =>
  cents === null ? '—' : (cents % 100 === 0 ? dollars : dollarsAndCents).format(cents / 100);
const fields = [
  ['buyer', 'Estimated buyer total ($)'],
  ['seller', 'Negotiated seller contract price ($)'],
  ['costs', 'Direct assignment costs ($)'],
  ['target', 'Net target ($)'],
] as const;

function TargetChart({ net, target }: { net: number | null; target: number | null }) {
  const minimum = Math.min(0, net ?? 0);
  const range = Math.max(1, target ?? 0, net ?? 0) - minimum;
  const zero = -minimum / range * 100;
  const rows = [
    { label: 'Estimated net', value: net, tone: net !== null && net < 0 ? chart.loss : chart.net },
    { label: 'Target', value: target, tone: chart.target },
  ];

  return <div className={chart.plot}>
    {rows.map(({ label, value, tone }) => <div key={label} className={chart.row}>
      <span>{label}</span><strong>{money(value)}</strong>
      <div className={chart.track} aria-hidden="true">
        <span className={chart.zero} style={{ left: zero + '%' }} />
        {value !== null && <span className={tone} style={{
          left: (Math.min(0, value) - minimum) / range * 100 + '%',
          width: Math.abs(value) / range * 100 + '%',
        }} />}
      </div>
    </div>)}
  </div>;
}

type Props = {
  home?: { name: string; quote: string };
  seed?: AssignmentInputs;
  back: () => void;
  openRental: () => void;
  remember: (inputs: AssignmentInputs) => void;
};

export default function AssignmentCalculator({ home, seed, back, openRental, remember }: Props) {
  const [inputs, setInputs] = useState(seed ?? assignmentDefaults);
  const hintsId = useId();
  const estimate = estimateAssignment(inputs);
  const { net, target, requiredBuyer, difference } = estimate;
  const quote = home ? assignmentCents(home.quote) : null;
  const netTone = net === null || net === 0 ? '' : net < 0 ? s.loss : s.gain;
  const amounts = [
    ['Estimated buyer total', estimate.buyer],
    ['− Negotiated seller contract price', estimate.seller],
    ['= Gross assignment fee', estimate.gross],
    ['− Direct assignment costs', estimate.costs],
  ] as const;
  const update = (next: AssignmentInputs) => {
    setInputs(next);
    remember(next);
  };

  return <div className={css.grid} data-cove-page-label="Assignment calculator">
    <div className={s.stack}>
      <section className={s.overview}>
        <header><span className={s.kicker}>Contract assignment · USD</span><button onClick={back}>Back to properties</button></header>
        <h2>{home?.name || 'Assignment estimate'}</h2>
        {home && <p>{quote === null ? 'Source price unavailable.' : 'Source price for reference · ' + money(quote)}</p>}
        <div className={s.total} aria-live="polite">
          <strong className={netTone}>{money(net)}</strong><span>Estimated net before tax</span>
        </div>
        <dl className={chart.breakdown + ' ' + chart.equation}>
          {amounts.map(([label, amount]) => <div key={label}><dt>{label}</dt><dd>{money(amount)}</dd></div>)}
        </dl>
        {net === null && <p>Enter the buyer total, negotiated contract price and direct costs to estimate net.</p>}
      </section>
      <section>
        <h2>Net target</h2>
        <TargetChart net={net} target={target} />
        <dl className={chart.breakdown}>
          <div><dt>Buyer total needed for target</dt><dd>{money(requiredBuyer)}</dd></div>
        </dl>
        {difference !== null && <p>{difference === 0 ? 'At target.' : money(Math.abs(difference)) + (difference < 0 ? ' below target.' : ' above target.')}</p>}
        <small>The target is for planning. Actual proceeds depend on the agreed terms and closing.</small>
      </section>
    </div>
    <div className={s.stack}>
      <section>
        <header><h2>Assignment inputs</h2><button onClick={() => update(assignmentDefaults)}>Reset inputs</button></header>
        <p id={hintsId}>The buyer total combines the contract price and estimated assignment fee. Enter the direct costs you would pay to complete the assignment. Use positive prices and enter 0 only for known zero costs.</p>
        {fields.map(([key, label]) => <label key={key} className={chart.field}>{label}
          <input
            data-cove-field={label}
            inputMode="decimal"
            maxLength={18}
            value={inputs[key]}
            aria-describedby={hintsId}
            aria-invalid={Boolean(inputs[key].trim()) && estimate[key] === null}
            onChange={e => update({ ...inputs, [key]: e.target.value })}
          />
        </label>)}
        {fields.some(([key]) => inputs[key].trim() && estimate[key] === null) &&
          <p role="status">Check the marked amounts. Use dollars with up to two decimal places.</p>}
        <button onClick={openRental}>Rental calculator</button>
      </section>
      <section>
        <h2>Before marketing an assignment</h2>
        <p>Have a local real estate attorney review the contract and marketing plan. Confirm you have a signed, assignable contract, obtain required consent and check applicable licensing and disclosure rules. Market only your assignable contract interest. Do not advertise a house you do not own.</p>
      </section>
    </div>
  </div>;
}
