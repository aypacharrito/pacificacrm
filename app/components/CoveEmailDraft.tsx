'use client';

import {useEffect, useRef, useState} from 'react';

export type CoveEmailDraftValue = {to: string[]; cc: string[]; subject: string; body: string; reply: string | null; replyLabel: string | null; dropped?: string[]};
type Sender = {id: string; email: string};

/** Says yes to the card by voice, the way David answers Dot ("perfect, send", "send it", "send as written"). */
export const sendWords = /^\s*(?:(?:yes|yep|yeah|ok(?:ay)?|perfect|great|looks good|good)[,.!\s]+)*(?:send|send it|send that|send this|send as written|go ahead(?: and send(?: it)?)?|s[ií],? (?:env[ií]a(?:lo)?|m[aá]ndalo))[.! ]*$/i;

const list = (value: string) => value.split(/[,;\s]+/).map(item => item.trim()).filter(Boolean);

/**
 * Cove's email card: To, Cc, Subject and the full body, all editable, then Send. Nothing goes out until Send is pressed
 * (or the owner says "send" while the card is open). After sending it says exactly what happened.
 */
export default function CoveEmailDraft({draft, sendSignal, onSent}: {draft: CoveEmailDraftValue; sendSignal: number; onSent?: (summary: string) => void}) {
  const [to, setTo] = useState(draft.to.join(', ')), [cc, setCc] = useState(draft.cc.join(', '));
  const [subject, setSubject] = useState(draft.subject), [body, setBody] = useState(draft.body);
  const [senders, setSenders] = useState<Sender[] | null>(null), [account, setAccount] = useState('');
  const [state, setState] = useState<'ready' | 'sending' | 'sent' | 'discarded'>('ready'), [message, setMessage] = useState('');
  const key = useRef(crypto.randomUUID().replace(/-/g, ''));
  const lastSignal = useRef(sendSignal);

  useEffect(() => {
    if (draft.reply) return;
    let live = true;
    fetch('/api/connected/send', {cache: 'no-store', credentials: 'same-origin'}).then(response => response.json()).then((data: {senders?: Sender[]}) => {
      if (!live) return;
      setSenders(data.senders || []);
      setAccount(current => current || data.senders?.[0]?.id || '');
    }).catch(() => live && setSenders([]));
    return () => { live = false; };
  }, [draft.reply]);

  const ready = state === 'ready' && list(to).length > 0 && body.trim().length > 0 && (draft.reply || subject.trim()) && (draft.reply || senders === null || senders.length > 0);

  async function send() {
    if (!ready) return;
    setState('sending'); setMessage('');
    try {
      const response = await fetch('/api/connected/send', {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({confirm: true, key: key.current, to: list(to), cc: list(cc), subject, text: body, reply: draft.reply || undefined, account: account || undefined})});
      const data = await response.json().catch(() => ({})) as {sent?: {from: string; to: string[]; reply: boolean}; error?: string};
      if (!response.ok || !data.sent) throw Error(data.error || 'The email wasn’t sent. Try again.');
      const summary = (data.sent.reply ? 'Reply sent to ' : 'Sent to ') + data.sent.to.join(', ') + ' from ' + data.sent.from + '.';
      setState('sent'); setMessage(summary); onSent?.(summary);
    } catch (error) {
      setState('ready'); setMessage((error instanceof Error ? error.message : 'The email wasn’t sent.') + ' Nothing was sent.');
    }
  }
  // "Perfect, send" typed or said while this card is open.
  useEffect(() => {
    if (sendSignal === lastSignal.current) return;
    lastSignal.current = sendSignal;
    void send();
  });

  const locked = state !== 'ready';
  return <section className="ai-draft-card cove-email-draft" aria-label="Email draft">
    <header><span>{draft.reply ? 'REPLY' : 'EMAIL'}</span>{state === 'ready' && <button type="button" onClick={() => { setState('discarded'); setMessage('Discarded. Nothing was sent.'); }}>Discard</button>}</header>
    {draft.replyLabel && <p className="cove-email-thread">In reply to {draft.replyLabel}</p>}
    {!draft.reply && senders && senders.length > 1 && <label className="ai-subject">From<select aria-label="Send from" disabled={locked} value={account} onChange={event => setAccount(event.target.value)}>
      {senders.map(sender => <option key={sender.id} value={sender.id}>{sender.email}</option>)}</select></label>}
    {!draft.reply && senders && senders.length === 1 && <p className="cove-email-thread">From {senders[0].email}</p>}
    <label className="ai-subject">To<input aria-label="Email to" disabled={locked} value={to} onChange={event => setTo(event.target.value)} placeholder="name@example.com"/></label>
    <label className="ai-subject">Cc<input aria-label="Email cc" disabled={locked} value={cc} onChange={event => setCc(event.target.value)}/></label>
    <label className="ai-subject">Subject<input aria-label="Email subject" disabled={locked || Boolean(draft.reply)} value={subject} onChange={event => setSubject(event.target.value)}/></label>
    <textarea aria-label="Email body" disabled={locked} value={body} spellCheck autoCorrect="on" autoCapitalize="sentences" onChange={event => setBody(event.target.value)}/>
    {!draft.reply && senders && !senders.length && <p role="status">Connect Gmail with “Allow explicit mailbox actions” in Email to send from Pacifica.</p>}
    {message && <p role="status">{message}</p>}
    {state !== 'sent' && state !== 'discarded' && <button type="button" disabled={!ready} onClick={() => void send()}>{state === 'sending' ? 'Sending…' : draft.reply ? 'Send reply' : 'Send email'}</button>}
  </section>;
}
