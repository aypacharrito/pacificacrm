"use client";

import Icon from "./Icon";
import {useRef, useState, type PointerEvent} from "react";
import {useSheetDismiss} from "../hooks/use-sheet-dismiss";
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
  const drag = useRef<{id:number; y:number; height:number; min:number; max:number} | null>(null);
  const suppressClick = useRef(false);
  const dismiss = useSheetDismiss(ref, onClose);
  useDialogFocus(ref, true, dismiss);
  function startDrag(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0 || !ref.current) return;
    suppressClick.current = false;
    const viewport = window.visualViewport?.height || window.innerHeight;
    const rem = parseFloat(window.getComputedStyle(document.documentElement).fontSize) || 16;
    drag.current = {id:event.pointerId, y:event.clientY, height:ref.current.getBoundingClientRect().height,
      min:Math.min(viewport * .46, rem * 25), max:Math.min(viewport * .85, rem * 48)};
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }
  function moveDrag(event: PointerEvent<HTMLButtonElement>) {
    const gesture = drag.current, panel = ref.current;
    if (!gesture || gesture.id !== event.pointerId || !panel) return;
    const travel = gesture.y - event.clientY;
    if (Math.abs(travel) < 5 && !suppressClick.current) return;
    suppressClick.current = true;
    panel.dataset.dragging = "true";
    panel.style.setProperty("--tray-height", Math.min(gesture.max,Math.max(gesture.min,gesture.height + travel)) + "px");
  }
  function endDrag(event: PointerEvent<HTMLButtonElement>, cancelled: boolean) {
    const gesture = drag.current, panel = ref.current;
    if (!gesture || gesture.id !== event.pointerId || !panel) return;
    drag.current = null;
    const travel = gesture.y - event.clientY;
    if (!cancelled && Math.abs(travel) > 28) {
      suppressClick.current = true;
      setExpanded(travel > 0);
    }
    delete panel.dataset.dragging;
    panel.style.removeProperty("--tray-height");
  }
  return <div className="composer-tray-screen" onClick={event => {if (event.target === event.currentTarget) dismiss();}}>
    <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t("Message attachments")} className="composer-tray" data-expanded={expanded} data-menu={!category}>
      {category && <button className="tray-handle" type="button" aria-label={t(expanded ? "Collapse tray" : "Expand tray")} aria-expanded={expanded}
        onPointerDown={startDrag} onPointerMove={moveDrag}
        onPointerCancel={event => endDrag(event, true)} onPointerUp={event => endDrag(event, false)}
        onClick={event => {
          if (event.detail === 0 || !suppressClick.current) setExpanded(value => !value);
          suppressClick.current = false;
        }}><span/></button>}
      <div className="tray-categories" role="group" aria-label={t("Message attachments")}>{categories.map((item, i) =>
        <button type="button" key={item} aria-pressed={category === item} disabled={recording && item !== "Audio"} onClick={() => setCategory(item)}>
          <span aria-hidden="true"><Icon name={["image", "file", "smile", "mic"][i]}/></span>{t(item)}
        </button>)}</div>
      {category && <div className="tray-content" key={category}>
        {category === "Emoji" ? <div className="tray-emoji">{emojis.map(emoji => <button key={emoji} type="button" aria-label={t("Insert") + " " + emoji}
          onClick={() => onEmoji(emoji)}>{emoji}</button>)}</div> :
          category === "Audio" ? <VoiceMessageRecorder active disabled={busy || disabled} onBusyChange={state => {setRecording(state); onBusy(state);}}
            onAttach={onAudio}/> : <button className="tray-file-action" type="button" disabled={busy || disabled} onClick={() => onChoose(category === "Photos")}>
            {t(category === "Photos" ? "Choose photos" : "Choose files")}</button>}
      </div>}
      <button type="button" className="tray-done" onClick={dismiss}>{t("Done")}</button>
    </div>
  </div>;
}
