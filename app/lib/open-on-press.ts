import type {MouseEvent,PointerEvent} from "react";

let opened:EventTarget|null=null;

/** Lists that select on press, like Mail on a Mac: a mouse opens the row on the way down instead of on release. Touch
 *  (which may be the start of a scroll), the keyboard and assistive technology still use the click. */
export function openOnPress(open:()=>void){
  return {
    onPointerDown:(event:PointerEvent<HTMLElement>)=>{
      opened=null;
      if(event.pointerType==="mouse"&&event.button===0&&!event.ctrlKey){opened=event.currentTarget;open()}
    },
    onClick:(event:MouseEvent<HTMLElement>)=>{const done=opened===event.currentTarget;opened=null;if(!done)open()},
  };
}
