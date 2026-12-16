'use client';

import {Component, lazy, Suspense, type ReactNode} from 'react';
import styles from './WorkspaceGallery.module.css';

const Preview = lazy(() => import('./WorkspaceExample'));
export const types = [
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

export default function WorkspaceGallery({select}:{select:(type:PreviewType)=>void}){
  return <section id="pacifica-workspace-types" aria-label="Workspace previews" className={styles.gallery}>
    <div className={styles.heading}><h3>Workspace previews</h3><span>{types.length} types</span></div>
    <div className={styles.options}>
      {types.map(type=><button type="button" key={type.id} data-preview={type.id} onClick={()=>select(type.id)}>
        <Mark type={type.id}/>
        <span><b>{type.name}</b><small>{type.summary}</small></span>
      </button>)}
    </div>
  </section>;
}

export type PreviewProps={type:PreviewType;change:(type:PreviewType)=>void;exit:()=>void};

// Keep the exit available even if a new deployment invalidates a cached chunk.
class PreviewBoundary extends Component<{exit:()=>void;children:ReactNode}>{
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true}}
  render(){
    return this.state.failed?<div className={styles.loading}>
      <p>Couldn’t open the sample workspace.</p>
      <button onClick={this.props.exit}>Back to my workspace</button>
    </div>:this.props.children;
  }
}
export function PreviewSession(props:PreviewProps){
  return <PreviewBoundary exit={props.exit}>
    <Suspense fallback={<div className={styles.loading}>
      <p role="status">Opening sample workspace…</p>
      <button onClick={props.exit}>Back to my workspace</button>
    </div>}>
      <Preview key={props.type} {...props}/>
    </Suspense>
  </PreviewBoundary>;
}
