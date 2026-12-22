'use client';

import {useEffect, useRef, useState} from 'react';
import Icon from './Icon';
import type {SidebarApp} from '../lib/workspace-layout';

/* A website Cove put in the sidebar (Instagram, Facebook, a portal…). In the desktop app it opens inside Pacifica in
 * the workspace's own page session, so the owner signs in once and stays signed in on this computer. A web browser
 * can't show most of these sites inside another page, so there it opens in a new browser tab. */

type PageState = {url:string; title:string; loading:boolean; error:string; canGoBack:boolean; canGoForward:boolean};
type PageBridge = {
  open:(url:string, workspaceId:string)=>Promise<PageState>;
  bounds:(value:{bounds:{x:number; y:number; width:number; height:number}; visible:boolean})=>Promise<unknown>;
  action:(name:string)=>Promise<PageState>;
  close:()=>Promise<unknown>;
  onState:(listener:(state:PageState)=>void)=>()=>void;
};
const empty:PageState = {url:'', title:'', loading:true, error:'', canGoBack:false, canGoForward:false};
function pageBridge() { return typeof window === 'undefined' ? undefined : (window as unknown as {pacificaDesktop?:{connectedBrowser?:PageBridge}}).pacificaDesktop?.connectedBrowser; }
const OBSCURED = '.drawer-backdrop,.incoming-call-backdrop,.new-lead-backdrop,.post-call-modal,[role="dialog"][aria-modal="true"],dialog[open]';

export default function AppTab({app, workspaceId, visible}:{app:SidebarApp; workspaceId:string; visible:boolean}) {
  const [native] = useState(pageBridge);
  const viewport = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<PageState>(empty);
  const [notice, setNotice] = useState('');
  const host = new URL(app.url).hostname.replace(/^www\./, '');

  useEffect(() => {
    if (!native) return;
    let alive = true;
    const off = native.onState(next => { if (alive) setState(next); });
    native.open(app.url, workspaceId).then(next => { if (alive) setState(next); }).catch(error => { if (alive) setNotice(error instanceof Error ? error.message : 'This site could not open here.'); });
    return () => { alive = false; off(); void native.close().catch(() => {}); };
  }, [native, app.url, workspaceId]);

  useEffect(() => {
    if (!native || !viewport.current) return;
    let frame = 0;
    const sync = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = viewport.current?.getBoundingClientRect();
        if (!box) return;
        const show = visible && document.visibilityState === 'visible' && !document.querySelector(OBSCURED) && box.width > 20 && box.height > 20;
        void native.bounds({bounds:{x:box.x, y:box.y, width:box.width, height:box.height}, visible:show}).catch(() => {});
      });
    };
    const resize = new ResizeObserver(sync); resize.observe(viewport.current);
    const modal = new MutationObserver(sync); modal.observe(document.body, {childList:true, subtree:true, attributes:true, attributeFilter:['hidden', 'open', 'aria-modal']});
    window.addEventListener('resize', sync); document.addEventListener('scroll', sync, true); document.addEventListener('visibilitychange', sync); sync();
    return () => { cancelAnimationFrame(frame); resize.disconnect(); modal.disconnect(); window.removeEventListener('resize', sync); document.removeEventListener('scroll', sync, true); document.removeEventListener('visibilitychange', sync);
      void native.bounds({bounds:{x:0, y:0, width:0, height:0}, visible:false}).catch(() => {}); };
  }, [native, visible]);

  const act = (name:string) => { if (native) void native.action(name).then(setState).catch(() => {}); };
  const error = notice || state.error;

  return <section className="page-view app-tab-view" aria-label={app.name}>
    <header className="module-bar app-tab-bar">
      <h1><Icon name="window"/>{app.name}</h1>
      {native && <div className="app-tab-tools">
        <button type="button" aria-label="Back" title="Back" disabled={!state.canGoBack} onClick={() => act('back')}><Icon name="back"/></button>
        <button type="button" aria-label="Forward" title="Forward" disabled={!state.canGoForward} onClick={() => act('forward')}><Icon name="chevron"/></button>
        <button type="button" onClick={() => act('reload')}>Reload</button>
        <span className="app-tab-status">{state.loading ? 'Loading…' : state.title || host}</span>
      </div>}
      <a className="app-tab-external" href={app.url} target="_blank" rel="noreferrer">Open in browser <Icon name="external" size={14} inline/></a>
    </header>
    {error && <p className="app-tab-notice" role="status">{error}</p>}
    {native
      ? <div className="app-tab-viewport" ref={viewport}/>
      : <div className="app-tab-web">
          <span aria-hidden="true"><Icon name="window"/></span>
          <h2>{app.name} opens inside Pacifica in the desktop app</h2>
          <p>{host} doesn’t allow other websites to show it inside their pages, so in a web browser it opens in its own tab. Sign in there as usual.</p>
          <a className="primary" href={app.url} target="_blank" rel="noreferrer">Open {app.name} <Icon name="external" size={14} inline/></a>
        </div>}
  </section>;
}
