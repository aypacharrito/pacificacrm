"use client";

import {useEffect, useRef, type RefObject} from "react";

/** Direct selections commit immediately. A dismissal lets the sheet settle back into its context. */
export function useSheetDismiss<T extends HTMLElement>(panel: RefObject<T | null>, onClose: () => void) {
  const closing = useRef<Animation | null>(null);
  useEffect(() => () => { closing.current?.cancel(); }, []);
  return function dismiss() {
    const node = panel.current;
    if (closing.current) return;
    if (!node?.animate || !window.matchMedia?.("(prefers-reduced-motion: no-preference)").matches) {
      onClose();
      return;
    }
    const animation = node.animate([{opacity:1, translate:"0 0"}, {opacity:0, translate:"0 18px"}],
      {duration:145, easing:"cubic-bezier(.35,0,.75,.35)", fill:"forwards"});
    closing.current = animation;
    animation.onfinish = () => {
      closing.current = null;
      onClose();
    };
  };
}
