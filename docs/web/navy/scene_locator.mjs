// Screen-space decoration only. All coordinates and sizes are in canvas-local CSS pixels.
const BRACKET_MIN = 20, BRACKET_PAD = 3, MARGIN = 6, GAP = 8;
const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
const positive = n => Number.isFinite(n) && n > 0;
// sceneProjection returns null below its 0.25 m near plane; paintSourceWire skips a missing endpoint.
const projected = p => p && Number.isFinite(p.x) && Number.isFinite(p.y) &&
  Number.isFinite(p.depth) && p.depth >= .25;

// Intersect the segment's parameter interval with both viewport axes before making any decorations.
function clipEdge(a, b, width, height) {
  if (!projected(a) || !projected(b)) return null;
  const dx = b.x - a.x, dy = b.y - a.y;
  let enter = 0, exit = 1;
  for (const [start, delta, limit] of [[a.x, dx, width], [a.y, dy, height]]) {
    if (delta === 0) {
      if (start < 0 || start > limit) return null;
    } else {
      const t0 = -start / delta, t1 = (limit - start) / delta;
      enter = Math.max(enter, Math.min(t0, t1));
      exit = Math.min(exit, Math.max(t0, t1));
      if (enter >= exit) return null;
    }
  }
  const at = t => ({ x: clamp(a.x + t * dx, 0, width), y: clamp(a.y + t * dy, 0, height) });
  return [at(enter), at(exit)];
}

function bracketRange(low, high, limit) {
  const span = high - low;
  const size = Math.min(limit, Math.max(BRACKET_MIN, span + 2 * BRACKET_PAD));
  const start = clamp(low - (size - span) / 2, 0, limit - size);
  return [start, start + size];
}

const validRect = r => r && [r.left, r.top, r.right, r.bottom].every(Number.isFinite) &&
  r.left < r.right && r.top < r.bottom;
const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const withGap = r => ({ left: r.left - GAP, top: r.top - GAP, right: r.right + GAP, bottom: r.bottom + GAP });

function placeLabel(anchor, bounds, width, height, size, obstacles) {
  const { width: w, height: h } = size ?? {};
  if (!positive(w) || !positive(h) || w > width - 2 * MARGIN || h > height - 2 * MARGIN) return null;
  const badges = Array.isArray(obstacles) ? obstacles.filter(validRect) : [];
  const point = { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y };
  // Badges are absolute. Prefer clear brackets, then a clear anchor if the bounds fill the view.
  const avoid = [withGap(bounds), bounds, withGap(point), point];
  const maxX = width - MARGIN - w, maxY = height - MARGIN - h;
  const preferredX = clamp(anchor.x - w / 2, MARGIN, maxX), preferredY = clamp(anchor.y - h - GAP, MARGIN, maxY);
  const xs = new Set([preferredX, MARGIN, maxX]), ys = new Set([preferredY, MARGIN, maxY]);
  // A free slot can be slid up/left until it touches a rectangle or the margin. Include those
  // contact positions, not just the four corners of the viewport or a few offsets from the anchor.
  for (const r of [...avoid, ...badges]) {
    xs.add(clamp(r.left - w, MARGIN, maxX)).add(clamp(r.right, MARGIN, maxX));
    ys.add(clamp(r.top - h, MARGIN, maxY)).add(clamp(r.bottom, MARGIN, maxY));
  }
  let best = null, bestTier = Infinity, shortest = Infinity;
  for (const left of xs) for (const top of ys) {
    const label = { left, top, right: left + w, bottom: top + h };
    if (badges.some(r => overlaps(label, r))) continue;
    let tier = 0;
    while (tier < avoid.length && overlaps(label, avoid[tier])) tier++;
    const distance = Math.hypot(left - preferredX, top - preferredY);
    if (tier < bestTier || (tier === bestTier && distance < shortest)) {
      best = label; bestTier = tier; shortest = distance;
      if (tier === 0 && distance === 0) return best;
    }
  }
  return best;
}

// Nearest perimeter point, including the case where a cramped label must cover the anchor.
function facingEdge(anchor, { left, top, right, bottom }) {
  const x = clamp(anchor.x, left, right), y = clamp(anchor.y, top, bottom);
  const edgeX = x - left < right - x ? left : right, edgeY = y - top < bottom - y ? top : bottom;
  return Math.abs(x - edgeX) < Math.abs(y - edgeY) ? { x: edgeX, y } : { x, y: edgeY };
}

// No visible wire => null. A visible wire keeps its anchor/brackets even when no label fits.
export function layoutTarget(corners, width, height, labelSize, obstacles = []) {
  if (!Array.isArray(corners) || !positive(width) || !positive(height)) return null;
  let left = width, right = 0, top = height, bottom = 0, longest = 0, anchor = null;
  // In boxCorners order, the signs of x/y/z occupy bits 1/2/4. Flip one to visit a wire edge.
  for (let i = 0; i < 8; i++) for (const bit of [1, 2, 4]) {
    if (i & bit) continue;
    const segment = clipEdge(corners[i], corners[i | bit], width, height);
    if (!segment) continue;
    const [a, b] = segment;
    const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
    if (!length) continue;
    left = Math.min(left, a.x, b.x); right = Math.max(right, a.x, b.x);
    top = Math.min(top, a.y, b.y); bottom = Math.max(bottom, a.y, b.y);
    if (length > longest) {
      longest = length;
      anchor = { x: a.x + dx / 2, y: a.y + dy / 2 };
    }
  }
  if (!anchor) return null;
  [left, right] = bracketRange(left, right, width);
  [top, bottom] = bracketRange(top, bottom, height);
  const bounds = { left, top, right, bottom };
  const label = placeLabel(anchor, bounds, width, height, labelSize, obstacles);
  const leader = label && facingEdge(anchor, label);
  return { anchor, bounds, label, leader };
}
