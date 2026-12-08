"use client";

import {useEffect, useRef, useState} from "react";
import {useSignIn} from "@clerk/nextjs";
import AccessFrame from "../../components/AccessFrame";
import styles from "../../login/login.module.css";

// The Windows app loads this page with a one-time Clerk ticket in the fragment (never sent to a server log).
export default function Ticket() {
  const {signIn} = useSignIn();
  const [error, setError] = useState("");
  const started = useRef(false);
  useEffect(() => {
    if (!signIn || started.current) return;
    const ticket = new URLSearchParams(window.location.hash.slice(1)).get("t") || "";
    history.replaceState(null, "", window.location.pathname);
    started.current = true;
    if (!ticket) { setError("This sign-in link is incomplete."); return; }
    void (async () => {
      const first = await signIn.ticket({ticket});
      if (first.error) { setError(first.error.message || "Sign-in could not finish."); return; }
      const done = await signIn.finalize({navigate: async () => { window.location.replace("/dashboard?desktop=1"); }});
      if (done.error) setError(done.error.message || "Sign-in could not finish.");
    })();
  }, [signIn]);
  return <AccessFrame title={error ? "Sign-in didn't finish" : "Signing you in"} intro={error || "One moment while Pacifica opens your workspace."}>
    {error && <a className={styles.primary} href="/login?desktop=inapp">Sign in here instead</a>}
  </AccessFrame>;
}
