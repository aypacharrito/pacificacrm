export type Box = {x:number; y:number; width:number; height:number};

/** A carrier site is a native view drawn on top of the page, so nothing in the page can sit over it.
 *  When the floating Cove window overlaps it, give the site the biggest part of its area that Cove
 *  doesn't cover (left, right, above or below Cove), so both stay visible. */
export function avoidBox(box:Box, cover:Box|null|undefined):Box {
  if (!cover || cover.width <= 0 || cover.height <= 0) return box;
  const right = box.x + box.width, bottom = box.y + box.height;
  const left = Math.max(box.x, cover.x), top = Math.max(box.y, cover.y);
  const coverRight = Math.min(right, cover.x + cover.width), coverBottom = Math.min(bottom, cover.y + cover.height);
  if (coverRight <= left || coverBottom <= top) return box;
  const options:Box[] = [
    {x:box.x, y:box.y, width:left - box.x, height:box.height},
    {x:coverRight, y:box.y, width:right - coverRight, height:box.height},
    {x:box.x, y:box.y, width:box.width, height:top - box.y},
    {x:box.x, y:coverBottom, width:box.width, height:bottom - coverBottom},
  ];
  return options.reduce((best, next) => next.width * next.height > best.width * best.height ? next : best);
}
