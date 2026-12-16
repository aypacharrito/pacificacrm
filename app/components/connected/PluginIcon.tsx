import type {CSSProperties} from 'react';
import styles from './PluginDirectory.module.css';

const colors: Record<string, string> = {
  'Google Drive': '#159567', Dropbox: '#1266ee', Notion: '#252627', HubSpot: '#ee6029',
  Slack: '#5c275e', Teams: '#5556bd', Stripe: '#6255dd', Zoom: '#2475ff', GitHub: '#24282d',
  'Zoho CRM': '#cf3949', 'Intuit QuickBooks': '#168347', Canva: '#007c97', 'Apollo.io': '#99750b',
};
const palette = ['#3467bc', '#8754a6', '#19776e', '#c65339', '#5753b0', '#417397'];
function logo(name: string) {
  if (name === 'Gmail') return <>
    <path fill="#4285f4" d="M2 6v14h4V9z"/><path fill="#34a853" d="M22 6v14h-4V9z"/>
    <path fill="#ea4335" d="M2 6q0-3 3-2l7 5.4L19 4q3-1 3 2v2l-10 7L2 8z"/>
    <path fill="#fbbc04" d="M18 5l1-1q3-1 3 2v2l-4 3z"/>
  </>;
  if (name === 'Google Drive') return <>
    <path fill="#159966" d="M9 2h6L5.5 19.5 2 14z"/>
    <path fill="#f9b51f" d="M9 2h6l7 12h-6z"/>
    <path fill="#327be9" d="M9 14h13l-3.5 6H5.5z"/>
  </>;
  if (name.endsWith('Calendar')) {
    const color = name.startsWith('iCloud') ? '#ec5552' : name.startsWith('Google') ? '#3679e5' : '#006cbd';
    return <><rect x="2" y="2.5" width="20" height="19" rx="4" fill={color}/>
      <rect x="4" y="8" width="16" height="11.5" rx="1.6" fill="white"/>
      <path d="M7 2v3m10-3v3" stroke="white" strokeWidth="1.4" strokeLinecap="round"/>
      <text x="12" y="17" fontSize="9" fontWeight="700" textAnchor="middle" fill={color}>31</text></>;
  }
  if (name === 'Outlook Email' || name === 'iCloud Mail') return <>
    <rect x="1.5" y="4" width="21" height="16" rx="3.5" fill={name === 'iCloud Mail' ? '#2ca9ee' : '#1075ce'}/>
    <path d="M3 6l9 7 9-7M3 18l6-7m12 7-6-7" fill="none" stroke="white" strokeWidth="1.3"/>
    {name === 'Outlook Email' && <><rect x="0" y="8" width="12" height="12" rx="2" fill="#004b9d"/><circle cx="6" cy="14" r="3" fill="none" stroke="white" strokeWidth="1.5"/></>}
  </>;
  if (name === 'Dropbox') return <path fill="#1266ee" d="M1 6l5.5-3.5L12 6 6.5 9.5zM12 6l5.5-3.5L23 6l-5.5 3.5zM1 13l5.5-3.5L12 13l-5.5 3.5zm11 0l5.5-3.5L23 13l-5.5 3.5zm-5.5 5L12 14.5l5.5 3.5L12 21.5z"/>;
  return null;
}

export default function PluginIcon({name}: {name: string}) {
  const shape = logo(name);
  const hue = colors[name] ?? palette[(name.charCodeAt(0) + name.length) % palette.length];
  return <span aria-hidden="true" className={styles.icon} style={{'--plugin-color': shape ? '#fff' : hue} as CSSProperties}>
    {shape ? <svg viewBox="0 0 24 24" width="26" height="26">{shape}</svg> : name.split(/[\s.-]+/).slice(0, 2).map(word => word[0]).join('').toUpperCase()}
  </span>;
}
