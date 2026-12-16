'use client';

import {useDeveloperTools} from './DeveloperTools';
import styles from './DeveloperTools.module.css';

export function DeveloperSwitch({onToggle}: {onToggle: () => void}) {
  const enabled = useDeveloperTools();
  return <button type="button" className={styles.control} role="switch" aria-checked={enabled}
    title="Show technical details on this device" onClick={onToggle}>
    <b>Developer tools</b><span className={styles.track} aria-hidden="true"/>
  </button>;
}
