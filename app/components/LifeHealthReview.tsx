'use client';
import {useState} from 'react';
import styles from './CarrierWorkspace.module.css';

/** Deliberately outside the worksheet, Cove draft payload and rate request.
 * Do not add name/autocomplete tokens, persistence, sync or event logging here. */
export default function LifeHealthReview({disabled}:{disabled:boolean}){
  const [open,setOpen]=useState(false);
  return <fieldset disabled={disabled}><legend>Underwriting review</legend>
    <p>Optional notes for your review only. These stay on this screen, are excluded from rate calculations, and clear when you close this section or open another draft.</p>
    <button type="button" className={styles.saveQuote} aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'Clear and close review':'Open review notes'}</button>
    {open&&<div className={styles.fieldPairs} data-private-review>
      <label>Height (inches)<input autoComplete="off" type="number" min="1" max="120"/></label>
      <label>Weight (lb)<input autoComplete="off" type="number" min="1" max="1800"/></label>
      <label>Health conditions<textarea autoComplete="off" spellCheck={false} maxLength={1000}/></label>
      <label>Current medications<textarea autoComplete="off" spellCheck={false} maxLength={1000}/></label>
    </div>}
  </fieldset>;
}
