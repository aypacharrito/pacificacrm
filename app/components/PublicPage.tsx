"use client";

import type {ReactNode} from "react";
import Image from "next/image";
import Link from "next/link";
import {AppearanceButton, usePublicAppearance} from "./PublicAppearance";

/**
 * The frame every public page shares: a glass bar on top, the page, and a quiet footer.
 * Matches the CRM's Apple look (no outlines, pill buttons, soft press states) and the
 * landing page's light/dark choice (saved as "pacifica-public-theme").
 */
export default function PublicPage({children}: {children: ReactNode}) {
  const {theme, toggle} = usePublicAppearance();
  return <div className="pub" data-appearance={theme}>
    <a className="pub-skip" href="#pub-content">Skip to content</a>
    <header className="pub-bar">
      <Link href="/" className="pub-brand" aria-label="Pacifica home">
        <Image src="/pacifica-mark.png" width={26} height={26} alt=""/><span>PACIFICA</span>
      </Link>
      <nav className="pub-links" aria-label="Main navigation">
        <Link href="/#product">Workspace</Link>
        <Link href="/desktop">Windows app</Link>
        <Link href="/compare">Compare</Link>
        <Link href="/#pricing">Pricing</Link>
      </nav>
      <div className="pub-actions">
        <AppearanceButton theme={theme} toggle={toggle} className="pub-icon"/>
        <Link href="/login" className="pub-text">Log in</Link>
        <Link href="/#pricing" className="pub-btn pub-btn-primary pub-btn-small">Get started</Link>
      </div>
    </header>
    <div id="pub-content" className="pub-content" tabIndex={-1}>{children}</div>
    <footer className="pub-footer">
      <Link href="/" className="pub-brand"><Image src="/pacifica-mark.png" width={22} height={22} alt=""/><span>PACIFICA</span></Link>
      <nav aria-label="Footer">
        <Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link><Link href="/sms">SMS Messaging</Link>
        <Link href="/compare">Compare</Link><Link href="/desktop">Windows app</Link><Link href="/login">Log in</Link>
      </nav>
    </footer>
  </div>;
}
