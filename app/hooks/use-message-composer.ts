"use client";

import {useRef, useState} from "react";
import type {ComposerAttachment} from "../components/MessageAttachmentBridge";

type Composer = {
  draft: string;
  subject: string;
  attachments: ComposerAttachment[];
  revision: number;
  aiMode: "ai" | "smart-fallback" | "template" | "";
  sendState: "idle" | "sending" | "sent" | "error";
  status: string;
  loading: boolean;
};

const emptyComposer: Composer = {
  draft: "", subject: "", attachments: [], revision: 0,
  aiMode: "", sendState: "idle", status: "", loading: false,
};

/** Async operations retain the key of the draft that started them. */
export function useMessageComposer(key: string) {
  const [composers, setComposers] = useState<Record<string, Composer>>({});
  const requests = useRef(new Set<string>());
  const submissions = useRef(new Map<string, {revision: number; id: string}>());
  const composer = composers[key] || emptyComposer;

  function update(change: (previous: Composer) => Composer) {
    setComposers(all => {
      const previous = all[key] || emptyComposer;
      const next = change(previous);
      return previous === next ? all : {...all, [key]: next};
    });
  }

  function patch(fields: Partial<Composer>) {
    update(previous => ({...previous, ...fields}));
  }

  function editText(field: "draft" | "subject", value: string) {
    update(previous => previous[field] === value ? previous : {
      ...previous, [field]: value, revision: previous.revision + 1,
    });
  }

  function addAttachments(files: ComposerAttachment[], suggestCaption: boolean) {
    update(previous => ({
      ...previous,
      attachments: [...previous.attachments, ...files],
      draft: suggestCaption && !previous.draft.trim() ? "Attached: " + files.map(file => file.name).join(", ") : previous.draft,
      revision: previous.revision + 1,
      status: "",
    }));
  }

  function removeAttachment(url: string) {
    update(previous => ({...previous, attachments: previous.attachments.filter(file => file.url !== url), revision: previous.revision + 1}));
  }

  function clearSubmitted(revision: number) {
    update(previous => previous.revision === revision
      ? {...previous, draft: "", subject: "", attachments: [], aiMode: "", revision: revision + 1}
      : previous);
  }

  function submissionId() {
    const existing = submissions.current.get(key);
    if (existing?.revision === composer.revision) return existing.id;
    const id = crypto.randomUUID();
    submissions.current.set(key, {revision: composer.revision, id});
    return id;
  }

  function beginRequest() {
    if (requests.current.has(key)) return false;
    requests.current.add(key);
    patch({loading: true});
    return true;
  }

  function endRequest() {
    requests.current.delete(key);
    patch({loading: false});
  }

  return {
    ...composer, beginRequest, endRequest, addAttachments, removeAttachment, clearSubmitted, submissionId,
    setDraft: (value: string) => editText("draft", value),
    setSubject: (value: string) => editText("subject", value),
    setAiMode: (aiMode: Composer["aiMode"]) => patch({aiMode}),
    setSendState: (sendState: Composer["sendState"]) => patch({sendState}),
    setStatus: (status: string) => patch({status}),
  };
}
