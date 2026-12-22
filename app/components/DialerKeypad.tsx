"use client";

import Icon from "./Icon";
import { useEffect, useRef } from "react";
import { isCallDigit, isTypingTarget, keypadCharFromKey } from "../lib/call-digits";

type Props = {
  muted?:boolean;
  onMute?:()=>void;
  connected: boolean;
  dialing: boolean;
  phoneReady: boolean;
  number: string;
  sentDigits: string;
  feedback: { message: string; error: boolean };
  onNumberChange: (number: string) => void;
  onDigits: (digits: string) => void;
  onCall: () => void;
};
const keys = [["1", ""], ["2", "ABC"], ["3", "DEF"], ["4", "GHI"], ["5", "JKL"], ["6", "MNO"], ["7", "PQRS"], ["8", "TUV"], ["9", "WXYZ"], ["*", ""], ["0", "+"], ["#", ""]];

/** Is a modal (dialog, drawer, menu) open on top of the dialer? Keys belong to it then. */
function modalOpen() {
  return [...document.querySelectorAll<HTMLElement>('dialog[open],[aria-modal="true"],[role="menu"]')].some(element => element.getClientRects().length > 0);
}

export default function DialerKeypad(props: Props) {
  const padRef = useRef<HTMLElement>(null);
  const latest = useRef(props);
  useEffect(() => { latest.current = props; });
  // Physical keyboard and number pad: type a number (or send touch tones on a call) without clicking the box first.
  useEffect(() => {
    function visible() { const pad = padRef.current; return Boolean(pad && pad.isConnected && pad.getClientRects().length && !pad.closest("[hidden],[inert]")); }
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.isComposing || !visible()) return;
      const active = document.activeElement as HTMLElement | null;
      if (isTypingTarget(active) || modalOpen()) return;
      const p = latest.current;
      const insidePad = Boolean(active && padRef.current?.contains(active));
      const char = keypadCharFromKey(event.key, event.code);
      if (p.dialing) {
        if (!char || !isCallDigit(char)) return;
        event.preventDefault();
        if (!event.repeat) p.onDigits(char);
        return;
      }
      if (char) {
        event.preventDefault();
        if (char === "+") { if (!p.number) p.onNumberChange("+"); return; }
        p.onDigits(char);
        return;
      }
      if (event.key === "Backspace" || event.key === "Delete") {
        if (!p.number) return;
        event.preventDefault();
        p.onNumberChange(p.number.slice(0, -1));
        return;
      }
      // Enter calls the typed number; on another focused button (outside the pad) Enter keeps its own meaning.
      if ((event.key === "Enter" || event.code === "NumpadEnter") && (insidePad || !active || active === document.body)) {
        if (!p.phoneReady || p.number.replace(/\D/g, "").length < 7) return;
        event.preventDefault();
        p.onCall();
      }
    }
    function onPaste(event: ClipboardEvent) {
      if (!visible() || isTypingTarget(document.activeElement as HTMLElement | null) || modalOpen()) return;
      const text = (event.clipboardData?.getData("text") || "").trim();
      const p = latest.current;
      if (!text || !/^[0-9+*#() .-]+$/.test(text)) return;
      event.preventDefault();
      if (p.dialing) p.onDigits(text.replace(/[^0-9*#]/g, ""));
      else p.onNumberChange(text.replace(/[^0-9+*#() -]/g, ""));
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("paste", onPaste);
    return () => { window.removeEventListener("keydown", onKeyDown); window.removeEventListener("paste", onPaste); };
  }, []);
  return <aside ref={padRef} id="dialer-keypad" className={`phone-pad side-pad ${props.dialing ? "phone-active" : ""}`} aria-label="Phone keypad"
    onKeyDown={event => {
      if (!props.dialing || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing || !isCallDigit(event.key)) return;
      event.preventDefault();
      if (!event.repeat) props.onDigits(event.key);
    }}>
    <header><span><i/> {props.connected ? "Call keypad" : "Keypad"}</span><span className="pad-tools">{props.connected&&props.onMute&&<button type="button" aria-pressed={Boolean(props.muted)} onClick={props.onMute}>{props.muted?"Unmute":"Mute"}</button>}<small>{props.connected ? "LIVE" : props.dialing ? "CONNECTING" : props.phoneReady ? "READY" : "SETUP"}</small></span></header>
    <div className="number-display">
      <label htmlFor="manual-dial-number">{props.dialing ? "Touch tones" : "Number to call"}</label>
      <div className="number-input-shell"><input id="manual-dial-number" type="tel" inputMode="tel" autoComplete="off"
        aria-label={props.dialing ? "Touch tones: type numbers, star or pound" : "Phone number to call"}
        aria-describedby="keypad-feedback" value={props.dialing ? props.sentDigits : props.number} readOnly={props.dialing}
        onKeyDown={event => { if (event.key === "Enter" && !props.dialing) props.onCall(); }}
        onPaste={event => {
          if (!props.dialing) return;
          event.preventDefault();
          const digits = event.clipboardData.getData("text").replace(/\s/g, "");
          props.onDigits(digits);
        }}
        onChange={event => props.onNumberChange(event.target.value.replace(/[^0-9+*#() -]/g, ""))}
        placeholder={props.dialing ? "Type or press keys" : "Enter a number"}/></div>
    </div>
    <div className="key-grid">{keys.map(([digit, letters]) => <button key={digit} type="button" aria-label={props.dialing ? `Send ${digit}` : `Key ${digit}`} onClick={() => props.onDigits(digit)}><b>{digit}</b><small>{letters}</small></button>)}</div>
    <p id="keypad-feedback" className={`keypad-feedback ${props.feedback.error ? "error" : ""}`} role="status" aria-live="polite">
      {props.feedback.message || (props.connected ? "" : props.dialing ? "Waiting for the call to connect…" : "")}
    </p>
    {!props.dialing && <div className="phone-actions"><button className="erase" type="button" aria-label="Delete last digit" onClick={() => props.onNumberChange(props.number.slice(0, -1))} disabled={!props.number}><Icon name="backspace" size={22}/></button><button className="phone-call" type="button" aria-label="Call entered number" title={props.phoneReady ? "Call now" : "Phone setup is required"} onClick={props.onCall} disabled={!props.phoneReady || props.number.replace(/\D/g, "").length < 7}>Call now</button></div>}
  </aside>;
}
