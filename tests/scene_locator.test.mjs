import test from 'node:test';
import assert from 'node:assert/strict';
import { boxCorners } from '../docs/web/navy/core.mjs';
import { EDGES, sceneProjection } from '../docs/web/navy/mira_render.mjs';
import { layoutTarget } from '../docs/web/navy/scene_locator.mjs';

const labelSize = Object.freeze({ width: 84, height: 22 });

test('a box projected entirely behind the near plane has no locator', () => {
  assert.equal(layoutTarget(Array(8).fill(null), 320, 180, labelSize), null);
});

// Representative input, projected by the same functions that draw a publisher cuboid.
function smallBox(width, height) {
  const box = { tx_m: 6, ty_m: -8, tz_m: 1, length_m: 4.2, width_m: 1.8, height_m: 1.6,
    qw: Math.cos(.35), qx: 0, qy: 0, qz: Math.sin(.35) };
  const camera = { target: { x: 0, y: 0, z: 0 }, distance: 180, yaw: -.9, elevation: .4 };
  return Object.freeze(boxCorners(box, true).map(sceneProjection(camera, width, height).point).map(Object.freeze));
}

function onWire(p, corners) {
  return EDGES.some(([i, j]) => {
    const a = corners[i], b = corners[j];
    if (!a || !b) return false;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    return len > 0 && Math.abs(Math.hypot(p.x-a.x, p.y-a.y) + Math.hypot(p.x-b.x, p.y-b.y) - len) < 1e-8;
  });
}

test('a tiny projected source box gets legible brackets without moving its wire anchor', () => {
  const corners = smallBox(360, 180);
  const target = layoutTarget(corners, 360, 180, labelSize);
  assert.ok(target, 'the projected wire is visible');
  const { anchor, bounds: b } = target;
  assert.ok(onWire(anchor, corners), 'anchor must touch a source edge, not a face or its center');
  assert.ok(corners.every(p => p.x >= b.left && p.x <= b.right && p.y >= b.top && p.y <= b.bottom));
  for (const span of [b.right - b.left, b.bottom - b.top]) assert.ok(span >= 18 && span <= 24);
  assert.deepEqual(layoutTarget(corners, 360, 180, labelSize), target, 'deterministic with frozen source input');
});

const point = (x, y, depth = 4) => ({ x, y, depth });
function loneEdge(a, b, j = 4) {
  const corners = Array(8).fill(null);
  corners[0] = a; corners[j] = b;
  return corners;
}

test('even with no on-screen vertices, brackets follow only the visible part of a crossing wire', () => {
  const a = point(-20, -140), b = point(160, 220);
  for (const corners of [loneEdge(a, b), loneEdge(b, a)]) {
    // y = 2x − 100: the rendered segment enters at (50, 0) and exits at (80, 60).
    const target = layoutTarget(corners, 100, 60, labelSize);
    assert.ok(target, 'there is a visible source segment');
    assert.ok(onWire(target.anchor, corners));
    assert.ok(target.anchor.x >= 50 && target.anchor.x <= 80 && target.anchor.y >= 0 && target.anchor.y <= 60);
    const { left, top, right, bottom } = target.bounds;
    assert.ok(left >= 44 && left <= 50 && right >= 80 && right <= 86, 'do not pad the off-screen endpoints');
    assert.equal(top, 0); assert.equal(bottom, 60);
  }
});

test('offscreen wires, corner-only contact and face diagonals never generate a marker', () => {
  for (const [why, corners] of [
    ['offscreen', loneEdge(point(-40, 30), point(-3, 32))],
    ['bounding box intersects but wire misses', loneEdge(point(-20, 12), point(12, -20))],
    ['touches viewport only at origin', loneEdge(point(-20, 20), point(20, -20))],
    ['two nonadjacent corners are not an edge', loneEdge(point(15, 20), point(80, 30), 3)],
    ['collapsed point', Array(8).fill(point(40, 40))],
    ['face encloses viewport, all edges outside', Array.from({ length: 8 }, (_, i) =>
      point(i & 1 ? 160 : -60, i & 2 ? 120 : -60))],
  ]) assert.equal(layoutTarget(corners, 100, 60, labelSize), null, why);
});

test('invalid or near-clipped endpoints cannot fabricate edges or hide another valid edge', () => {
  const a = point(25, 20, .25), b = point(42, 28, .25);
  const good = loneEdge(a, b, 1), target = layoutTarget(good, 120, 80, labelSize);
  assert.ok(target, 'the projector includes its near plane');
  for (const bad of [null, point(5, 4, .249), point(5, 4, -1), point(50, 1, NaN),
    point(Infinity, 4), point(50, NaN), { x: '50', y: 1, depth: 4 }, { x: 50, y: 1 }]) {
    assert.equal(layoutTarget(loneEdge(a, bad), 120, 80, labelSize), null);
    const mixed = [...good]; mixed[4] = bad;
    assert.deepEqual(layoutTarget(mixed, 120, 80, labelSize), target);
  }
});

test('missing corners and unusable viewport dimensions produce no decoration', () => {
  const edge = loneEdge(point(20, 20), point(50, 30));
  for (const [w, h] of [[0, 80], [-40, 30], [120, NaN], [Infinity, 80], [120, '80']])
    assert.equal(layoutTarget(edge, w, h, labelSize), null);
  for (const corners of [null, undefined, {}, []]) assert.equal(layoutTarget(corners, 120, 80, labelSize), null);
});

const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
function checkLabel({ label, leader, anchor }, w, h, size) {
  assert.ok(label, 'a readable label fits');
  assert.ok(label.left >= 4 && label.right <= w - 4 && label.top >= 4 && label.bottom <= h - 4);
  assert.ok(Math.abs(label.right - label.left - size.width) < 1e-8);
  assert.ok(Math.abs(label.bottom - label.top - size.height) < 1e-8);
  assert.ok(leader, 'the label has a leader endpoint');
  assert.ok(leader.x >= label.left && leader.x <= label.right && leader.y >= label.top && leader.y <= label.bottom);
  assert.ok(leader.x === label.left || leader.x === label.right || leader.y === label.top || leader.y === label.bottom);
  if (anchor.x < label.left || anchor.x > label.right || anchor.y < label.top || anchor.y > label.bottom) {
    assert.deepEqual(leader, { x: Math.max(label.left, Math.min(anchor.x, label.right)),
      y: Math.max(label.top, Math.min(anchor.y, label.bottom)) }, 'leader touches the label side facing the wire');
  }
}

test('a fitting label stays inside the viewport and clear of the selected brackets', () => {
  const w = 360, h = 180;
  for (const corners of [smallBox(w, h), loneEdge(point(1, 2), point(4, 3)),
    loneEdge(point(w - 3, h - 8), point(w, h - 1))]) {
    const target = layoutTarget(corners, w, h, labelSize);
    checkLabel(target, w, h, labelSize);
    assert.ok(!overlaps(target.label, target.bounds));
  }
});

test('the label finds a free fractional CSS-pixel slot between static badges on a narrow canvas', () => {
  const w = 164, h = 110, size = Object.freeze({ width: 60.5, height: 20.25 });
  const corners = Object.freeze(loneEdge(point(9, 76), point(14, 82)).map(Object.freeze));
  // Only one placement fits. Neither a viewport corner nor a fixed offset from the box can find it.
  const badges = Object.freeze([
    { left: 0, right: 58.75, top: 0, bottom: h }, { left: 119.25, right: w, top: 0, bottom: h },
    { left: 0, right: w, top: 0, bottom: 31.5 }, { left: 0, right: w, top: 51.75, bottom: h },
  ].map(Object.freeze));
  const plain = layoutTarget(corners, w, h, size), target = layoutTarget(corners, w, h, size, badges);
  checkLabel(target, w, h, size);
  assert.ok(badges.every(b => !overlaps(target.label, b)));
  assert.ok(!overlaps(target.label, target.bounds));
  assert.deepEqual(target.anchor, plain.anchor);
  assert.deepEqual(target.bounds, plain.bounds, 'moving the label must not move the target');
});

test('no badge-free space or unusable label size hides only the label and leader', () => {
  const w = 88, h = 70, corners = loneEdge(point(65, 50), point(70, 51));
  const size = { width: 40, height: 18 };
  const { anchor, bounds } = layoutTarget(corners, w, h, size);
  const full = [{ left: 0, right: w, top: 0, bottom: h }];
  for (const [s, obstacles] of [[size, full], [{ width: 110, height: 20 }, []], [{ width: 40, height: 80 }, []],
    [null, []], [{ width: NaN, height: 20 }, []], [{ width: 30, height: 0 }, []]])
    assert.deepEqual(layoutTarget(corners, w, h, s, obstacles), { anchor, bounds, label: null, leader: null });
});

test('when the wire bounds span the canvas, the label keeps its actual anchor exposed if possible', () => {
  const w = 128, h = 84;
  const corners = Array.from({ length: 8 }, (_, i) => point(i & 1 ? w + 20 : -20, i & 2 ? h - 6 : 10));
  const target = layoutTarget(corners, w, h, labelSize);
  checkLabel(target, w, h, labelSize);
  assert.ok(overlaps(target.label, target.bounds), 'no label-sized space exists outside the bracket');
  const { anchor, label } = target;
  assert.ok(anchor.x < label.left || anchor.x > label.right || anchor.y < label.top || anchor.y > label.bottom,
    'there is still room to expose the source anchor');
});

test('if the only fitting label contains the anchor, the leader still terminates on the border', () => {
  const w = 96, h = 34, corners = loneEdge(point(40, 17), point(56, 17));
  const target = layoutTarget(corners, w, h, labelSize);
  checkLabel(target, w, h, labelSize);
  assert.ok(overlaps(target.label, target.bounds));
});
