"use client";

import {useEffect, useId, useRef, useState, type ReactNode} from "react";
import {createPortal} from "react-dom";
import {useSheetDismiss} from "../hooks/use-sheet-dismiss";
import {useDialogFocus} from "../hooks/use-dialog-focus";
import {useLanguage} from "./LanguageProvider";
import type {MessageLead} from "./MessagesCenter";

type Wallpaper = "color" | "gradient" | "photo";
type Appearance = {wallpaper: Wallpaper; blur: boolean};
type Preferences = Appearance & {pins: number[]};
const defaults: Preferences = {pins: [], wallpaper: "gradient", blur: false};

function readPreferences(key: string): Preferences {
  try {
    const saved = JSON.parse(window.localStorage.getItem(key) || "{}");
    return {
      pins: Array.isArray(saved.pins) ? saved.pins.filter(Number.isSafeInteger) : [],
      wallpaper: saved.wallpaper === "color" || saved.wallpaper === "photo" ? saved.wallpaper : "gradient",
      blur: saved.blur === true
    };
  } catch { return defaults; }
}

export function useConversationPreferences(workspace: string, member: string) {
  const key = "pacifica:messages:view:" + JSON.stringify([workspace, member]);
  const [prefs, setPrefs] = useState(defaults);
  const current = useRef(defaults);
  useEffect(() => {
    const restore = () => { current.current = readPreferences(key); setPrefs(current.current); };
    restore();
    function sync(event: StorageEvent) { if (event.key === key || event.key === null) restore(); }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key]);
  function update(change: (previous: Preferences) => Preferences) {
    const result = change(current.current);
    current.current = result;
    setPrefs(result);
    try { window.localStorage.setItem(key, JSON.stringify(result)); } catch { /* Available for the current visit. */ }
  }
  return {prefs,
    togglePin: (id: number) => update(previous => ({...previous, pins: previous.pins.includes(id) ? previous.pins.filter(pin => pin !== id) : [...previous.pins, id]})),
    saveAppearance: (appearance: Appearance) => update(previous => ({...previous, ...appearance}))
  };
}

export function ConversationDialog({title, onClose, actions, children}: {title: string; onClose: () => void; actions:(dismiss:()=>void)=>ReactNode; children: ReactNode}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const dismiss = useSheetDismiss(ref, onClose);
  useDialogFocus(ref, true, dismiss);
  return createPortal(<div className="conversation-scrim" onClick={event => { if (event.target === event.currentTarget) dismiss(); }}>
    <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} className="conversation-sheet">
      <h2 id={titleId}>{title}</h2>{children}{actions(dismiss)}
    </div>
  </div>, document.querySelector(".app-shell") || document.body);
}

export function RecipientPicker({leads, channel, onChoose, onClose}: {
  leads: MessageLead[]; channel: "sms" | "email"; onChoose: (lead: MessageLead) => void; onClose: () => void
}) {
  const {t} = useLanguage();
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(50);
  const needle = query.trim().toLocaleLowerCase();
  const matches = leads.filter(lead => [lead.name, lead.phone, lead.email].some(value => value?.toLocaleLowerCase().includes(needle)));
  return <ConversationDialog title={t("New message")} onClose={onClose} actions={dismiss => <button type="button" onClick={dismiss}>{t("Cancel")}</button>}>
    <label className="conversation-recipient-search">{t("To")}<input type="search" value={query} placeholder={t("Search clients")}
      onChange={event => {setQuery(event.target.value); setLimit(50);}} /></label>
    <div className="conversation-recipient-list">
      {matches.slice(0, limit).map(lead => <button type="button" key={lead.id} onClick={() => onChoose(lead)}>
        <strong>{lead.name}</strong><small>{(channel === "sms" ? lead.phone : lead.email) || t("Contact details")}</small>
      </button>)}
      {!matches.length && <p role="status">{t("No matching clients")}</p>}
      {matches.length > limit && <button type="button" onClick={() => setLimit(limit + 50)}>{t("Show more")}</button>}
    </div>
  </ConversationDialog>;
}

export function WallpaperPicker({value, onSave, onClose}: {value: Appearance; onSave: (next: Appearance) => void; onClose: () => void}) {
  const {t} = useLanguage();
  const [appearance, setAppearance] = useState<Appearance>({wallpaper: value.wallpaper, blur: value.blur});
  return <ConversationDialog title={t("Conversation wallpaper")} onClose={onClose} actions={dismiss =>
    <div className="conversation-sheet-actions"><button type="button" onClick={dismiss}>{t("Cancel")}</button><button type="button" onClick={() => onSave(appearance)}>{t("Done")}</button></div>}>
    <div className="wallpaper-preview" aria-hidden="true" data-wallpaper={appearance.wallpaper} data-blur={appearance.blur}>
      <span className="wallpaper-backdrop" />
      <div className="wallpaper-sample"><span>{t("Are we still on for today?")}</span><span>{t("Yes, see you soon.")}</span></div>
      <div className="wallpaper-composer">{t("Write a message…")}</div>
    </div>
    <div className="wallpaper-options" role="group" aria-label={t("Conversation wallpaper")}>
      {(["color", "gradient", "photo"] as const).map((mode, index) => <button type="button" key={mode} aria-pressed={appearance.wallpaper === mode}
        onClick={() => setAppearance({...appearance, wallpaper: mode})}>{t(["Color", "Gradient", "Photo"][index])}</button>)}
    </div>
    <label className="wallpaper-blur"><input type="checkbox" checked={appearance.blur} onChange={event => setAppearance({...appearance, blur: event.target.checked})}/>{t("Blur wallpaper")}</label>
  </ConversationDialog>;
}
