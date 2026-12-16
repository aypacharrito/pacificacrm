'use client';

import {useEffect, useRef} from 'react';
import {coveDrawing, eyes, face} from '../../../desktop/cove-art.js';
import type {AssistantActivity} from './AssistantLauncher';

// Only active marks receive the existing dictation meter's normalized samples.
// Keep them local to the SVGs, without re-rendering the workspace at audio rate.
const listening = new Set<SVGSVGElement>();
export function setCoveLevel(level: number) {
  for (const mark of listening) mark.style.setProperty('--cove-level', String(level));
}

type Props = {className?: string; size?: number; open?: boolean; activity?: AssistantActivity};

export default function CoveMark({className, size=28, open=false, activity='idle'}: Props) {
  const ref = useRef<SVGSVGElement>(null);
  const drawing = coveDrawing(open, activity);
  useEffect(() => {
    const mark = ref.current;
    if (!mark || activity !== 'listening') return;
    listening.add(mark);
    return () => {
      listening.delete(mark);
      mark.style.removeProperty('--cove-level');
    };
  }, [activity]);

  return <svg ref={ref} className={className} width={size} height={size} viewBox="0 0 48 48"
    aria-hidden="true" focusable="false" data-cove-mark="" data-small={size<=22 ? '' : undefined}
    data-cove-face={drawing===face} data-cove-activity={activity}>
    <path data-cove-wave="" d={drawing.crest}/>
    <path data-cove-ripple="" d={drawing.ripple}/>
    <path data-cove-eyes="" d={eyes}/>
  </svg>;
}
