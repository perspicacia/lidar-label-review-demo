function validRect(r) {
  return r && [r.left, r.top, r.right, r.bottom].every(Number.isFinite) &&
    r.left < r.right && r.top < r.bottom;
}

// Canvas-local CSS pixels. Keep the anchor visible, then minimize summed overlap; corner order breaks ties.
export function chooseInsetCorner(width, height, photoWidth, photoHeight, options = {}) {
  if (![width, height, photoWidth, photoHeight].every(n => Number.isFinite(n) && n > 0)) return 'tl';
  const { target = null, anchor = null, obstacles = [], gap: requestedGap } = options ?? {};
  const gap = Number.isFinite(requestedGap) && requestedGap >= 0 ? requestedGap : 6;
  const regions = [target, ...(Array.isArray(obstacles) ? obstacles : [])].filter(validRect);
  const hasAnchor = Number.isFinite(anchor?.x) && Number.isFinite(anchor?.y);
  let best = 'tl', bestCovered = true, bestArea = Infinity;
  for (const corner of ['tl', 'tr', 'bl', 'br']) {
    // Score only the visible part of the CSS-docked photo, even when it exceeds the canvas.
    const leftSide = corner[1] === 'l', topSide = corner[0] === 't';
    const left = leftSide ? gap : Math.max(0, width - gap - photoWidth);
    const right = leftSide ? Math.min(width, gap + photoWidth) : width - gap;
    const top = topSide ? gap : Math.max(0, height - gap - photoHeight);
    const bottom = topSide ? Math.min(height, gap + photoHeight) : height - gap;
    let area = 0;
    for (const r of regions) {
      const w = Math.max(0, Math.min(right, r.right) - Math.max(left, r.left));
      const h = Math.max(0, Math.min(bottom, r.bottom) - Math.max(top, r.top));
      area += w * h;
    }
    const covered = hasAnchor && anchor.x >= left && anchor.x <= right &&
      anchor.y >= top && anchor.y <= bottom;
    if (!covered && area === 0) return corner;
    if ((!covered && bestCovered) || (covered === bestCovered && area < bestArea)) {
      best = corner;
      bestCovered = covered;
      bestArea = area;
    }
  }
  return best;
}
