"use client";

import Icon from "./Icon";
import { useEffect, useState } from "react";

type Appearance = "light" | "dark";
const key = "pacifica-public-theme";

export function usePublicAppearance() {
  const [theme, setTheme] = useState<Appearance>("dark");
  useEffect(() => {
    const restore = () => {
      try { setTheme(localStorage.getItem(key) === "light" ? "light" : "dark"); }
      catch { setTheme("dark"); }
    };
    restore();
    window.addEventListener("storage", restore);
    return () => window.removeEventListener("storage", restore);
  }, []);
  function toggle() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    try { localStorage.setItem(key, next); } catch { /* This visit can still change appearance. */ }
  }
  return {theme, toggle};
}

export function AppearanceButton({theme, toggle, className}: {
  theme: Appearance; toggle: () => void; className: string;
}) {
  const label = theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
  return <button type="button" className={className} onClick={toggle} aria-label={label} title={label}>
    <span aria-hidden="true">{theme === "dark" ? <Icon name="sun" size={18}/> : <Icon name="moon" size={18}/>}</span>
  </button>;
}
