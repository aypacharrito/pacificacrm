'use client';

import {lazy, Suspense, useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import Icon from './Icon';
import styles from './WorkspaceGallery.module.css';

const Preview = lazy(() => import('./WorkspaceExample'));
const types = [
  {id: 'tax', name: 'Tax preparation', summary: 'Returns and W-2s'},
  {id: 'legal', name: 'Legal office', summary: 'Case files and hearings'},
  {id: 'automotive', name: 'Dealership', summary: 'Inventory and deals'},
] as const;
export type PreviewType = typeof types[number]['id'];

function Mark({type}: {type:PreviewType}){
  return <span className={styles.mark} data-type={type}>
    <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {type==='tax'?<><rect x="5" y="2" width="14" height="20" rx="3"/><path d="M8.5 6h7M8.5 9h7M12 12v7m2-6h-3a1.25 1.25 0 0 0 0 2.5h2a1.25 1.25 0 0 1 0 2.5h-3"/></>:type==='legal'?<><path d="M12 3v17m-5 1h10M3 7l9-2 9 2M5 7l-3 7h6L5 7Zm14 0-3 7h6l-3-7Z"/><path d="M2 14q3 4 6 0m8 0q3 4 6 0"/></>:<><path d="M3 11 5.4 5.8A2 2 0 0 1 7.2 5h9.6a2 2 0 0 1 1.8.8L21 11M5 17v2m14-2v2M6 14h2m8 0h2"/><rect x="2" y="10" width="20" height="7.5" rx="2.5"/></>}
    </svg>
  </span>;
}

export default function WorkspaceGallery(){
  const [selected,select]=useState<PreviewType>();
  const modal=useRef<HTMLDialogElement>(null);
  const opened=!!selected;
  useEffect(()=>{
    if(!opened)return;
    const dialog=modal.current!;
    dialog.showModal();
    return ()=>dialog.close();
  },[opened]);

  return <section id="pacifica-workspace-types" aria-label="Workspace previews" className={styles.gallery}>
    <div className={styles.heading}><h3>Workspace previews</h3><span>{types.length} types</span></div>
    <div className={styles.options}>
      {types.map(type=><button type="button" key={type.id} aria-haspopup="dialog" onClick={()=>select(type.id)}>
        <Mark type={type.id}/>
        <span><b>{type.name}</b><small>{type.summary}</small></span>
        <Icon name="chevron"/>
      </button>)}
    </div>
    {selected&&createPortal(
      <dialog id="pacifica-workspace-preview" ref={modal} className={styles.dialog} aria-label="Workspace preview"
        onCancel={e=>{e.preventDefault();select(undefined)}}
        onClick={e=>{if(e.target===modal.current)select(undefined)}}
        onDragOver={e=>{e.preventDefault();e.stopPropagation()}}
        onDrop={e=>{e.preventDefault();e.stopPropagation()}} onDragEnter={e=>e.stopPropagation()}>
        <div className={styles.frame}>
          <div className={styles.toolbar}>
            <div className={styles.title}><b>Workspace preview</b><small>Sample data · Nothing saved</small></div>
            <div className={styles.switcher} role="group" aria-label="Workspace type">
              {types.map(t=><button key={t.id} type="button" aria-pressed={selected===t.id} onClick={()=>select(t.id)}>{t.name}</button>)}
            </div>
            <button type="button" className={styles.done} onClick={()=>select(undefined)}>Done</button>
          </div>
          <Suspense fallback={<p role="status" className={styles.loading}>Opening preview…</p>}>
            <Preview key={selected} type={selected}/>
          </Suspense>
        </div>
      </dialog>,document.querySelector('[data-pacifica-workspace]')||document.body)}
  </section>
}
