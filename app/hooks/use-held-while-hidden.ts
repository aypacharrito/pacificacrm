import {startTransition,useEffect,useState} from "react";

/**
 * Returns `value` while `visible`. While hidden, returns the value it last caught up to.
 *
 * Views that stay mounted behind `hidden` (Messages, Pacifica AI) still re-render on every contact
 * edit. Feeding their list memos the held value lets those memos skip work while the person is busy
 * elsewhere. The held value catches up once things are quiet for `idleMs`, as a low-priority update
 * that typing interrupts, so opening the view later is still instant. Keep live values for refs and
 * background work.
 */
export function useHeldWhileHidden<T>(value:T,visible:boolean,idleMs=1500):T{
  const [held,setHeld]=useState(value);
  // Storing information from an earlier render: React re-renders this component right away
  // with the updated state, before committing.
  if(visible&&held!==value)setHeld(value);
  useEffect(()=>{
    if(visible||held===value)return;
    const timer=window.setTimeout(()=>startTransition(()=>setHeld(value)),idleMs);
    return()=>window.clearTimeout(timer);
  },[visible,held,value,idleMs]);
  return visible?value:held;
}
