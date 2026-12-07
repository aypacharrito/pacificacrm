'use client';

import {useEffect, useRef, useState} from 'react';
import {localInputValue, meetingDurations, type CoveSchedule} from '../lib/cove-actions';

type Contact = {id: number; name: string};
type OfficeRow = {id: string; meetUrl?: string; meet?: boolean};

/** A meeting Cove proposed. Nothing is created until Save; Google Calendar gets it (and the Meet room) on its next
 *  sync, and the Meet link shows here once Google returns it. Inviting the client stays a separate, reviewed message. */
export default function CoveMeeting({proposal, contacts, onClose, onInvite}: {proposal: CoveSchedule; contacts: Contact[]; onClose: () => void; onInvite?: (leadId: number, text: string) => void}) {
  const [title, setTitle] = useState(proposal.title);
  const [when, setWhen] = useState(localInputValue(proposal.startAt));
  const [duration, setDuration] = useState<number>(proposal.durationMinutes);
  const [leadId, setLeadId] = useState<number>(proposal.leadId ?? 0);
  const [meet, setMeet] = useState(proposal.meet);
  const [state, setState] = useState<'ready' | 'saving' | 'saved'>('ready');
  const [message, setMessage] = useState('');
  const [link, setLink] = useState('');
  const created = useRef('');
  const polls = useRef<number[]>([]);
  useEffect(() => () => polls.current.forEach(timer => window.clearTimeout(timer)), []);

  function waitForLink(id: string, attempt = 0) {
    polls.current.push(window.setTimeout(async () => {
      try {
        const response = await fetch('/api/crm/office', {cache: 'no-store'});
        const data = await response.json() as {items?: OfficeRow[]; meetError?: string};
        const item = data.items?.find(row => row.id === id);
        if (item?.meetUrl) { setLink(item.meetUrl); setMessage('Saved with a Google Meet link.'); return; }
        if (data.meetError && attempt >= 2) { setMessage('Saved to your Pacifica calendar. ' + data.meetError); return; }
      } catch { /* keep waiting */ }
      if (attempt < 9) waitForLink(id, attempt + 1);
      else setMessage('Saved. The Meet link appears in Calendar once Google Calendar syncs.');
    }, 3000));
  }

  async function save() {
    if (state !== 'ready') return;
    const at = new Date(when);
    if (!title.trim() || !Number.isFinite(at.getTime())) { setMessage('Add a title and a valid date and time.'); return; }
    if (at.getTime() < Date.now() - 5 * 60_000) { setMessage('Choose a time that hasn’t passed.'); return; }
    setState('saving'); setMessage('');
    try {
      const response = await fetch('/api/crm/office', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({
        action: 'create', kind: 'appointment', leadId, title: title.trim(), dueAt: at.toISOString(), durationMinutes: duration, staffReminderMinutes: 15, meet,
      })});
      const data = await response.json() as {error?: string; created?: string};
      if (!response.ok) throw Error(data.error || 'The meeting could not be saved.');
      created.current = data.created || '';
      setState('saved');
      setMessage(meet ? 'Saved. Getting the Google Meet link…' : 'Saved to your calendar.');
      window.dispatchEvent(new Event('pacifica:calendar-changed'));
      if (meet && created.current) waitForLink(created.current);
    } catch (reason) {
      setState('ready');
      setMessage(reason instanceof Error ? reason.message : 'The meeting could not be saved.');
    }
  }

  const contact = contacts.find(row => row.id === leadId);
  const invite = link && contact ? `Hi ${contact.name.split(' ')[0]}, here’s the link for our meeting on ${new Date(when).toLocaleString(undefined, {weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'})}: ${link}` : '';
  return <section className="ai-control-panel cove-meeting" aria-label="New meeting">
    <h3>{meet ? 'New Google Meet' : 'New appointment'}</h3>
    <div className="cove-meeting-fields">
      <label>Title<input value={title} maxLength={100} disabled={state !== 'ready'} onChange={event => setTitle(event.target.value)}/></label>
      <label>When<input type="datetime-local" value={when} disabled={state !== 'ready'} onChange={event => setWhen(event.target.value)}/></label>
      <label>Length<select value={duration} disabled={state !== 'ready'} onChange={event => setDuration(Number(event.target.value))}>
        {meetingDurations.map(minutes => <option key={minutes} value={minutes}>{minutes < 60 ? `${minutes} min` : `${minutes / 60} h`}</option>)}</select></label>
      <label>Contact<select value={leadId} disabled={state !== 'ready'} onChange={event => setLeadId(Number(event.target.value))}>
        <option value={0}>No contact</option>
        {contacts.slice(0, 400).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
      <label className="cove-meeting-check"><input type="checkbox" checked={meet} disabled={state !== 'ready'} onChange={event => setMeet(event.target.checked)}/>Add a Google Meet link</label>
    </div>
    {state !== 'saved' ? <>
      <button type="button" disabled={state !== 'ready'} onClick={() => void save()}>{state === 'saving' ? 'Saving…' : 'Save to calendar'}</button>
      <button type="button" onClick={onClose}>Cancel</button>
    </> : <>
      {link && <p className="cove-meeting-link"><a href={link} target="_blank" rel="noreferrer">{link}</a> <button type="button" onClick={() => void navigator.clipboard.writeText(link)}>Copy link</button></p>}
      {invite && onInvite && <button type="button" onClick={() => onInvite(leadId, invite)}>Draft the invite text</button>}
      <button type="button" onClick={onClose}>Close</button>
    </>}
    {message && <p role="status">{message}</p>}
    <small>Nothing is sent to anyone from here. The invite is a draft you review and send.</small>
  </section>;
}
