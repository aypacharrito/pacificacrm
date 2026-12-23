"use client";
/** Tells the scrolled area how far along it is, so its short scroll bar (detail-polish.css) can sit there. */
import {useEffect} from "react";

export default function ScrollPill() {
  useEffect(() => {
    const share = (at: number, room: number) => `${room > 0 ? Math.round(Math.min(1, Math.abs(at) / room) * 1000) / 10 : 0}%`;
    const place = (event: Event) => {
      const area = event.target instanceof HTMLElement ? event.target : document.documentElement;
      area.style.setProperty("--scroll-y", share(area.scrollTop, area.scrollHeight - area.clientHeight));
      if (area.scrollWidth > area.clientWidth) area.style.setProperty("--scroll-x", share(area.scrollLeft, area.scrollWidth - area.clientWidth));
    };
    // Browsers send at most one scroll event per area per frame, so this needs no throttling.
    document.addEventListener("scroll", place, {capture: true, passive: true});
    return () => document.removeEventListener("scroll", place, {capture: true});
  }, []);
  return null;
}
