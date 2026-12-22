'use client';

import {useEffect, useState} from 'react';
import {nativeCarrierId,type CarrierPortal} from '../lib/carrier-portals';

type Status = {id:string; name:string; host:string; saved:string; canSave:boolean};
type Portal = {url:string; name:string; configured?:boolean};
type SignInBridge = {
  directNatGen?:boolean;
  status:(id:string, scope:string, portal:Portal)=>Promise<Status>;
  save:(id:string, scope:string, portal:Portal, login:{username:string; password:string})=>Promise<Status>;
  remove:(id:string, scope:string, portal:Portal)=>Promise<Status>;
};
function bridge():SignInBridge|undefined {
  return typeof window === 'undefined' ? undefined :
    (window as Window & {pacificaDesktop?:{carrierTabs?:{signIn?:SignInBridge}}}).pacificaDesktop?.carrierTabs?.signIn;
}
const plain = (error:unknown) => error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : 'Could not save the sign-in.';

/** Cove's secure form for a carrier sign-in. The password goes from this form to the Windows app's encrypted
 *  store (DPAPI) and nowhere else: not to Cove, the AI, the chat, or Pacifica's servers. */
export default function CarrierSignInCard({carriers, carrierId, scope, onClose}:{carriers:CarrierPortal[]; carrierId:string; scope:string; onClose:()=>void}) {
  const desktop = bridge();
  const [id, setId] = useState(carrierId || carriers[0]?.id || '');
  const [status, setStatus] = useState<Status|null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const carrier = carriers.find(item => item.id === id);
  const nativeId=nativeCarrierId(id,desktop?.directNatGen);
  const portal = carrier ? {url:carrier.url, name:carrier.name,configured:carrier.changed} : null;
  useEffect(() => {
    if (!desktop || !portal || !scope) return;
    let live = true;
    desktop.status(nativeId, scope, portal).then(next => { if (live) { setStatus(next); setUsername(next.saved); } }).catch(() => { if (live) setStatus(null); });
    return () => { live = false; };
    // portal is derived from id + carriers
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desktop, nativeId, scope, carrier?.url]);
  async function save() {
    if (!desktop || !portal || busy) return;
    setBusy(true); setMessage('');
    try {
      const next = await desktop.save(nativeId, scope, portal, {username:username.trim(), password});
      setStatus(next); setMessage(`Saved. Pacifica fills it in when you open ${next.name} in the Quoter.`);
    } catch (error) { setMessage(plain(error)); }
    finally { setPassword(''); setBusy(false); }
  }
  async function remove() {
    if (!desktop || !portal || busy) return;
    setBusy(true); setMessage('');
    try { const next = await desktop.remove(nativeId, scope, portal); setStatus(next); setUsername(''); setMessage('Removed the saved sign-in from this computer.'); }
    catch (error) { setMessage(plain(error)); }
    finally { setBusy(false); }
  }
  return <section className="ai-control-panel cove-signin" aria-label="Carrier sign-in">
    <h3>Carrier sign-in</h3>
    {!desktop ? <p>Saved carrier sign-ins live in Pacifica for Windows, encrypted on that computer. Open {carrier?.name || 'the carrier'} in the Quoter there and sign in once; Pacifica saves it for next time.</p> : <>
      <p>This goes straight into this computer’s encrypted storage. Cove and the AI never see it, and it isn’t kept in this chat.</p>
      <form onSubmit={event => { event.preventDefault(); void save(); }} autoComplete="off">
        <label>Carrier<select value={id} disabled={busy} onChange={event => { setId(event.target.value); setPassword(''); setMessage(''); }}>
          {carriers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        {status && <small>{status.host}{status.saved ? ` · saved for ${status.saved}` : ' · nothing saved yet'}</small>}
        <label>Username<input value={username} disabled={busy} autoComplete="off" spellCheck={false} autoCapitalize="none" onChange={event => setUsername(event.target.value)}/></label>
        <label>Password<input type="password" value={password} disabled={busy} autoComplete="new-password" onChange={event => setPassword(event.target.value)}/></label>
        <div>
          <button type="submit" disabled={busy || !username.trim() || !password || status?.canSave === false}>{busy ? 'Saving…' : status?.saved ? 'Update sign-in' : 'Save sign-in'}</button>
          {status?.saved && <button type="button" disabled={busy} onClick={() => void remove()}>Remove saved sign-in</button>}
          <button type="button" onClick={onClose}>Done</button>
        </div>
      </form>
      {status?.canSave === false && <p>This computer can’t encrypt saved passwords, so Pacifica won’t store one.</p>}
    </>}
    {message && <p role="status">{message}</p>}
  </section>;
}
