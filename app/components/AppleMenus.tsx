"use client";
/**
 * Apple-style pop-up menus for every <select> in Pacifica.
 *
 * A mouse or pen click on a select opens a glass menu with a checkmark on the
 * chosen item (like macOS and iPadOS pop-up buttons) instead of the browser's
 * own list. The real <select> stays in the page and keeps its value, so React
 * state, forms, keyboard use and screen readers work exactly as before: picking
 * an item sets the select's value and fires the same "change" event a person
 * would. Touch keeps the device's own picker (the iPhone wheel is already Apple).
 * Add data-native-menu to a select to opt out.
 */
import Icon from "./Icon";
import {useEffect, useRef, useState} from "react";
import {createPortal} from "react-dom";

type Item = {kind:"option"; label:string; value:string; disabled:boolean; index:number} | {kind:"group"; label:string};
type Open = {select:HTMLSelectElement; items:Item[]; left:number; top:number; width:number; maxHeight:number; above:boolean};

function itemsOf(select:HTMLSelectElement):Item[] {
  const items:Item[] = [];
  let index = 0;
  for (const child of Array.from(select.children)) {
    if (child instanceof HTMLOptGroupElement) {
      items.push({kind:"group", label:child.label});
      for (const option of Array.from(child.children)) if (option instanceof HTMLOptionElement && !option.hidden)
        items.push({kind:"option", label:option.label || option.text, value:option.value, disabled:option.disabled || child.disabled, index:index++});
      continue;
    }
    if (child instanceof HTMLOptionElement && !child.hidden)
      items.push({kind:"option", label:child.label || child.text, value:child.value, disabled:child.disabled, index:index++});
  }
  return items;
}

/** Sets a select the way a person picking an option does, so React's onChange runs. */
export function chooseOption(select:HTMLSelectElement, value:string) {
  if (select.value === value) return;
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, value);
  select.dispatchEvent(new Event("input", {bubbles:true}));
  select.dispatchEvent(new Event("change", {bubbles:true}));
}

function place(select:HTMLSelectElement, items:Item[]):Open {
  const box = select.getBoundingClientRect(), gap = 6, margin = 12;
  const below = window.innerHeight - box.bottom - margin, above = box.top - margin;
  const wanted = Math.min(items.length * 34 + 12, 420);
  const flip = below < Math.min(wanted, 220) && above > below;
  const width = Math.max(box.width, 200);
  const left = Math.min(Math.max(margin, box.left), window.innerWidth - width - margin);
  return {select, items, width, left, above:flip, maxHeight:Math.max(120, Math.min(420, flip ? above - gap : below - gap)),
    top:flip ? box.top - gap : box.bottom + gap};
}

export default function AppleMenus() {
  const [open, setOpen] = useState<Open|null>(null);
  const [active, setActive] = useState(-1);
  const menu = useRef<HTMLDivElement|null>(null);

  useEffect(() => {
    const down = (event:PointerEvent) => {
      if (event.button !== 0 || event.pointerType === "touch") return;
      const target = event.target;
      if (!(target instanceof HTMLSelectElement) || target.multiple || target.size > 1 || target.disabled || target.hasAttribute("data-native-menu")) return;
      event.preventDefault();
      target.focus({preventScroll:true});
      const items = itemsOf(target);
      if (!items.some(item=>item.kind === "option")) return;
      setOpen(current => current?.select === target ? null : place(target, items));
      setActive(items.findIndex(item=>item.kind === "option" && item.value === target.value));
    };
    // Chrome opens the native list on mousedown, which follows pointerdown.
    const mouse = (event:MouseEvent) => {
      const target = event.target;
      if (event.button === 0 && target instanceof HTMLSelectElement && !target.multiple && target.size <= 1 && !target.hasAttribute("data-native-menu") && (event as MouseEvent & {sourceCapabilities?:{firesTouchEvents?:boolean}}).sourceCapabilities?.firesTouchEvents !== true) event.preventDefault();
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("mousedown", mouse, true);
    return () => { document.removeEventListener("pointerdown", down, true); document.removeEventListener("mousedown", mouse, true); };
  }, []);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(null);
    const outside = (event:PointerEvent) => {
      if (menu.current?.contains(event.target as Node) || event.target === open.select) return;
      close();
    };
    const key = (event:KeyboardEvent) => {
      const options = open.items.map((item,index)=>({item,index})).filter(({item})=>item.kind === "option" && !item.disabled);
      if (event.key === "Escape" || event.key === "Tab") { if (event.key === "Escape") event.preventDefault(); close(); open.select.focus(); return; }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const at = options.findIndex(({index})=>index === active);
        const next = event.key === "ArrowDown" ? Math.min(options.length - 1, at + 1) : Math.max(0, at < 0 ? options.length - 1 : at - 1);
        setActive(options[next]?.index ?? -1);
        return;
      }
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        const item = open.items[active];
        if (item?.kind === "option" && !item.disabled) chooseOption(open.select, item.value);
        close(); open.select.focus();
      }
    };
    const moved = (event:Event) => { if (!menu.current?.contains(event.target as Node)) close(); };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", key, true);
    window.addEventListener("scroll", moved, true);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", key, true);
      window.removeEventListener("scroll", moved, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    };
  }, [open, active]);

  useEffect(() => { menu.current?.querySelector<HTMLElement>("[data-active=true]")?.scrollIntoView({block:"nearest"}); }, [active, open]);

  if (!open) return null;
  const selected = open.select.value;
  return createPortal(<div ref={menu} className="apple-menu" role="listbox" aria-label={open.select.getAttribute("aria-label") || open.select.labels?.[0]?.textContent || "Options"}
    data-above={open.above || undefined}
    style={{left:open.left, minWidth:open.width, maxHeight:open.maxHeight, ...(open.above ? {bottom:window.innerHeight - open.top} : {top:open.top})}}>
    {open.items.map((item,index)=>item.kind === "group"
      ? <div key={"g"+index} className="apple-menu-group" role="presentation">{item.label}</div>
      : <button key={"o"+index} type="button" role="option" aria-selected={item.value === selected} disabled={item.disabled}
          data-active={index === active || undefined} onPointerEnter={()=>setActive(index)}
          onClick={()=>{ chooseOption(open.select, item.value); setOpen(null); open.select.focus(); }}>
          <span className="apple-menu-check" aria-hidden="true">{item.value === selected ? <Icon name="check" size={16}/> : null}</span>
          <span>{item.label}</span>
        </button>)}
  </div>, document.body);
}
