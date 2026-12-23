import test from 'node:test'; import assert from 'node:assert/strict';
import { HandTracker, OneEuro } from '../extension/gesture.js';
export function hand(x, y, gap) { // knuckle at board x,y; gap = pinch ratio
  const kx = 1 - (0.25 + x * 0.5), ky = 0.25 + y * 0.5, lm = Array.from({ length: 21 }, () => ({ x: kx, y: ky }));
  lm[0] = { x: kx, y: ky + 0.2 }; lm[9] = { x: kx, y: ky }; lm[4] = { x: kx, y: ky - 0.1 }; lm[8] = { x: kx, y: ky - 0.1 - gap * 0.2 };
  return lm;
}
const run = (h, gaps, t0 = 0) => gaps.map((g, i) => h.update(hand(.5, .5, g), t0 + i * 33, 4 / 3)?.event);
test('pinch grabs once and releases once', () => assert.deepEqual(run(new HandTracker(), [1, .1, .1, .1, .1, 1, 1, 1]), [null, null, 'down', null, null, null, 'up', null]));
test('in-between gap and one-frame glitches never flicker', () => {
  assert.ok(run(new HandTracker(), [1, .35, .1, .35, .1, 1]).every(e => !e));
  assert.equal(run(new HandTracker(), [.1, .1, .35, .4, 1, .35, 1, .3]).filter(Boolean).join(), 'down');
});
test('short dropout keeps the grab, long one cancels', () => {
  const h = new HandTracker(); run(h, [.1, .1]);
  assert.equal(h.update(null, 200, 1).pinched, true);
  assert.equal(h.update(null, 700, 1).event, 'lost'); assert.equal(h.update(null, 800, 1), null);
});
test('filter cuts jitter and still settles', () => {
  const f = new OneEuro(); let out = [];
  for (let i = 0; i < 90; i++) out.push(f.filter(.5 + (i % 2 ? .01 : -.01), i * 33));
  const s = out.slice(30); assert.ok(Math.max(...s) - Math.min(...s) < .012);
  for (let i = 90; i < 105; i++) out.push(f.filter(.9, i * 33)); assert.ok(Math.abs(out.at(-1) - .9) < .02);
});
test('position is mirrored, scaled and clamped', () => {
  const at = (x, size) => { const lm = hand(.5, .5, 1); lm[5] = { x, y: .5 }; return new HandTracker({ size }).update(lm, 0, 1).x; };
  assert.equal(at(.5, .5), .5); assert.equal(at(.25, .5), 1); assert.equal(at(.9, .5), 0); assert.ok(Math.abs(at(.4, .4) - .75) < 1e-9);
});
