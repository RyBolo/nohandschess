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
    this.fist = false; this.fistCount = 0;
  }
  // world = MediaPipe's 3D landmarks, optional.
  // Returns {x, y (0..1 on the board), pinched, event: null|'down'|'up'|'lost'}, or null if there is no hand.
  update(lm, t, aspect, world) {
    if (lm) {
      // Knuckles barely move while pinching, unlike fingertips, and averaging four of them cuts shake.
      const avg = a => (lm[5][a] + lm[9][a] + lm[13][a] + lm[17][a]) / 4, palm = { x: avg('x'), y: avg('y') };
      const reach = 1.5 * Math.max(dist({ x: lm[0].x, y: lm[0].y }, { x: lm[9].x, y: lm[9].y }, aspect), 0.05);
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
    const blocked = this.fist || this.fistCount > 0;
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
