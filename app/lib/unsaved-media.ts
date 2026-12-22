import {useEffect} from "react";

const held = new Set<object>();

/** True while a video or recording that exists only in this window would be lost by a reload. */
export const mediaPending = () => held.size > 0;

/** Holds automatic updates while `active`: a loaded file or a running export is not text, so watchTyping can't see it. */
export function useUnsavedMedia(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const hold = {};
    held.add(hold);
    return () => {held.delete(hold);};
  }, [active]);
}
