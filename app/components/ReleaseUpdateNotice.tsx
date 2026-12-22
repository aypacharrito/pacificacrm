"use client";

import {useEffect, useLayoutEffect, useRef, useState} from "react";
import {isNewRelease} from "../lib/release-version";
import {desktopNotifications, type DesktopUpdateState} from "../lib/desktop-notifications";
import {createQuietUpdate} from "../lib/quiet-update";
import {watchTyping} from "../lib/unsaved-typing";
import {mediaPending} from "../lib/unsaved-media";

const RELOADED_FOR = "pacifica:reloaded-for";

export default function ReleaseUpdateNotice({busy, release = ""}: {busy: boolean; release?: string}) {
  const [available, setAvailable] = useState(false);
  const [native, setNative] = useState<DesktopUpdateState | null>(null);
  const [checkingWeb, setCheckingWeb] = useState(false);
  const [failed, setFailed] = useState(false);
  // The release this page was loaded with; a later prop must not hide that the code on screen is older.
  const [loaded] = useState(release);
  const busyRef = useRef(busy);
  useLayoutEffect(() => {busyRef.current = busy;}, [busy]);
  useEffect(() => {
    let stopped = false, checking = false, lastCheck = 0;
    const controller = new AbortController(), bridge = desktopNotifications(), typing = watchTyping(document);
    let latest = "";
    const quiet = createQuietUpdate({
      isBusy: () => busyRef.current || typing.pending() || mediaPending(),
      schedule: (fn, delay) => window.setTimeout(fn, delay), cancel: id => window.clearTimeout(id),
      apply: async target => {
        if (target === "desktop") return Boolean(await bridge?.installUpdate?.());
        // One automatic reload per release: if the page still comes back old, leave it to the Update button.
        try {sessionStorage.setItem(RELOADED_FOR, latest);} catch {}
        window.location.reload(); return true;
      },
      onError: () => {if (!stopped) setFailed(true);},
    });
    const receive = (state: DesktopUpdateState) => {
      if (stopped || !state) return;
      setNative(state);
      if (state.phase === "ready") quiet.offer("desktop");
      else if (state.phase === "error" || state.phase === "idle") quiet.withdraw("desktop");
    };
    const unsubscribe = bridge?.onUpdateState?.(receive);
    void bridge?.getUpdateStatus?.().then(receive).catch(() => {});
    const check = async () => {
      if (stopped || checking || document.hidden || Date.now() - lastCheck < 60_000) return;
      lastCheck = Date.now(); checking = true; setCheckingWeb(true);
      // Old desktop builds poll only every four hours. Focus/periodic web checks
      // also request a native check, using its existing one-minute throttle.
      void bridge?.checkForUpdates?.().then(receive).catch(() => {});
      try {
        const response = await fetch(`/api/version?release=${encodeURIComponent(loaded)}`, {cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)])});
        if (!response.ok) return;
        const data = await response.json();
        if (!stopped) {
          const changed = isNewRelease(loaded, data.version);
          let tried = false; try {tried = sessionStorage.getItem(RELOADED_FOR) === data.version;} catch {}
          latest = changed ? data.version : "";
          setAvailable(changed);
          if (changed && !tried) quiet.offer("web"); else quiet.withdraw("web");
        }
      } catch { /* An offline check is not an available update. */ }
      finally {checking = false; if (!stopped) setCheckingWeb(false);}
    };
    const initial = window.setTimeout(() => void check(), 5000), interval = window.setInterval(() => void check(), 300_000);
    window.addEventListener("focus", check); document.addEventListener("visibilitychange", check);
    window.addEventListener("keydown", quiet.activity); window.addEventListener("pointerdown", quiet.activity);
    return () => {
      stopped = true; controller.abort(); quiet.stop(); typing.stop(); unsubscribe?.();
      window.clearTimeout(initial); window.clearInterval(interval);
      window.removeEventListener("focus", check); document.removeEventListener("visibilitychange", check);
      window.removeEventListener("keydown", quiet.activity); window.removeEventListener("pointerdown", quiet.activity);
    };
  }, [loaded]);
  const working = checkingWeb || ["checking", "downloading", "installing"].includes(native?.phase || "");
  const ready = available || native?.phase === "ready";
  if (!working && !ready && !failed && native?.phase !== "error") return null;
  const label = failed || native?.phase === "error" ? "Update needs attention; see Settings" : ready && busy ? "Update ready; waiting for your work to finish" : ready ? "Updating after a short idle period" : native?.phase === "downloading" ? `Downloading update: ${native.percent}%` : "Updating Pacifica";
  return <><span className={`quiet-update${working || ready ? " is-working" : ""}`} role="status" aria-label={label} title={label} data-quiet-update="true">
    <img src="/pacifica-mark.png" width="20" height="20" alt="" aria-hidden="true"/>
  </span>
  {available && !busy && <button type="button" className="release-update" title="Load the new version now. Anything not saved, including open videos, is cleared." onClick={() => window.location.reload()}>Update</button>}</>;
}
