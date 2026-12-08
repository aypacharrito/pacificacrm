"use client";

import {useEffect, useRef, useState} from "react";

type Editor = HTMLInputElement | HTMLTextAreaElement;
type LocalWriting = {
  device: () => Promise<{model:string} | null>;
  proofread: (draft:{text:string; language:string}) => Promise<{text:string; model:string}>;
};

export function isDesktopWriter() {
  return typeof window !== "undefined" && Boolean((window as Window & {pacificaDesktop?:{isDesktop?:boolean}}).pacificaDesktop?.isDesktop);
}

function localWritingBridge() {
  return typeof window === "undefined" ? undefined :
    (window as Window & {pacificaDesktop?:{localWriting?:LocalWriting}}).pacificaDesktop?.localWriting;
}

export default function LocalDraftProofreader({target, language, apply}: {
  target:Editor; language:string; apply:(before:string, after:string) => void;
}) {
  const [model,setModel] = useState("");
  const [busy,setBusy] = useState(false);
  const [status,setStatus] = useState("");
  const [review,setReview] = useState<{before:string; after:string; scope:string|null} | null>(null);
  const revision = useRef(0);
  const owner = target.closest("[data-writing-scope]");
  const scope = () => owner?.getAttribute("data-writing-scope") ?? null;
  useEffect(() => {
    let current = true;
    void localWritingBridge()?.device().then(device => {if (current) setModel(device?.model ?? "");}).catch(() => {});
    const invalidate = () => {
      revision.current++;
      setReview(null); setBusy(false); setStatus("");
    };
    const observer = owner && typeof MutationObserver !== "undefined" ? new MutationObserver(invalidate) : null;
    if (owner) observer?.observe(owner, {attributes:true, attributeFilter:["data-writing-scope"]});
    target.addEventListener("input",invalidate);
    return () => {current=false; revision.current++; observer?.disconnect(); target.removeEventListener("input",invalidate);};
  },[target,owner,language]);

  async function check() {
    const bridge = localWritingBridge();
    if (!bridge || busy) return;
    const before = target.value, initialScope = scope(), request = ++revision.current;
    setReview(null);
    if (!before.trim() || before.length > 1000) {setStatus("Choose a draft between 1 and 1,000 characters."); return;}
    setBusy(true); setStatus("Checking on this PC…");
    try {
      const result = await bridge.proofread({text:before,language});
      if (revision.current !== request || !target.isConnected || target.value !== before || scope() !== initialScope) return;
      if (result.text === before) setStatus("Checked locally. No changes suggested.");
      else {setReview({before, after:result.text,scope:initialScope}); setStatus("Review the suggestion from " + model + ".");}
    } catch {
      if (revision.current === request) setStatus("The local check could not finish. Your draft was kept.");
    } finally {if (revision.current === request) setBusy(false);}
  }
  if (!model) return null;
  return <>
    <button type="button" disabled={busy} onClick={() => void check()}>Fix grammar on this PC</button>
    {status && <span role="status">{status}</span>}
    {review && <div className="local-writing-preview">
      <p>{review.after}</p>
      <button type="button" onClick={() => {
        if (target.isConnected && target.value === review.before && scope() === review.scope) {
          apply(review.before,review.after); setStatus("Local correction applied.");
        } else setStatus("The draft changed. Check it again.");
        setReview(null);
      }}>Apply suggestion</button>
      <button type="button" onClick={() => {setReview(null);setStatus("");target.focus();}}>Keep original</button>
    </div>}
  </>;
}
