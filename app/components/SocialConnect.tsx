'use client';

import {useEffect, useRef, useState} from 'react';
import Icon from './Icon';
import {usePageViewport, type PageViewport} from './AppTab';
import css from './InstagramWorkspace.module.css';

type Provider = 'Instagram' | 'TikTok';
type SignIn = PageViewport & {
  start:(provider:Provider)=>Promise<'connected'|'cancelled'|'failed'|'denied'>;
  cancel:()=>Promise<void>;
};

// The dashboard owns the return button. Only the area below it hosts the provider.
export default function SocialConnect({provider, onRefresh}:{provider:Provider; onRefresh:()=>void}) {
  const [bridge] = useState(() => (window as unknown as {pacificaDesktop?:{socialSignIn?:SignIn}}).pacificaDesktop?.socialSignIn);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const viewport = usePageViewport(bridge, open);
  const pending = useRef<symbol|null>(null);
  const refresh = useRef(onRefresh);
  useEffect(() => { refresh.current = onRefresh; }, [onRefresh]);
  useEffect(() => {
    function returned() {
      if (!bridge && pending.current && document.visibilityState === 'visible') {
        pending.current = null;
        refresh.current();
      }
    }
    window.addEventListener('focus', returned);
    document.addEventListener('visibilitychange', returned);
    return () => {
      window.removeEventListener('focus', returned);
      document.removeEventListener('visibilitychange', returned);
      if (pending.current) {
        pending.current = null;
        void bridge?.cancel().catch(() => {});
      }
    };
  }, [bridge]);

  function dismiss() {
    if (!pending.current) return;
    pending.current = null;
    dialog.current?.close();
    setOpen(false);
    void bridge?.cancel().catch(() => {});
  }

  async function start() {
    if (!bridge || !dialog.current || pending.current) return;
    setError('');
    dialog.current.showModal();
    const attempt = pending.current = Symbol();
    setOpen(true);
    const result = await bridge.start(provider).catch(() => 'failed');
    if (pending.current !== attempt) return;
    pending.current = null;
    dialog.current?.close();
    setOpen(false);
    if (result === 'connected') refresh.current();
    else if (result !== 'cancelled') setError(provider + ' wasn’t connected. Try again when you’re ready.');
  }

  if (!bridge) return <a href={'/api/' + provider.toLowerCase() + '/connect'} target="_blank" rel="noopener noreferrer"
    onClick={() => { pending.current = Symbol(); }}>Connect {provider} <Icon name="external" size={14} inline/></a>;
  return <>
    <button type="button" className={css.primary} onClick={() => void start()}>Connect {provider}</button>
    {error && <p role="status">{error}</p>}
    <dialog ref={dialog} className={css.signIn} aria-label={provider + ' sign-in'} onCancel={dismiss}>
      <header>
        <button type="button" className="vyra-return" onClick={dismiss}><Icon name="back" size={16} inline/>Back to Vyra</button>
        <strong>{provider}</strong>
      </header>
      <div ref={viewport}/>
    </dialog>
  </>;
}
