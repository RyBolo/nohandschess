// Pure gesture maths: no DOM, no camera.
export class OneEuro { // smooth when slow, responsive when fast
  constructor(minCutoff = 1.2, beta = 6, dCutoff = 1) { Object.assign(this, { minCutoff, beta, dCutoff }); this.reset(); }
  reset() { this.x = null; this.dx = 0; this.t = 0; }
  filter(x, t) {
    if (this.x === null) { this.x = x; this.t = t; return x; }
    const dt = Math.max((t - this.t) / 1000, 1e-3); this.t = t;
    const a = c => 1 / (1 + 1 / (2 * Math.PI * c * dt));
    this.dx += a(this.dCutoff) * ((x - this.x) / dt - this.dx);
    this.x += a(this.minCutoff + this.beta * Math.abs(this.dx)) * (x - this.x);
    return this.x;
  }
}

const dist = (a, b, aspect) => Math.hypot((a.x - b.x) * aspect, a.y - b.y, a.z === undefined ? 0 : a.z - b.z);
const gap = (p, aspect) => dist(p[4], p[8], aspect) / Math.max(dist(p[0], p[9], aspect), 1.2 * dist(p[5], p[17], aspect), 1e-6);
const flat = lm => lm.map(p => ({ x: p.x, y: p.y }));
// Thumb-to-index gap relative to hand size, so distance from the camera doesn't matter.
// The flat view misreads a hand tilted at the camera and the 3D estimate is noisy, so average the two.
export function pinchRatio(lm, aspect, world) {
  const seen = gap(flat(lm), aspect);
  return world ? (seen + gap(world, 1)) / 2 : seen;
}

// A fist also brings thumb and index together. The difference is that its index finger, like the rest, is curled
// in towards the wrist. On real photos fists measured 0.83 or less and pinches 0.91 or more.
export function isFist(lm, aspect, world) {
  const curl = (p, a) => [[8, 6], [12, 10], [16, 14], [20, 18]].map(([tip, joint]) => dist(p[0], p[tip], a) / Math.max(dist(p[0], p[joint], a), 1e-6));
  const seen = curl(flat(lm), aspect), c = world ? curl(world, 1).map((v, i) => (v + seen[i]) / 2) : seen;
  return c[0] < 0.87 && (c[0] + c[1] + c[2] + c[3]) / 4 < 0.87;
}

// Part of the camera image that covers the board. Smaller size = less arm movement.
// The centre is kept far enough in that the box never leaves the picture.
// Size is a share of the picture's height; widescreen cameras get the same box as 4:3 ones.
export function region(size, center = { x: 0.5, y: 0.5 }, aspect = 4 / 3) {
  const h = size / 2, w = Math.min(0.5, h * (4 / 3) / aspect), fit = (v, half) => Math.min(1 - half, Math.max(half, v));
  const x = fit(center.x, w), y = fit(center.y, h);
  return { x0: x - w, x1: x + w, y0: y - h, y1: y + h };
}
const palmOf = lm => { const avg = a => (lm[5][a] + lm[9][a] + lm[13][a] + lm[17][a]) / 4; return { x: avg('x'), y: avg('y') }; };
const palmReach = (lm, aspect) => 1.5 * Math.max(dist({ x: lm[0].x, y: lm[0].y }, { x: lm[9].x, y: lm[9].y }, aspect), 0.05);
const clamp = v => Math.min(1, Math.max(0, v));

export class HandTracker {
  constructor({ lostMs = 500, size = 0.3, smoothing = 0.6, sensitivity = 0.5 } = {}) {
    Object.assign(this, { lostMs, size, center: { x: 0.5, y: 0.5 } });
    this.fx = new OneEuro(); this.fy = new OneEuro();
    this.setSmoothing(smoothing); this.setSensitivity(sensitivity); this.reset();
  }
  // 0 = quick but shaky, 1 = very steady but slower to follow.
  setSmoothing(s) {
    this.smoothing = s;
    for (const f of [this.fx, this.fy]) { f.minCutoff = 2 * 0.04 ** s; f.beta = 5 * 0.12 ** s; }
    this.slack = 0.012 * s; // hand drift smaller than this (about a tenth of a square at most) doesn't move the cursor
  }
  // 0 = fingers must touch, 1 = a loose pinch is enough. Opening needs a wider gap than closing, so grabs don't flicker.
  setSensitivity(s) { this.sensitivity = s; this.close = 0.2 + 0.2 * s; this.open = this.close + 0.14; }
  reset() {
    this.fx.reset(); this.fy.reset(); this.trail = []; this.pinched = false; this.ratio = 1;
    this.count = 0; this.flipAt = 0; this.lastSeen = null; this.pos = null; this.palm = null;
    this.fist = false; this.fistCount = 0; this.rival = 0;
  }
  // Decides which visible hand has priority. Returns its index in `hands`, or -1 if it's out of sight.
  // The active hand keeps priority even outside the box, until another hand comes into the box.
  focus(hands, t, aspect, taken = -1) { // taken = hand already used by the second controller
    const all = hands.map((_, i) => i).filter(i => i !== taken);
    if (!all.length) { this.rival = 0; return -1; }
    const R = region(this.size, this.center, aspect), palms = hands.map(palmOf), mid = { x: (R.x0 + R.x1) / 2, y: (R.y0 + R.y1) / 2 };
    const inBox = (p, m = 0) => p.x > R.x0 - m && p.x < R.x1 + m && p.y > R.y0 - m && p.y < R.y1 + m;
    const closest = (to, list) => list.reduce((a, b) => (dist(palms[b], to, aspect) < dist(palms[a], to, aspect) ? b : a));
    if (!this.palm) { const inside = all.filter(i => inBox(palms[i])); return closest(mid, inside.length ? inside : all); }

    const near = closest(this.palm, all), mine = dist(palms[near], this.palm, aspect) <= palmReach(hands[near], aspect) ? near : -1;
    const active = mine < 0 ? this.palm : palms[mine];
    // Skip hands on top of the active one: the detector sometimes reports the same hand twice.
    const others = all.filter(i => i !== mine && inBox(palms[i]) && dist(palms[i], active, aspect) > palmReach(hands[i], aspect) / 3);
    if (this.pinched || inBox(active, 0.03) || !others.length) { this.rival = 0; return mine; } // never switch while holding a piece
    if (++this.rival < 3) return mine; // must be there for a few frames, not a flicker
    this.reset(); this.fist = true; // the new hand has to open before it can grab
    return closest(mid, others);
  }
  // world = MediaPipe's 3D landmarks, optional.
  // Returns {x, y (0..1 on the board), pinched, event: null|'down'|'up'|'lost'}, or null if there is no hand.
  // busy = the other hand is holding a piece, so this one may aim but not grab.
  update(lm, t, aspect, world, busy = false) {
    if (lm) {
      // Knuckles barely move while pinching, unlike fingertips, and averaging four of them cuts shake.
      const palm = palmOf(lm), reach = palmReach(lm, aspect);
      // No hand moves this far between frames: it's a glitch or someone else's hand. Ignore it unless it lasts.
      if (this.palm && t - this.lastSeen < 150 && dist(palm, this.palm, aspect) > reach) lm = null;
      else this.palm = palm;
    }
    if (!lm) {
      if (this.lastSeen === null) return null;
      if (t - this.lastSeen < (this.pinched ? this.lostMs : 150)) return { ...this.pos, pinched: this.pinched, event: null };
      const p = this.pos; this.reset();
      return { ...p, pinched: false, event: 'lost' };
    }
    this.lastSeen = t;
    const k = this.palm, R = region(this.size, this.center, aspect);
    const x1 = this.fx.filter(clamp((R.x1 - k.x) / (R.x1 - R.x0)), t); // x is mirrored
    const y1 = this.fy.filter(clamp((k.y - R.y0) / (R.y1 - R.y0)), t);
    // Pull the cursor as if on a short string: perfectly still at rest, no sudden step when it starts moving.
    const p = this.pos ?? { x: x1, y: y1 }, d = Math.hypot(x1 - p.x, y1 - p.y), pull = d > this.slack ? 1 - this.slack / d : 0;
    this.pos = { x: p.x + (x1 - p.x) * pull, y: p.y + (y1 - p.y) * pull };
    this.trail.push({ ...this.pos, t });
    while (this.trail.length > 1 && this.trail[1].t <= t - 300) this.trail.shift();

    this.ratio = pinchRatio(lm, aspect, world);
    // After a fist the hand has to open before it can grab, or uncurling would look like a pinch. A held piece stays held.
    this.fistCount = !this.pinched && isFist(lm, aspect, world) ? this.fistCount + 1 : 0;
    if (this.fistCount >= 2) this.fist = true;
    else if (!this.fistCount && this.ratio > this.open) this.fist = false;
    if (busy && this.ratio < this.close) this.fist = true;
    const blocked = this.fist || busy || this.fistCount > 0;
    if (this.pinched ? this.ratio > this.open : this.ratio < this.close && !blocked) { if (!this.count++) this.flipAt = t; } else this.count = 0;
    // Motion blur can look like an opening hand, so ask for more proof while moving fast.
    const fast = Math.hypot(this.fx.dx, this.fy.dx) > 1.5, hold = this.pinched ? (fast ? 95 : 30) : 50; // the wait before a grab lets a closing fist show itself
    if (this.count < 2 || t - this.flipAt < hold) return { ...this.pos, pinched: this.pinched, event: null };
    this.pinched = !this.pinched; this.count = 0;
    // Moving the fingers nudges the hand, so act where it was just before they started to move.
    const { x, y } = this.trail.findLast(p => p.t <= this.flipAt - 60) ?? this.trail[0];
    return { x, y, pinched: this.pinched, event: this.pinched ? 'down' : 'up' };
  }
}

// Runs one or two hands. trackers[0] has priority; trackers[1] is the second controller, used while both hands are in the box.
// Each tracker keeps its id for life, so a cursor stays with its hand when priority changes.
export class HandPair {
  constructor() { this.trackers = [new HandTracker(), new HandTracker()].map((tr, id) => Object.assign(tr, { id })); this.second = true; this.arriving = 0; this.away = 0; }
  get main() { return this.trackers[0]; }
  each(fn) { this.trackers.forEach(fn); }
  reset() { this.each(tr => tr.reset()); this.arriving = this.away = 0; }
  // Returns [{ id, main, index, hand }] with `hand` as in HandTracker.update.
  update(hands, worlds, t, aspect) {
    let [a, b] = this.trackers; const out = [], palms = hands.map(palmOf);
    const R = region(a.size, a.center, aspect);
    const inBox = (p, m = 0) => p.x > R.x0 - m && p.x < R.x1 + m && p.y > R.y0 - m && p.y < R.y1 + m;
    const step = (tr, i, busy) => {
      const hand = tr.update(hands[i], t, aspect, worlds?.[i], busy);
      if (hand) out.push({ id: tr.id, main: tr === this.main, index: i, hand });
    };
    if (!b.palm) {
      const i = a.focus(hands, t, aspect);
      step(a, i, false);
      // A second hand has to stay in the box for a few frames, and open, before it can grab.
      const j = this.second && a.palm && inBox(a.palm) ? palms.findIndex((p, n) => n !== i && inBox(p) && dist(p, a.palm, aspect) > palmReach(hands[n], aspect) / 3) : -1;
      this.arriving = j < 0 ? 0 : this.arriving + 1;
      if (this.arriving >= 3) { this.arriving = 0; b.reset(); b.fist = true; step(b, j, a.pinched); }
      return out;
    }
    // Match both hands to where they just were, choosing the pairing with the least total movement.
    const cost = (tr, i) => (i < 0 ? 0.25 : dist(palms[i], tr.palm, aspect)), all = [-1, ...palms.keys()];
    let best = [-1, -1], low = Infinity;
    for (const i of all) for (const j of all) if (i !== j || i < 0) { const c = cost(a, i) + cost(b, j); if (c < low) { low = c; best = [i, j]; } }
    step(a, best[0], b.pinched); step(b, best[1], a.pinched);
    // The priority hand left or vanished while the second is still in the box: the second takes over.
    const gone = !a.palm || (!a.pinched && !inBox(a.palm, 0.03));
    this.away = gone && b.palm && inBox(b.palm, 0.03) ? this.away + 1 : 0;
    if (b.palm && (!a.palm || this.away >= 3)) { this.trackers = [b, a]; [a, b] = this.trackers; this.away = 0; for (const o of out) o.main = o.id === a.id; }
    if (b.palm && !b.pinched && (!this.second || !inBox(b.palm, 0.03))) this.drop(b, out);
    return out;
  }
  drop(tr, out) { // hide a cursor, putting back anything it holds
    const hand = { ...(tr.pos ?? { x: 0, y: 0 }), pinched: false, event: 'lost' }, i = out.findIndex(o => o.id === tr.id);
    tr.reset(); if (i >= 0) out.splice(i, 1); out.push({ id: tr.id, main: false, index: -1, hand });
  }
}
