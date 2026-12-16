'use client';

import {useState,type ReactNode} from 'react';
import {states,type AssistantActivity} from './AssistantLauncher';
import {ArchonLink} from '../../dashboard/archon/ActivityFeed';
import Icon from '../Icon';
import CoveMark from './CoveMark';
import styles from './Assistant.module.css';

export function CoveHeading({name,activity,onRename}:{name:string; activity:AssistantActivity; onRename?:(name:string)=>Promise<void>}) {
  const [editing,setEditing]=useState(false), [draft,setDraft]=useState(''), [saving,setSaving]=useState(false), [error,setError]=useState('');
  async function save(value:string){
    if(!onRename||saving)return;
    setSaving(true);setError('');
    try {await onRename(value);setEditing(false)} catch {setError('Could not save the name. Try again.')} finally {setSaving(false)}
  }
  return <div className={styles.pageHeading}>
      <div className={styles.identity}><CoveMark className={styles.core} size={42} open activity={activity}/><h1 id="cove-page-title">{name}</h1><span role="status" data-state={activity}>{states[activity]}</span></div>
      {onRename&&<div className={styles.barActions}><button type="button" aria-label="Rename assistant" aria-expanded={editing} onClick={()=>{setDraft(name);setEditing(!editing);setError('')}}><Icon name="edit"/></button></div>}

    {editing&&<form id="assistant-name-form" className={styles.nameForm} onSubmit={event=>{event.preventDefault();void save(draft.trim())}}>
      <label>Assistant name<input value={draft} onChange={event=>setDraft(event.target.value)} required maxLength={60}/></label>
      <button disabled={saving}>Save name</button><button type="button" disabled={saving} onClick={()=>void save('')}>Reset to Cove</button>
      {error&&<small role="alert">{error}</small>}
    </form>}
  </div>;
}

export default function CovePage({visible,privateWorkspace,children}:{visible:boolean; privateWorkspace?:boolean; children:ReactNode}) {
  return <section className={styles.panel+' '+styles.page} data-cove-page="" id="pacifica-assistant" hidden={!visible} aria-labelledby="cove-page-title">
    <div className={styles.content}>{visible&&privateWorkspace&&<ArchonLink/>}{children}</div>
  </section>;
}
