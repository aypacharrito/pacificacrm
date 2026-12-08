import {useId} from 'react';

export default function CoveMark({className, size = 28}: {className?: string; size?: number}) {
  const id = useId().replace(/:/g, '');
  return <svg className={className} width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" focusable="false" data-cove-mark="">
  <defs>
    <clipPath id={id + 'rim'}><circle cx="24" cy="24" r="23"/></clipPath>
    <linearGradient id={id + 'sky'} x2=".85" y2="1" gradientUnits="objectBoundingBox"><stop stopColor="#e4fcf6"/><stop offset=".48" stopColor="#8ed7de"/><stop offset="1" stopColor="#429ab6"/></linearGradient>
    <linearGradient id={id + 'water'} x2=".35" y2="1"><stop stopColor="#439bad"/><stop offset="1" stopColor="#074968"/></linearGradient>
  </defs>

  <g clipPath={`url(#${id}rim)`}>
    <circle cx="24" cy="24" r="23" fill={`url(#${id}sky)`}/>
    <circle cx="31" cy="13" r="4" fill="#fff5da"/>
    <path d="M-3 11Q7 13 12 22T28 31L0 42Z" fill="#24667a"/>
    <path d="M49 17Q42 20 39 25T30 32L49 37Z" fill="#418697"/>
    <g data-cove-wave="">
      <path d="M-4 27Q5 23 17 28T41 28Q48 25 53 26V54H-4Z" fill={`url(#${id}water)`}/>
      <path d="M-4 33Q7 28 18 33T42 32" fill="none" stroke="#acf4eb" strokeWidth="1.6" strokeLinecap="round"/>
      <path d="M15 40Q23 43 32 39" fill="none" stroke="#63becb" strokeWidth="1.3" strokeLinecap="round"/>
    </g>
  </g>
  </svg>;
}
