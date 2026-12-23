import test from 'node:test'; import assert from 'node:assert/strict';
import { HandTracker, OneEuro, region } from '../extension/gesture.js';
export function hand(x, y, gap) { // knuckle at board x,y; gap = pinch ratio
  const kx = 1 - (0.35 + x * 0.3), ky = 0.35 + y * 0.3, lm = Array.from({ length: 21 }, () => ({ x: kx, y: ky }));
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
  const at = (x, size) => { const lm = hand(.5, .5, 1); for (const i of [5, 9, 13, 17]) lm[i] = { x, y: .5 }; return new HandTracker({ size }).update(lm, 0, 4 / 3).x; };
  assert.equal(at(.5, .5), .5); assert.equal(at(.25, .5), 1); assert.equal(at(.9, .5), 0); assert.ok(Math.abs(at(.4, .4) - .75) < 1e-9);
});
test('default smoothing: steady at rest, quick across the board', () => {
  const play = (h, xs) => xs.map((x, i) => h.update(hand(x, .5, 1), i * 33, 4 / 3).x);
  const shaky = Array.from({ length: 90 }, (_, i) => .5 + (i % 2 ? .02 : -.02));
  const spread = s => { const o = play(new HandTracker({ smoothing: s }), shaky).slice(45); return Math.max(...o) - Math.min(...o); };
  assert.ok(spread(.6) < .008, 'shake ' + spread(.6)); assert.ok(spread(.6) < spread(0));
  const o = play(new HandTracker(), [...Array(10).fill(.1), ...Array(6).fill(0).map((_, i) => .1 + .8 * (i + 1) / 6), ...Array(40).fill(.9)]);
  const settle = (o.findIndex(x => x > .9 - 1 / 16) - 15) * 33;
  console.log('shake', spread(.6).toFixed(4), 'was', '0.04 raw; settle ms', settle); assert.ok(settle > 0 && settle < 350);
});
test('a hand nudge while opening does not shift the drop', () => {
  const h = new HandTracker({ smoothing: 0 }); let t = 0; const go = (x, g) => h.update(hand(x, .5, g), t += 33, 4 / 3);
  for (let i = 0; i < 20; i++) go(.5, .1);
  go(.56, .5); const e = go(.62, .6);
  assert.equal(e.event, 'up'); assert.ok(Math.abs(e.x - .5) < .01);
});
test('box can be moved and never leaves the picture', () => {
  const h = new HandTracker({ size: .3 }); h.center = { x: .3, y: .7 };
  const lm = hand(.5, .5, 1); for (const i of [5, 9, 13, 17]) lm[i] = { x: .3, y: .7 };
  const p = h.update(lm, 0, 16 / 9); assert.ok(Math.abs(p.x - .5) < 1e-9 && Math.abs(p.y - .5) < 1e-9);
  const R = region(.4, { x: 0, y: 2 }); assert.deepEqual([R.x0, R.y1], [0, 1]);
  const W = region(.3, undefined, 16 / 9); assert.ok(Math.abs((W.x1 - W.x0) * 16 / 9 - .4) < 1e-9); // same real width as on 4:3
});
