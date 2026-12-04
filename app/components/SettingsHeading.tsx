"use client";

import {useEffect, useRef, useState, type ReactNode} from "react";
import {useLanguage} from "./LanguageProvider";

export default function SettingsHeading({children}: {children:ReactNode}) {
  const {t} = useLanguage();
  const title = useRef<HTMLHeadingElement>(null);
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const node = title.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      setCompact(!entry.isIntersecting && entry.boundingClientRect.bottom <= (entry.rootBounds?.top ?? 0));
    }, {root:node.closest(".settings-page")});
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return <>
    <h1 className="settings-large-title" ref={title}>{t("Settings")}</h1>
    <div className="settings-title-bar" data-compact={compact}>
      <span aria-hidden="true" className="settings-compact-title">{t("Settings")}</span>{children}
    </div>
  </>;
}
