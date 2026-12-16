'use client';

import {useDeveloperTools} from './DeveloperTools';
import Icon from './Icon';
import {EXTENSION_DOWNLOAD, type Approval} from '../lib/browser-extension';

/** David approves one action Cove wants to take in his browser: the first on a site, or a submit/pay/sign. */
export function BrowserApproval({approval, onAnswer}: {approval: Approval; onAnswer: (allow: boolean | 'always') => void}) {
  const commit = approval.kind === 'commit';
  return <section className="ai-bedrock-card browser-approval" data-kind={approval.kind} role="group" aria-label="Approve a browser action">
    <header><span>{commit ? 'THIS SUBMITS SOMETHING' : `LET COVE WORK ON ${approval.site.toUpperCase()}?`}</span></header>
    <p><b>{approval.action}</b>{approval.site && <small> · {approval.site}</small>}</p>
    <small>{commit ? 'This button sends, submits, pays, signs or books. Check the page in your tab first.' : `Cove can click and type on ${approval.site} for this request. Trust it and Cove works there without asking, including submit, bind and pay (you can turn that off in the extension).`}</small>
    <div className="ai-bedrock-actions"><button type="button" onClick={() => onAnswer(true)}>{commit ? 'Yes, press it' : 'Allow this time'}</button>{!commit && <button type="button" className="secondary" onClick={() => onAnswer('always')}>Always trust {approval.site}</button>}<button type="button" className="secondary" onClick={() => onAnswer(false)}>{commit ? 'No, stop here' : 'Don’t allow'}</button></div>
  </section>;
}

/** The Pacifica for Chrome card: installed, or how to get it. */
export function BrowserExtensionCard({version, compact = false}: {version: string | null; compact?: boolean}) {
  const developerTools = useDeveloperTools();
  return <section className="browser-extension-card" data-installed={Boolean(version) || undefined} aria-label="Pacifica for Chrome">
    <span className="browser-extension-icon" aria-hidden="true"><Icon name="window"/></span>
    <div>
      <b>Pacifica for Chrome{version ? <em>Connected{developerTools && ' · v' + version}</em> : null}</b>
      {version ? <p>Cove can read your tabs and work in them. Pause it or press Stop any time from the Pacifica button in Chrome’s toolbar.</p>
        : <><p>Let Cove read your tabs and fill carrier forms.</p>
          {!compact && <details><summary>Installation steps</summary><p>Download and unzip the extension. Open chrome://extensions in Chrome, turn on Developer mode, choose Load unpacked and select the folder. Reload Pacifica.</p></details>}</>}
    </div>
    {!version && <a className="browser-extension-get" href={EXTENSION_DOWNLOAD} download><Icon name="download"/>Get the extension</a>}
  </section>;
}
