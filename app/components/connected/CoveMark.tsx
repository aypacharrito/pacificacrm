import {useId} from 'react';

// A little sea-foam creature, with a curled crest and a shaded aqua underside.
export default function CoveMark({className,size=28}:{className?:string;size?:number}) {
  const id=useId().replace(/:/g,'');
  return <svg className={className} width={size} height={size} viewBox="0 0 56 56" aria-hidden="true" focusable="false" data-cove-mark="">
    <defs>
      <radialGradient id={id+'foam'} cx=".35" cy=".24" r=".87"><stop stopColor="#fffefa"/><stop offset=".51" stopColor="#e9f8f6"/><stop offset=".78" stopColor="#b9e3e2"/><stop offset="1" stopColor="#85bfc5"/></radialGradient>
      <linearGradient id={id+'curl'} x2=".3" y2="1"><stop stopColor="#b1dcd9"/><stop offset="1" stopColor="#f3fcf8"/></linearGradient>
    </defs>
    <g data-cove-wave="">
      <path d="M5.5 34.5c-.6-5.9 2.1-10.3 7.3-12.2 1-6.1 5.4-10.9 11.4-12.6 5.6-1.6 12.6.1 15.5 5.7-3-.8-5.4.1-5.9 2.3-.4 1.8.8 3.3 3.3 3.4 6.5.1 11.9 4.8 12.6 10.6 3.6 3.9 2.3 9.1-1.5 11.9-4.1 3-9.8 2.8-13.5 1.3-4 2.3-10 2.4-14 .4-8.1 2.8-15.2-1.6-15.2-10.8Z" fill={`url(#${id}foam)`}/>
      <path d="M28 13.8c4.1-1 8.1-.4 11.7 1.6-4.2-.9-7.5.9-7 4.3.3 1.5 1.1 2.6 2.1 3.2-4.6-.8-6.5-5.6-3-8.5Z" fill={`url(#${id}curl)`}/>
      <ellipse cx="24" cy="31.1" rx="1.65" ry="2.05" fill="#233d4a"/><ellipse cx="34.2" cy="30.6" rx="1.6" ry="2" fill="#233d4a"/>
      <path d="M27.4 34.3q1.5 1.3 3 .05" fill="none" stroke="#527783" strokeWidth="1.1" strokeLinecap="round"/>
      <ellipse cx="20.6" cy="34" rx="2" ry="1" fill="#e4bfb9" opacity=".62"/><ellipse cx="38" cy="33.5" rx="1.9" ry="1" fill="#e4bfb9" opacity=".62"/>
    </g>
  </svg>;
}
