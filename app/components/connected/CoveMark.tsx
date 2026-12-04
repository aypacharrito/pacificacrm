import {useId} from 'react';

// Cove's mark: a sheltered bay (an open "C") holding one calm wave.
// Drawn in SVG so it stays crisp at 20–64 px and needs no image request.
export default function CoveMark({className, size = 28}: {className?: string; size?: number}) {
  const id = useId().replace(/:/g, '');
  return <svg className={className} width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false" data-cove-mark="">
    <defs>
      <linearGradient id={id + 'w'} x1="4" y1="3" x2="28" y2="30" gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor="#7fd8ff"/><stop offset=".48" stopColor="#2f8cff"/><stop offset="1" stopColor="#1b3fa6"/>
      </linearGradient>
      <radialGradient id={id + 'h'} cx="11" cy="8" r="13" gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor="#fff" stopOpacity=".55"/><stop offset="1" stopColor="#fff" stopOpacity="0"/>
      </radialGradient>
    </defs>
    <rect width="32" height="32" rx="9.6" fill={`url(#${id}w)`}/>
    <rect width="32" height="32" rx="9.6" fill={`url(#${id}h)`}/>
    <path d="M22.4 9.6A9 9 0 1 0 22.4 22.4" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round"/>
    <path data-cove-wave="" d="M11.2 17.1c1.5-1.5 3-1.5 4.5 0s3 1.5 4.5 0" fill="none" stroke="#fff" strokeOpacity=".92" strokeWidth="2.1" strokeLinecap="round"/>
  </svg>;
}
