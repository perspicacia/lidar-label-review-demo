import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseInsetCorner } from '../docs/web/navy/camera_inset_layout.mjs';

const rect = (left, top, right, bottom) => ({ left, top, right, bottom });
const choose = options => chooseInsetCorner(100, 80, 30, 20, options);

test('an unobstructed photo docks in the upper left', () => {
  assert.equal(choose(), 'tl');
});

test('only positive overlap at the CSS inset displaces the photo', () => {
  const target = rect(36, 10, 42, 18); // At the default gap the photo ends at x=36.
  assert.equal(choose({ target }), 'tl');
  assert.equal(choose({ target, gap: 6.5 }), 'tr');
  assert.equal(choose({ target: rect(1, 1, 4, 4), gap: 0 }), 'tr');
});

test('the first corner clear of the selection and every badge wins', () => {
  const target = rect(10, 10, 20, 18);
  const topRight = rect(70, 10, 80, 18);
  const bottomLeft = rect(10, 60, 20, 68);
  assert.equal(choose({ target, obstacles: [topRight] }), 'bl');
  const options = Object.freeze({ target, obstacles: Object.freeze([bottomLeft, topRight]) });
  assert.equal(choose(options), 'br');
  assert.equal(choose(options), 'br');
});

test('when every corner intersects a huge selection, least overlap wins', () => {
  const target = rect(-1e12, -1e12, 70, 60);
  assert.equal(choose({ target }), 'br');
  // If the selection fills the entire view, only the badge distinguishes corners.
  assert.equal(choose({ target: rect(-1e12, -1e12, 1e12, 1e12), obstacles: [rect(0, 0, 100, 40)] }), 'bl');
});

test('keeping the selected anchor visible outranks a smaller overlap', () => {
  const target = rect(35, 25, 100, 80);
  assert.equal(choose({ target }), 'tl'); // Just one square pixel of the selection.
  assert.equal(choose({ target, anchor: { x: 35.5, y: 25.5 } }), 'bl');
  assert.equal(choose({ anchor: { x: 6, y: 6 } }), 'tr'); // On the photo border.
});

test('only the on-screen portion of an oversized photo can obstruct the view', () => {
  const big = options => chooseInsetCorner(100, 80, 120, 100, options);
  assert.equal(big({ target: rect(101, 10, 118, 20), anchor: { x: 105, y: 15 } }), 'tl');
  // Every corner covers this anchor, but only the upper-left photo hides the visible part of the badge.
  assert.equal(big({ anchor: { x: 50, y: 40 }, obstacles: [rect(97, 77, 130, 150)] }), 'tr');
});

test('malformed regions and anchors are ignored without discarding valid badges', () => {
  const invalid = [rect(6, 6, Infinity, 26), rect('6', 6, 36, 26), rect(36, 26, 6, 6),
    rect(6, 6, 6, 26), rect(6, NaN, 36, 26), {}, null];
  for (const target of invalid) assert.equal(choose({ target }), 'tl');
  const badge = rect(10, 10, 20, 20);
  assert.equal(choose({ target: {}, obstacles: [...invalid, badge] }), 'tr');
  assert.equal(choose({ anchor: { x: '8', y: 10 }, obstacles: {} }), 'tl');
  assert.equal(choose({ target: badge, obstacles: null }), 'tr');
  assert.equal(choose(null), 'tl');
});

test('invalid canvas or photo dimensions use the default corner', () => {
  for (const axis of [0, 1, 2, 3]) {
    for (const value of [NaN, Infinity, 0, -1, '100', null]) {
      const sizes = [100, 80, 30, 20];
      sizes[axis] = value;
      assert.equal(chooseInsetCorner(...sizes, { target: rect(6, 6, 30, 25) }), 'tl', `size[${axis}]=${value}`);
    }
  }
});

test('an invalid gap falls back to six CSS pixels, not zero', () => {
  const target = rect(30, 10, 34, 16);
  for (const gap of [NaN, Infinity, -2, '6', null]) assert.equal(choose({ target, gap }), 'tr');
  assert.equal(choose({ target, gap: 0 }), 'tl');
});
