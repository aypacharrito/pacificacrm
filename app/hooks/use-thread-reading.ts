"use client";

import {useCallback, useLayoutEffect, useRef, useState} from "react";

type Anchor = {id: string; offset: number};

export function useThreadReading(key: string, first: string, last: string, open: boolean) {
  const historyRef = useRef<HTMLDivElement>(null);
  const previous = useRef({key: "", last: "", open: false});
  const anchor = useRef<Anchor | null>(null);
  const following = useRef(true);
  const [hasNew, setHasNew] = useState(false);

  const onScroll = useCallback(() => {
    const el = historyRef.current;
    if (!el || !el.clientHeight) return;
    following.current = el.scrollHeight - el.clientHeight - el.scrollTop < 48;
    if (following.current) { anchor.current = null; setHasNew(false); return; }
    const top = el.getBoundingClientRect().top;
    const item = Array.from(el.querySelectorAll<HTMLElement>("[data-message-id]")).find(row => row.getBoundingClientRect().bottom > top);
    if (item) anchor.current = {id: item.dataset.messageId!, offset: item.getBoundingClientRect().top - top};
  }, []);

  const bottom = useCallback(() => {
    const el = historyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
    following.current = true; anchor.current = null; setHasNew(false);
  }, []);

  const restore = useCallback(() => {
    const el = historyRef.current;
    if (!el?.clientHeight) return;
    if (following.current) { el.scrollTop = el.scrollHeight; return; }
    const point = anchor.current;
    if (!point) return;
    const row = Array.from(el.querySelectorAll<HTMLElement>("[data-message-id]")).find(item => item.dataset.messageId === point.id);
    if (row) el.scrollTop += row.getBoundingClientRect().top - el.getBoundingClientRect().top - point.offset;
  }, []);

  useLayoutEffect(() => {
    const old = previous.current;
    if (old.key !== key || (open && !old.open && following.current)) bottom();
    else {
      restore();
      if (!following.current && old.last && last && old.last !== last) setHasNew(true);
    }
    previous.current = {key, last, open};
  }, [key, first, last, open, bottom, restore]);

  useLayoutEffect(() => {
    const el = historyRef.current;
    if (!el) return;
    el.addEventListener("load", restore, true);
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(restore) : null;
    observer?.observe(el);
    for (const row of el.querySelectorAll("article")) observer?.observe(row);
    return () => {el.removeEventListener("load", restore, true); observer?.disconnect();};
  }, [key, first, last, open, restore]);
  return {historyRef, onScroll, hasNew, bottom};
}
