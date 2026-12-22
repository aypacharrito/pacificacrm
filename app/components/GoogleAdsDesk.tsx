'use client';
import {useState} from 'react';
import css from './InstagramWorkspace.module.css';

const issues = {
  reconnect: 'Google needs fresh permission. Reconnect the same account.',
  'test-only': 'Pacifica’s Google Cloud project has test access. It needs production access to check real accounts.',
  disabled: 'The Google Ads API needs to be enabled in Pacifica’s Google Cloud project.',
  permission: 'Google declined the account check. Review Ads permissions and project access.',
  unavailable: 'Google Ads could not be checked. Try again shortly.',
};
type Status = {ready: boolean; saved?: boolean; email?: string; businessLogin?: string; campaigns?: boolean; issue?: keyof typeof issues; endings?: string[]};
type Desktop = {pacificaDesktop?: {openInBrowser?: (url: string) => Promise<boolean>}};
const endpoint = '/api/google-ads/connect';

export default function GoogleAdsDesk({open}: {open: (name: string) => void}) {
  const [status, setStatus] = useState<Status>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const desktop = typeof window === 'undefined' ? undefined : (window as unknown as Desktop).pacificaDesktop?.openInBrowser;

  async function check(clear = false) {
    if (busy) return;
    setBusy(true);
    setNotice('');
    setStatus(undefined);
    try {
      const result = await fetch(endpoint, {method: clear ? 'POST' : 'GET', cache: 'no-store'});
      if (!result.ok) throw Error(result.status === 403 ? 'Sign in with full workspace access.' : 'Account check unavailable. Try again.');
      if (clear) setNotice('Removed saved access from Vyra. Manage app permissions separately in Google.');
      else setStatus(await result.json());
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Check your connection.');
    } finally { setBusy(false); }
  }

  async function continueInBrowser() {
    try {
      if (!await desktop?.(window.location.origin + '/dashboard?googleAds=start')) throw Error();
      setNotice('Finish sign-in in the browser, then check access here.');
    } catch { setNotice('Open Pacifica in your browser and go to Vyra → Google Ads to sign in.'); }
  }

  return <div className={css.grid}>
    <section>
      <header><h2>Google Ads</h2><button onClick={() => open('Google Ads')}>Open Google Ads</button></header>
      <p>Checking access lists the accounts Google shares with this workspace member. It cannot start a campaign or change billing.</p>
      <button className={css.primary} disabled={busy} onClick={() => void check()}>{busy ? 'Checking…' : 'Check Google Ads access'}</button>
      <div role="status">
        {notice && <p>{notice}</p>}
        {status?.ready === false && <p>Pacifica needs Google sign-in and encrypted account storage on this domain.</p>}
        {status?.saved && <p>Saved login · <strong>{status.email}</strong></p>}
        {status?.issue && <p>{issues[status.issue]}</p>}
        {status?.endings && (status.endings.length ?
          <><h3>Accounts Google returned</h3><ul>{status.endings.map((end, i) => <li key={i}>Account ending in {end}</li>)}</ul></> :
          <p>Google returned no directly accessible accounts. Check the login and finish account setup in Google Ads.</p>)}
      </div>
      {status?.ready && <>
        {!status.saved && <p>No Google Ads login saved.</p>}
        <p>Google’s permission allows ad management. By default Vyra only lists accounts and saves encrypted access. Gmail and Calendar are separate.</p>
        {status.campaigns && <p>Campaign review is available in Inbound calls. Each launch requires separate approval.</p>}
        {desktop ? <button onClick={() => void continueInBrowser()}>Continue in browser</button> :
          <form method="post" action={endpoint + '?authorize=1'} target="_blank" rel="noopener">
            <label>Google Ads email<input required type="email" maxLength={254} name="email" defaultValue={status.businessLogin || status.email} autoComplete="off"/></label>
            {status.businessLogin && <label><input type="checkbox" name="campaigns" value="reviewed"/>Allow campaign checks and individually approved paid Search launches for {status.businessLogin}. Signing in alone never starts an ad.</label>}
            <p>Use the same email on Google’s consent screen. Return here and check access after sign-in.</p>
            <button type="submit">{status.saved ? 'Reconnect Google Ads' : 'Connect Google Ads'}</button>
          </form>}
        {status.saved && <button onClick={() => {if (window.confirm('Remove saved Google Ads access for this member?')) void check(true);}}>Disconnect Google Ads</button>}
      </>}
    </section>
    <section>
      <h2>Before the first call</h2>
      <p>Check the account number, billing and advertiser verification in Google Ads. Seeing an account here only confirms access.</p>
      <p>For a Search campaign, use a responsive search ad with a call asset. Confirm the number reaches the right team during staffed hours.</p>
      <p>Track answered calls, qualified callers and quotes separately so you can compare channels.</p>
    </section>
  </div>;
}
