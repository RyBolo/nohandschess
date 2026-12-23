import test from 'node:test'; import assert from 'node:assert/strict';
import { HandPair, HandTracker, OneEuro, isFist, pinchRatio, region } from '../extension/gesture.js';
export function hand(x, y, gap) { // knuckle at board x,y; gap = pinch ratio
  const kx = 1 - (0.35 + x * 0.3), ky = 0.35 + y * 0.3, lm = Array.from({ length: 21 }, () => ({ x: kx, y: ky }));
  lm[0] = { x: kx, y: ky + 0.2 }; lm[9] = { x: kx, y: ky }; lm[4] = { x: kx, y: ky - 0.1 }; lm[8] = { x: kx, y: ky - 0.1 - gap * 0.2 };
  for (const [tip, joint] of [[8, 6], [12, 10], [16, 14], [20, 18]]) { lm[joint] = { x: kx, y: ky - .05 }; if (tip !== 8) lm[tip] = { x: kx, y: ky - .15 }; }
  return lm;
}
function fist(x, y) { const lm = hand(x, y, .1), w = lm[0]; for (const i of [4, 8, 12, 16, 20]) lm[i] = { x: w.x, y: w.y - .12 }; return lm; }
const run = (h, gaps, t0 = 0) => gaps.map((g, i) => h.update(hand(.5, .5, g), t0 + i * 33, 4 / 3)?.event);
test('pinch grabs once and releases once', () => assert.deepEqual(run(new HandTracker(), [1, .1, .1, .1, .1, 1, 1, 1]), [null, null, null, 'down', null, null, 'up', null]));
test('in-between gap and one-frame glitches never flicker', () => {
  assert.ok(run(new HandTracker(), [1, .35, .1, .35, .1, 1]).every(e => !e));
  assert.equal(run(new HandTracker(), [.1, .1, .1, .35, .4, 1, .35, 1, .3]).filter(Boolean).join(), 'down');
});
test('short dropout keeps the grab, long one cancels', () => {
  const h = new HandTracker(); run(h, [.1, .1, .1]);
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
const still = (h, n, x = .5, g = 1, t0 = 0) => { let r; for (let i = 0; i < n; i++) r = h.update(hand(x, .5, g), t0 + i * 33, 4 / 3); return r; };
test('a glitch or second hand cannot yank the cursor', () => {
  const h = new HandTracker(); still(h, 10);
  const far = hand(.5, .5, 1).map(p => ({ x: p.x - .4, y: p.y }));
  for (const t of [330, 363]) assert.ok(Math.abs(h.update(far, t, 4 / 3).x - .5) < .01);
  assert.ok(Math.abs(still(h, 1, .5, 1, 396).x - .5) < .01);
  let last; for (let t = 429; t < 900; t += 33) last = h.update(far, t, 4 / 3); // a real move to a new place is accepted
  assert.ok(last.x > .99); // smoothing approaches the target gradually
});
test('blur while moving fast does not drop the piece, a real release does', () => {
  const h = new HandTracker(); still(h, 5, .1, .1); let t = 165; const go = (x, g) => h.update(hand(x, .5, g), t += 33, 4 / 3);
  const ev = [[.25, .1], [.4, .1], [.55, .7], [.7, .7], [.85, .1], [.9, .1]].map(([x, g]) => go(x, g).event);
  assert.ok(ev.every(e => !e) && h.pinched);
  assert.ok(Array.from({ length: 8 }, () => go(.9, .8).event).includes('up'));
});
test('3D view stops a tilted hand from looking pinched', () => {
  const lm = hand(.5, .5, .1), world = hand(.5, .5, .1).map(p => ({ ...p, z: 0 })); world[8].z = .15;
  assert.ok(pinchRatio(lm, 4 / 3) < .28); assert.ok(pinchRatio(lm, 4 / 3, world) > .4);
});
test('fist never grabs, and opening it does not either', () => {
  const h = new HandTracker(); let t = 0; const go = lm => h.update(lm, t += 33, 4 / 3).event, ev = [];
  assert.ok(isFist(fist(.5, .5), 4 / 3)); assert.ok(!isFist(hand(.5, .5, .1), 4 / 3));
  for (let i = 0; i < 4; i++) ev.push(go(hand(.5, .5, 1)));
  for (let i = 0; i < 10; i++) ev.push(go(fist(.5, .5)));
  for (let i = 0; i < 4; i++) ev.push(go(hand(.5, .5, .2))); // uncurling, thumb still near index
  assert.ok(ev.every(e => !e)); assert.ok(h.fist);
  for (let i = 0; i < 3; i++) go(hand(.5, .5, 1));
  assert.ok([1, 2, 3, 4].map(() => go(hand(.5, .5, .1))).includes('down')); // a real pinch works again
});
test('pinch with the other fingers tucked in still grabs', () => {
  const h = new HandTracker(), lm = hand(.5, .5, .1); for (const i of [12, 16, 20]) lm[i] = { x: lm[0].x, y: lm[0].y - .1 };
  assert.ok([0, 33, 66, 99].map(t => h.update(lm, t, 4 / 3).event).includes('down'));
});
test('squeezing into a fist while holding keeps the piece', () => {
  const h = new HandTracker(); let t = 0; for (let i = 0; i < 5; i++) h.update(hand(.5, .5, .1), t += 33, 4 / 3);
  for (let i = 0; i < 10; i++) assert.equal(h.update(fist(.5, .5), t += 33, 4 / 3).pinched, true);
});
const both = (h, t, list) => { const i = h.focus(list, t, 4 / 3); return { i, r: h.update(list[i], t, 4 / 3) }; };
test('active hand keeps priority outside the box until the other hand enters it', () => {
  const h = new HandTracker(); let t = 0; const go = (n, ...l) => { let o; for (let k = 0; k < n; k++) o = both(h, t += 33, l); return o; };
  assert.equal(go(5, hand(.5, .5, 1), hand(-.9, .5, 1)).i, 0);
  for (let x = .5; x < 1.6; x += .1) assert.equal(go(1, hand(-.9, .5, 1), hand(x, .5, 1)).i, 1); // leaves; list order changes too
  const out = go(10, hand(1.6, .5, 1), hand(-.9, .5, 1)); assert.equal(out.i, 0); assert.ok(out.r.x > .95);
  const sw = go(6, hand(1.6, .5, 1), hand(.3, .5, 1)); assert.equal(sw.i, 1); assert.ok(Math.abs(sw.r.x - .3) < .02);
  assert.equal(go(10, hand(.8, .5, 1), hand(.3, .5, 1)).i, 1); // old hand coming back doesn't steal it
});
test('no switch while holding, and a new hand must open before grabbing', () => {
  const h = new HandTracker(); let t = 0; const ev = []; const go = (n, ...l) => { let o; for (let k = 0; k < n; k++) { o = both(h, t += 33, l); if (o.r?.event) ev.push(o.r.event); } return o; };
  go(5, hand(.5, .5, .1)); for (let x = .5; x < 1.6; x += .1) go(1, hand(x, .5, .1));
  assert.equal(go(10, hand(1.6, .5, .1), hand(.3, .5, 1)).i, 0); assert.deepEqual(ev, ['down']);
  go(6, hand(1.6, .5, 1), hand(.3, .5, .1)); assert.deepEqual(ev, ['down', 'up']); // released, then focus moves to a pinched hand
  assert.equal(go(6, hand(1.6, .5, 1), hand(.3, .5, .1)).i, 1); assert.deepEqual(ev, ['down', 'up']);
  go(4, hand(1.6, .5, 1), hand(.3, .5, 1)); go(4, hand(1.6, .5, 1), hand(.3, .5, .1)); assert.deepEqual(ev, ['down', 'up', 'down']);
});
test('if the active hand vanishes, the other takes over', () => {
  const h = new HandTracker(); let t = 0, o; for (let i = 0; i < 5; i++) both(h, t += 33, [hand(.5, .5, 1), hand(1.5, .5, 1)]);
  for (let i = 0; i < 15; i++) o = both(h, t += 33, [hand(1.5, .5, 1)]); assert.equal(o.i, 0); assert.ok(o.r);
});
function rig(second = true) {
  const p = new HandPair(); p.second = second; let t = 0; const ev = [];
  const go = (n, ...l) => { let o; for (let k = 0; k < n; k++) { o = p.update(l, null, t += 33, 4 / 3); for (const x of o) if (x.hand.event) ev.push(x.id + x.hand.event); } return o; };
  return { p, ev, go };
}
test('two hands in the box give two controllers, either can grab, one at a time', () => {
  const { ev, go } = rig(), A = g => hand(.2, .5, g), B = g => hand(.8, .5, g);
  assert.equal(go(5, A(1)).length, 1); assert.equal(go(6, A(1), B(1)).length, 2);
  go(5, A(1), B(.1)); assert.deepEqual(ev, ['1down']);
  go(5, A(.1), B(.1)); go(5, A(.1), B(1)); assert.deepEqual(ev, ['1down', '1up']); // A was blocked and must reopen
  go(5, A(1), B(1)); go(5, A(.1), B(1)); assert.deepEqual(ev, ['1down', '1up', '0down']);
});
test('turned off, a second hand in the box is ignored', () => { const { go } = rig(false); go(5, hand(.2, .5, 1)); const o = go(9, hand(.2, .5, 1), hand(.8, .5, .1)); assert.equal(o.length, 1); assert.equal(o[0].index, 0); });
test('controllers follow their own hands when the list order flips or hands pass each other', () => {
  const { go } = rig(); go(5, hand(.2, .3, 1)); go(5, hand(.2, .3, 1), hand(.8, .7, 1)); let o;
  for (let i = 0; i <= 12; i++) { const l = [hand(.2 + i * .05, .3, 1), hand(.8 - i * .05, .7, 1)]; o = go(1, ...(i % 2 ? l : l.reverse())); }
  o = go(10, hand(.8, .3, 1), hand(.2, .7, 1)); assert.ok(o.find(x => x.id === 0).hand.x > .7); assert.ok(o.find(x => x.id === 1).hand.x < .3);
});
test('priority moves to the second hand when the first leaves, and returns to one cursor', () => {
  const { p, ev, go } = rig(); go(5, hand(.2, .5, 1)); go(5, hand(.2, .5, 1), hand(.8, .5, 1));
  for (let x = .2; x > -.6; x -= .1) go(1, hand(x, .5, 1), hand(.8, .5, 1));
  const o = go(5, hand(-.6, .5, 1), hand(.8, .5, 1)); assert.equal(o.length, 1); assert.equal(o[0].id, 1); assert.ok(o[0].main); assert.deepEqual(ev, ['0lost']);
  assert.equal(p.main.id, 1);
});
