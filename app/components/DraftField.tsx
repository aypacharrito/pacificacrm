"use client";
import {useCallback,useEffect,useRef,useState,type InputHTMLAttributes,type TextareaHTMLAttributes} from "react";

/**
 * Keeps what the person is typing in local state and hands it to `onCommit` after a short pause,
 * on blur and on unmount. Committing a contact field re-renders the whole workspace, so doing it on
 * every keystroke made typing in notes lag behind the keyboard.
 *
 * Give the field a `key` for the record it edits (for example the contact id), so a pending draft is
 * always committed to the record it was typed into.
 */
export function useDraftValue(value:string,onCommit:(value:string)=>void,delay=350){
  const [draft,setDraft]=useState(value);
  const [base,setBase]=useState(value);
  const [dirty,setDirty]=useState(false);
  // Follow changes made elsewhere (a sync, an AI edit) unless the person has uncommitted typing.
  if(base!==value){setBase(value);if(!dirty)setDraft(value)}
  const commitRef=useRef(onCommit);
  useEffect(()=>{commitRef.current=onCommit});
  const timer=useRef<number|undefined>(undefined);
  const pending=useRef<string|null>(null);
  const flush=useCallback(()=>{
    window.clearTimeout(timer.current);timer.current=undefined;
    const next=pending.current;if(next===null)return;
    pending.current=null;setDirty(false);commitRef.current(next);
  },[]);
  useEffect(()=>flush,[flush]);
  const change=useCallback((next:string)=>{
    setDraft(next);setDirty(true);pending.current=next;
    window.clearTimeout(timer.current);timer.current=window.setTimeout(flush,delay);
  },[delay,flush]);
  return {draft,change,flush};
}

type InputProps=Omit<InputHTMLAttributes<HTMLInputElement>,"value"|"onChange">&{value:string;onCommit:(value:string)=>void};
export function DraftInput({value,onCommit,onBlur,...rest}:InputProps){
  const {draft,change,flush}=useDraftValue(value,onCommit);
  return <input {...rest} value={draft} onChange={event=>change(event.target.value)} onBlur={event=>{flush();onBlur?.(event)}}/>;
}

type TextareaProps=Omit<TextareaHTMLAttributes<HTMLTextAreaElement>,"value"|"onChange">&{value:string;onCommit:(value:string)=>void};
export function DraftTextarea({value,onCommit,onBlur,...rest}:TextareaProps){
  const {draft,change,flush}=useDraftValue(value,onCommit);
  return <textarea {...rest} value={draft} onChange={event=>change(event.target.value)} onBlur={event=>{flush();onBlur?.(event)}}/>;
}
