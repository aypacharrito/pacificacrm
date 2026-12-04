"use client";
/**
 * The light on Pacifica's glass cards follows the pointer, like Liquid Glass on
 * iPhone and Mac. While the mouse is over a card, its --glass-x / --glass-y are
 * set to the pointer position; apple-finish.css draws a soft highlight there.
 * One passive listener, one write per frame, nothing on touch, and nothing when
 * the person asks for reduced motion or reduced transparency.
 */
import {useEffect} from "react";

export const glassSelector = [
  "[data-glass]", ".followup-card", ".day-tools>button", ".day-figures>div", ".day-lead", ".dialer-widget",
  ".crm-summary>article", ".client-summary>button", ".report-metrics>button", ".table-row", ".settings-nav button",
  ".thread-preview", "[data-conversation-id]",
].join(",");

export default function GlassLight() {
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const quiet = window.matchMedia("(prefers-reduced-motion: reduce), (prefers-reduced-transparency: reduce)");
    let frame = 0, last: HTMLElement | null = null, x = 0, y = 0, target: Element | null = null;
    const paint = () => {
      frame = 0;
      const card = target instanceof Element ? target.closest<HTMLElement>(glassSelector) : null;
      if (last && last !== card) last.removeAttribute("data-glass-lit");
      last = card;
      if (!card) return;
      const box = card.getBoundingClientRect();
      card.style.setProperty("--glass-x", `${Math.round(x - box.left)}px`);
      card.style.setProperty("--glass-y", `${Math.round(y - box.top)}px`);
      card.setAttribute("data-glass-lit", "");
    };
    const move = (event: PointerEvent) => {
      if (event.pointerType === "touch" || quiet.matches) return;
      x = event.clientX; y = event.clientY; target = event.target as Element | null;
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const leave = () => { last?.removeAttribute("data-glass-lit"); last = null; };
    document.addEventListener("pointermove", move, {passive: true});
    document.addEventListener("pointerleave", leave);
    return () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerleave", leave);
      if (frame) cancelAnimationFrame(frame);
      leave();
    };
  }, []);
  return null;
}
