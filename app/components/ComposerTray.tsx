"use client";

import {useRef, useState} from "react";
import {useDialogFocus} from "../hooks/use-dialog-focus";
import {useLanguage} from "./LanguageProvider";
import VoiceMessageRecorder from "./VoiceMessageRecorder";

type Category = "Photos" | "Files" | "Emoji" | "Audio";
const categories: Category[] = ["Photos", "Files", "Emoji", "Audio"];

export default function ComposerTray({emojis, onEmoji, onChoose, onAudio, onBusy, onClose, busy, disabled}: {
  emojis: string[]; onEmoji: (value: string) => void; onChoose: (photos: boolean) => void;
  onAudio: (file: File) => Promise<boolean>; onBusy: (busy: boolean) => void;
  onClose: () => void; busy: boolean; disabled: boolean
}) {
  const {t} = useLanguage();
  const [category, setCategory] = useState<Category | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [recording, setRecording] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const startY = useRef<number | null>(null);
  useDialogFocus(ref, true, onClose);
  return <div className="composer-tray-screen" onClick={event => {if (event.target === event.currentTarget) onClose();}}>
    <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t("Message attachments")} className="composer-tray" data-expanded={expanded} data-menu={!category}>
      {category && <button className="tray-handle" type="button" aria-label={t(expanded ? "Collapse tray" : "Expand tray")} aria-expanded={expanded}
        onPointerDown={event => {startY.current = event.clientY; event.currentTarget.setPointerCapture?.(event.pointerId);}}
        onPointerCancel={() => {startY.current = null;}}
        onPointerUp={event => {
          if (startY.current === null) return;
          const distance = event.clientY - startY.current;
          startY.current = null;
          if (Math.abs(distance) > 28) {setExpanded(distance < 0); event.currentTarget.dataset.dragged = "true";}
        }}
        onClick={event => {if (!event.currentTarget.dataset.dragged) setExpanded(!expanded); delete event.currentTarget.dataset.dragged;}}><span/></button>}
      <div className="tray-categories" role="group" aria-label={t("Message attachments")}>{categories.map((item, i) =>
        <button type="button" key={item} aria-pressed={category === item} disabled={recording && item !== "Audio"} onClick={() => setCategory(item)}>
          <span aria-hidden="true">{["▧", "▤", "☺", "♩"][i]}</span>{t(item)}
        </button>)}</div>
      {category && <div className="tray-content" key={category}>
        {category === "Emoji" ? <div className="tray-emoji">{emojis.map(emoji => <button key={emoji} type="button" aria-label={t("Insert") + " " + emoji}
          onClick={() => onEmoji(emoji)}>{emoji}</button>)}</div> :
          category === "Audio" ? <VoiceMessageRecorder active disabled={busy || disabled} onBusyChange={state => {setRecording(state); onBusy(state);}}
            onAttach={onAudio}/> : <button className="tray-file-action" type="button" disabled={busy || disabled} onClick={() => onChoose(category === "Photos")}>
            {t(category === "Photos" ? "Choose photos" : "Choose files")}</button>}
      </div>}
      <button type="button" className="tray-done" onClick={onClose}>{t("Done")}</button>
    </div>
  </div>;
}
