'use client';

import {useState} from 'react';
import {planCoveChanges, type CoveChange, type CovePlan} from '../lib/cove-settings';
import type {WorkspaceProfile} from '../lib/workspace-profile';

/** Settings Cove proposed. Nothing changes until the owner presses Save; the change is checked again
 *  against the current settings and goes through the normal workspace save. */
export default function CoveSettingsChanges({plan = [], changes = [], errors = [], profile, onSave}:{plan?:CovePlan[]; changes?:CoveChange[]; errors?:string[]; profile:WorkspaceProfile; onSave?:(patch:Partial<WorkspaceProfile>)=>void}) {
  const [state, setState] = useState<'ready'|'saved'|'dismissed'>('ready');
  const [message, setMessage] = useState('');
  if (state === 'dismissed' || (!plan.length && !errors.length)) return null;
  function save() {
    if (!onSave || state !== 'ready') return;
    const next = planCoveChanges(profile, changes);
    if (next.errors.length || next.ready.length !== changes.length) { setMessage(next.errors[0] || 'Settings changed since Cove checked. Ask again.'); return; }
    onSave(next.patch);
    setState('saved');
    setMessage('Saved. ' + next.ready.map(item => item.summary).join(' · '));
  }
  return <section className="ai-control-panel cove-settings-changes" aria-label="Settings changes">
    {plan.length > 0 && <div>
      <h3>Settings changes</h3>
      <ul>{plan.map((item, index) => <li key={index}>{item.summary}{item.warning && <small> {item.warning}</small>}</li>)}</ul>
      {onSave ? <>
        <button type="button" disabled={state !== 'ready'} onClick={save}>{state === 'saved' ? 'Changes saved' : 'Save these changes'}</button>
        {state === 'ready' && <button type="button" onClick={() => setState('dismissed')}>Don’t change</button>}
      </> : <p>Only the workspace owner can save settings changes.</p>}
    </div>}
    {errors.map((error, index) => <p key={index} role="alert">{error}</p>)}
    {message && <p role="status">{message}</p>}
  </section>;
}
