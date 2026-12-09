// Canvas-local border boxes in CSS pixels. A moving edge never pulls its opposite edge along.
const gap = 6;
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const reach = (start,size,side,span) => side < 0 ? start+size-gap : side > 0 ? span-gap-start : span-2*gap;
function axis(start, size, side, delta, span, minimum, maximum) {
  const end = span-gap, room = end-gap, min = Math.min(room,minimum), max = clamp(maximum,min,room);
  if (side < 0) {
    const fixed = clamp(start+size,gap+min,end);
    const length = clamp(size-delta,min,Math.min(max,fixed-gap));
    return [fixed-length,length];
  }
  if (side > 0) {
    const fixed = clamp(start,gap,end-min);
    return [fixed,clamp(size+delta,min,Math.min(max,end-fixed))];
  }
  const length = clamp(size,min,max);
  return [clamp(start,gap,end-length),length];
}

export const containsPin = (r,p) => p && p.x >= r.left && p.x <= r.left+r.width && p.y >= r.top && p.y <= r.top+r.height;

export function clearDock(box, view, first, pin) {
  const berth = (corner,width) => ({corner,width,height:box.height,
    left:corner.endsWith('r') ? view.width-gap-width : gap, top:corner.startsWith('b') ? view.height-gap-box.height : gap});
  // At maximum width the two sides share exactly one seam. Give that pixel to a newly selected pin.
  for (const width of [box.width,Math.min(box.width,Math.max(92,box.width-1))]) {
    for (const corner of [first,'tl','tr','bl','br']) {
      const candidate = berth(corner,width);
      if (!containsPin(candidate,pin)) return candidate;
    }
  }
  return berth(first,box.width); // No clear berth at the physical minima in a tiny viewport.
}

// Clip only an edge crossing the pin from the last clear rectangle (including diagonal pulls).
function stop(side, delta, start, size, prior, priorSize, pin) {
  if (side > 0 && pin > prior+priorSize) return Math.min(delta,Math.max(prior+priorSize,pin-1)-start-size);
  if (side < 0 && pin < prior) return Math.max(delta,Math.min(prior,pin+1)-start);
  return delta;
}

// Measure the caption/header after choosing the width: the title can wrap on this very move.
export function resizeWindow(start, edge, dx, dy, view, minimumHeightAt, pin=null, prior=start) {
  if (!(view.width > 2*gap && view.height > 2*gap)) return null;
  const horizontal = edge.includes('w') ? -1 : edge.includes('e') ? 1 : 0;
  const vertical = edge.includes('n') ? -1 : edge.includes('s') ? 1 : 0;
  const maxW = (view.width-2*gap)/2, maxH = view.height-2*gap;
  const room = Math.min(maxH,reach(start.top,start.height,vertical,view.height),horizontal && !vertical ? start.height : maxH);
  function shape(mx,my) {
    const x = min => axis(start.left,start.width,horizontal,mx,view.width,min,maxW);
    let [left,width] = x(92), minH = minimumHeightAt(width);

    if (minH > room) {
      // On a short canvas a narrower caption may not fit at *any* allowed height. Stop at
      // its actual wrapping boundary before sacrificing the opposite edge or the photo action.
      let lo = width, hi = Math.min(maxW,reach(start.left,start.width,horizontal,view.width));
      if (hi > lo && minimumHeightAt(hi) <= room) {
        while (hi-lo > .5) { const mid = (lo+hi)/2; if (minimumHeightAt(mid) <= room) hi=mid; else lo=mid; }
        [left,width] = x(hi);
      }
      minH = minimumHeightAt(width);
    }
    const [top,height] = axis(start.top,start.height,vertical,my,view.height,minH,maxH);
    return {left,top,width,height};
  }
  const next = shape(dx,dy);
  if (!containsPin(next,pin)) return next;
  return shape(stop(horizontal,dx,start.left,start.width,prior.left,prior.width,pin.x),
    stop(vertical,dy,start.top,start.height,prior.top,prior.height,pin.y));
}
