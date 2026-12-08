function validRect(r) {
  return r && [r.left, r.top, r.right, r.bottom].every(Number.isFinite) &&
    r.left < r.right && r.top < r.bottom;
}

const corners = ['tl','tr','bl','br'];

// Canvas-local CSS pixels. Protect the anchor, then the fixed controls, then minimize other overlap.
export function chooseInsetCorner(width, height, photoWidth, photoHeight, options = {}) {
  if (![width, height, photoWidth, photoHeight].every(n => Number.isFinite(n) && n > 0)) return 'tl';
  const { target = null, anchor = null, obstacles = [], controls, preferred, gap: requestedGap } = options ?? {};
  const gap = Number.isFinite(requestedGap) && requestedGap >= 0 ? requestedGap : 6;
  const regions = [target, ...(Array.isArray(obstacles) ? obstacles : [])].filter(validRect);
  const hasAnchor = Number.isFinite(anchor?.x) && Number.isFinite(anchor?.y);
  let best = 'tl', bestCovered = true, bestControls = Infinity, bestArea = Infinity;
  const order = corners.includes(preferred) ? [preferred,...corners.filter(c=>c!==preferred)] : corners;
  for (const corner of order) {
    // Score only the visible part of the CSS-docked photo, even when it exceeds the canvas.
    const leftSide = corner[1] === 'l', topSide = corner[0] === 't';
    const left = leftSide ? gap : Math.max(0, width - gap - photoWidth);
    const right = leftSide ? Math.min(width, gap + photoWidth) : width - gap;
    const top = topSide ? gap : Math.max(0, height - gap - photoHeight);
    const bottom = topSide ? Math.min(height, gap + photoHeight) : height - gap;
    const overlap = r => Math.max(0, Math.min(right, r.right) - Math.max(left, r.left)) *
      Math.max(0, Math.min(bottom, r.bottom) - Math.max(top, r.top));
    const controlArea = validRect(controls) ? overlap(controls) : 0;
    const area = regions.reduce((sum, r) => sum + overlap(r), 0);
    const covered = hasAnchor && anchor.x >= left && anchor.x <= right &&
      anchor.y >= top && anchor.y <= bottom;
    if (!covered && controlArea === 0 && area === 0) return corner;
    if ((!covered && bestCovered) || (covered === bestCovered &&
        (controlArea < bestControls || (controlArea === bestControls && area < bestArea)))) {
      best = corner;
      bestCovered = covered;
      bestControls = controlArea;
      bestArea = area;
    }
  }
  return best;
}
