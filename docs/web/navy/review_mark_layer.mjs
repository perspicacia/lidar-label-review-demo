// Screen-space decoration only: these symbols never participate in 3D picking.
const NS = 'http://www.w3.org/2000/svg';
const R = 9;
export function badgePosition(corners, width, height, blocked = [], occupied = []) {
  const visible = corners.filter(p => p && p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height)
    .sort((a,b) => a.y - b.y || a.x - b.x);
  // Keep the badge against an actual vertex; never clamp a distant box to the viewport.
  for (const offset of [-R-2, R+2]) for (const p of visible) {
    const x = p.x, y = p.y + offset;
    if (x-R < 1 || y-R < 1 || x+R > width-1 || y+R > height-1) continue;
    if (blocked.some(b => x+R >= b.left && x-R <= b.right && y+R >= b.top && y-R <= b.bottom)) continue;
    if (occupied.some(q => Math.abs(q.x-x) < 2*R+2 && Math.abs(q.y-y) < 2*R+2)) continue;
    return { x, y, anchorY: p.y };
  }
  return null;
}

// Reuse nodes while panning. The selected object gets first choice of an anchor.
export function paintReviewMarks(layer, candidates, width, height, blocked) {
  const nodes = new Map([...layer.children].map(el => [el.dataset.reviewId, el]));
  const placed = [];
  let crowded = 0;
  for (const { id, symbol, corners } of candidates) {
    const p = badgePosition(corners, width, height, blocked, placed);
    if (!p) {
      if (corners.some(c => c && c.x >= 0 && c.x <= width && c.y >= 0 && c.y <= height)) crowded++;
      continue;
    }
    placed.push(p);
    let g = nodes.get(id);
    if (!g) {
      g = layer.ownerDocument.createElementNS(NS, 'g'); g.dataset.reviewId = id;
      const stem = layer.ownerDocument.createElementNS(NS, 'path'); stem.setAttribute('class','review-mark-stem');
      const icon = layer.ownerDocument.createElementNS(NS, 'use');
      g.append(stem,icon); layer.append(g);
    }
    g.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`);
    g.firstElementChild.setAttribute('d', `M0,0 V${p.anchorY-p.y}`);
    if (g.dataset.mark !== symbol) {
      g.dataset.mark = symbol;
      g.lastElementChild.setAttribute('href', symbol === 'hold' ? '#review-icon-hold' : '#review-icon-check');
    }
    nodes.delete(id);
  }
  for (const stale of nodes.values()) stale.remove();
  return crowded;
}
