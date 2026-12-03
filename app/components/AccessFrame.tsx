"use client";

import type {ReactNode} from "react";
import Link from "next/link";
import Image from "next/image";
import {AppearanceButton, usePublicAppearance} from "./PublicAppearance";
import styles from "../login/login.module.css";

export default function AccessFrame({title, intro, children}: {title: string; intro?: string; children: ReactNode}) {
  const {theme, toggle} = usePublicAppearance();
  return <main className={styles.page} data-appearance={theme}>
    <a className={styles.skip} href="#pacifica-access">Skip to {title.toLowerCase()}</a>
    <header className={styles.nav}>
      <Link href="/" className={styles.brand} aria-label="Pacifica home">
        <Image src="/pacifica-mark.png" width={32} height={32} alt="" priority /> <span>Pacifica</span>
      </Link>
      <AppearanceButton theme={theme} toggle={toggle} className={styles.appearance} />
    </header>
    <section className={styles.card} aria-labelledby="access-title">
      <div className={styles.art} aria-hidden="true" />
      <div className={styles.panel} id="pacifica-access" tabIndex={-1}>
        <h1 id="access-title">{title}</h1>
        {intro && <p className={styles.copy}>{intro}</p>}
        {children}
      </div>
    </section>
    <footer className={styles.footer}><Link href="/">Pacifica home</Link><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link></footer>
  </main>;
}
