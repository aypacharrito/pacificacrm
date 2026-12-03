import {flushSync} from "react-dom";

function visibleRows() {
  const rows = new Map<string,{node:HTMLElement; rect:DOMRect; label:string}>();
  for (const node of document.querySelectorAll<HTMLElement>("[data-contact-row]")) {
    const rect = node.getBoundingClientRect();
    if (!rect.height || rect.bottom <= 0 || rect.top >= window.innerHeight) continue;
    rows.set(node.dataset.contactRow!, {node,rect,label:node.querySelector("[data-contact-label]")?.textContent || ""});
  }
  return rows;
}

/** Commit immediately, then animate only the visible contacts that changed position. */
export function moveContactRows(commit:()=>void) {
  if (!window.matchMedia?.("(prefers-reduced-motion: no-preference)").matches || !HTMLElement.prototype.animate) {
    commit();
    return;
  }
  const before = visibleRows();
  flushSync(commit);
  const after = visibleRows();
  const options = {duration:190, easing:"cubic-bezier(.2,.8,.2,1)"};
  for (const [id,{node,rect}] of after) {
    const previous = before.get(id);
    if (!previous) node.animate([{opacity:0,translate:"-8px 0"},{opacity:1,translate:"0 0"}],options);
    else if (Math.abs(previous.rect.top - rect.top) > 1) {
      node.animate([{translate:"0 " + (previous.rect.top - rect.top) + "px"},{translate:"0 0"}],options);
    }
  }
  for (const [id,{rect,label}] of before) {
    if (after.has(id) || !label) continue;
    const trace = document.createElement("div");
    trace.className = "contact-removal-trace";
    trace.setAttribute("aria-hidden","true");
    trace.inert = true;
    trace.textContent = label;
    Object.assign(trace.style,{left:rect.left+"px",top:rect.top+"px",width:rect.width+"px",height:rect.height+"px"});
    document.body.append(trace);
    const exit = trace.animate([{opacity:1,translate:"0 0"},{opacity:0,translate:"-16px 0"}],{duration:150,easing:"ease-in"});
    exit.finished.then(()=>trace.remove(),()=>trace.remove());
  }
}
