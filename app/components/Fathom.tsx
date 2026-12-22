'use client';
import {feedStatus, useArchonFeed} from '../dashboard/archon/ActivityFeed';

import css from './InstagramWorkspace.module.css';

/* Fathom works on the owner's PC through the Pacifica companion. Live Sets, audio and source text never come to the site;
 * this page only shows the progress rows the Windows companion reports. */
const steps = [
  ['Read the sources', 'Cove 1 reads every mixing book, transcript and manual on your PC, chunk by chunk, and keeps a quoted note as proof.'],
  ['Measure references', 'Up to 10 well-mixed tracks across genres: loudness, peaks, tone balance, width and mono.'],
  ['Control Live', 'Reads your Ableton set, then uses shortcuts and the mouse only where it has to. It never saves your set.'],
  ['Mix and compare', 'Render, measure, compare at matched loudness, change, repeat, until you sign off.'],
];

export default function Fathom() {
  const {feed, error, loading, refresh} = useArchonFeed();
  const rows = feed?.report ? [...feed.report.jobs, ...feed.report.events].filter(row => /^fathom\b/i.test(row.title)).sort((a, b) => b.at - a.at) : [];
  return <div className={css.frame}>
    <section>
      <h2>Fathom</h2>
      <p>Mixing and mastering for Ableton Live, run on your PC through the Pacifica companion. Ask Cove to start or check a step.</p>
      <ol>{steps.map(([title, detail]) => <li key={title}><strong>{title}</strong>. {detail}</li>)}</ol>
    </section>
    <section aria-live="polite">
      <h2>On your PC</h2>
      <p>{error || (loading ? 'Checking for updates…' : feedStatus(feed))}</p>
      {!loading && !error && !rows.length && <p>No Fathom work reported yet. Update the Pacifica companion on your PC to see reading progress here.</p>}
      <ul>{rows.map(row => <li key={row.id}><strong>{row.title}</strong> · {row.state.replaceAll('_', ' ')}{row.detail && <> · {row.detail}</>} · {new Date(row.at).toLocaleString()}</li>)}</ul>
      <button type="button" onClick={() => void refresh()} disabled={loading}>Refresh</button>
    </section>
  </div>;
}
