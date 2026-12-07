"use client";

import {useEffect} from "react";
import styles from "../../login/login.module.css";

export default function OpenApp({href}: {href: string}) {
  useEffect(() => { window.location.href = href; }, [href]);
  return <a className={styles.primary} href={href}>Open Pacifica</a>;
}
