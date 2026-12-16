import {useEffect, useRef, useState, type PointerEvent, type KeyboardEvent} from 'react';

type Point = {x:number;y:number};
type Bounds = {left:number;top:number;right:number;bottom:number};
const size = 52;
const clamp = (n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));
function place(point:Point | undefined,b:Bounds) {
  return {
    x:clamp(point?.x ?? b.right-size-8,b.left,b.right-size),
    y:clamp(point?.y ?? b.bottom-size-8,b.top,b.bottom-size)
  };
}
export default function useCovePosition(scope:string) {
  const storage = 'pacifica.cove.position.'+scope;
  const [bounds,resize] = useState<Bounds>();
  const [point,set] = useState<Point | undefined>(()=>{
    if(typeof window==='undefined')return;
    try {
      const saved = JSON.parse(localStorage.getItem(storage)||'null');
      if(Number.isFinite(saved?.x)&&Number.isFinite(saved?.y))return saved as Point;
    } catch { /* Default corner. */ }
  });
  const drag = useRef<{id:number;start:Point;initial:Point;last:Point} | null>(null);
  const moved = useRef(false);
  useEffect(()=>{
    const v = window.visualViewport;
    function measure() {
      const x=v?.offsetLeft||0,y=v?.offsetTop||0;
      const w=v?.width||window.innerWidth,h=v?.height||window.innerHeight;
      const inset=window.innerWidth<=800 && h>440 && window.innerHeight-h<100 ? 84 : 10;
      resize({left:x+10,top:y+(h>400?60:8),right:x+w-10,bottom:y+h-inset});
    }
    measure();
    window.addEventListener('resize',measure);
    v?.addEventListener('resize',measure);
    v?.addEventListener('scroll',measure);
    return ()=>{
      window.removeEventListener('resize',measure);
      v?.removeEventListener('resize',measure);
      v?.removeEventListener('scroll',measure);
    };
  },[storage]);
  function save(pos:Point){
    set(pos);
    try {localStorage.setItem(storage,JSON.stringify(pos))} catch { /* Session only. */ }
  }
  const current = bounds && place(point,bounds);
  const events = {
    onPointerDown(e:PointerEvent<HTMLButtonElement>){
      if(!current||!e.isPrimary||e.button!==0)return;
      moved.current=false;
      drag.current={id:e.pointerId,start:{x:e.clientX,y:e.clientY},initial:current,last:current};
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove(e:PointerEvent<HTMLButtonElement>){
      const d=drag.current;
      if(!bounds||!d||d.id!==e.pointerId)return;
      const x=e.clientX-d.start.x,y=e.clientY-d.start.y;
      if(!moved.current&&Math.hypot(x,y)<6)return;
      moved.current=true;
      d.last=place({x:d.initial.x+x,y:d.initial.y+y},bounds);
      set(d.last);
    },
    onPointerUp(e:PointerEvent<HTMLButtonElement>){
      const d=drag.current;
      if(d?.id!==e.pointerId)return;
      if(moved.current)save(d.last);
      drag.current=null;
    },
    onLostPointerCapture(){drag.current=null},
    onKeyDown(e:KeyboardEvent<HTMLButtonElement>){
      if(!current||!bounds||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home'].includes(e.key))return;
      e.preventDefault();
      const dx=e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0;
      const dy=e.key==='ArrowUp'?-1:e.key==='ArrowDown'?1:0;
      save(place(e.key==='Home'?undefined:{x:current.x+dx*24,y:current.y+dy*24},bounds));
    }
  };
  if(!bounds||!current)return {events,moved};
  const {x,y}=current;
  const width=Math.min(370,bounds.right-bounds.left);
  const above=y-bounds.top-6,below=bounds.bottom-y-size-6;
  const overlay=Math.max(above,below)<260;
  const panel={
    width,left:clamp(x+size-width,bounds.left,bounds.right-width),
    maxHeight:overlay?bounds.bottom-bounds.top:Math.max(above,below),
    ...(overlay?{bottom:window.innerHeight-bounds.bottom}:above>=below?{bottom:window.innerHeight-y+6}:{top:y+size+6})
  };
  return {events,moved,icon:{left:x,top:y},panel};
}