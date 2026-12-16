"use client";

import {useState} from "react";
import styles from "../../login/login.module.css";

/**
 * Asks before handing this browser's sign-in to the Windows app. The code is created only when the person presses the
 * button, so a sign-in link sent by someone else does nothing on its own.
 */
export default function OpenApp({challenge}: {challenge: string}) {
  const [state, setState] = useState<"ask" | "working" | "opened" | "error">("ask");
  const [href, setHref] = useState("");
  const [error, setError] = useState("");
  async function confirm() {
    setState("working");
    try {
      const response = await fetch("/api/desktop/handoff", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({challenge})});
      const body = await response.json().catch(() => ({})) as {code?: string; error?: string};
      if (!response.ok || !body.code) throw new Error(body.error || "Sign-in could not start. Try again.");
      const link = "pacifica://signed-in?code=" + encodeURIComponent(body.code);
      setHref(link); setState("opened");
      window.location.href = link;
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Sign-in could not start. Try again.");
      setState("error");
    }
  }
  if (state === "opened") return <>
    <a className={styles.primary} href={href}>Open Pacifica</a>
    <p className={styles.note}>You can close this tab once the app opens. This link works once and expires in two minutes.</p>
  </>;
  return <>
    <button type="button" className={styles.primary} onClick={confirm} disabled={state === "working"}>{state === "working" ? "Signing in…" : "Sign in to the app on this PC"}</button>
    <p className={styles.note}>{state === "error" ? error : "Only continue if you just chose Sign in in the Pacifica app on this computer. If someone sent you this link, close this tab."}</p>
  </>;
}
