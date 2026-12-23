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

const dist = (a, b, aspect) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);
// Thumb-to-index gap relative to hand size, so distance from the camera doesn't matter.
export function pinchRatio(lm, aspect) {
  const size = Math.max(dist(lm[0], lm[9], aspect), 1.2 * dist(lm[5], lm[17], aspect), 1e-6);
  return dist(lm[4], lm[8], aspect) / size;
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
  // Separate close/open thresholds, held for 2 frames, stop flickering grabs.
  constructor({ close = 0.28, open = 0.42, frames = 2, lostMs = 500, size = 0.3, smoothing = 0.6 } = {}) {
    Object.assign(this, { close, open, frames, lostMs, size, center: { x: 0.5, y: 0.5 } });
    this.fx = new OneEuro(); this.fy = new OneEuro(); this.setSmoothing(smoothing); this.reset();
  }
  // 0 = quick but shaky, 1 = very steady but slower to follow.
  setSmoothing(s) {
    this.smoothing = s;
    for (const f of [this.fx, this.fy]) { f.minCutoff = 2 * 0.1 ** s; f.beta = 5 * 0.25 ** s; }
  }
  reset() { this.trail = []; this.fx.reset(); this.fy.reset(); this.pinched = false; this.count = 0; this.lastSeen = null; this.pos = null; }
  // Returns {x, y (0..1 on the board), pinched, event: null|'down'|'up'|'lost'}, or null if there is no hand.
  update(lm, t, aspect) {
    if (!lm) {
      if (this.lastSeen === null) return null;
      if (t - this.lastSeen < this.lostMs) return { ...this.pos, pinched: this.pinched, event: null };
      const p = this.pos; this.reset();
      return { ...p, pinched: false, event: 'lost' };
    }
    this.lastSeen = t;
    // Knuckles barely move while pinching, unlike fingertips, and averaging four of them cuts shake. x is mirrored.
    const avg = a => (lm[5][a] + lm[9][a] + lm[13][a] + lm[17][a]) / 4;
    const k = { x: avg('x'), y: avg('y') }, R = region(this.size, this.center, aspect);
    this.pos = {
      x: this.fx.filter(clamp((R.x1 - k.x) / (R.x1 - R.x0)), t),
      y: this.fy.filter(clamp((k.y - R.y0) / (R.y1 - R.y0)), t),
    };
    this.trail.push({ ...this.pos, t });
    while (this.trail.length > 1 && this.trail[1].t <= t - 100) this.trail.shift();
    const r = pinchRatio(lm, aspect);
    const flip = this.pinched ? r > this.open : r < this.close;
    this.count = flip ? this.count + 1 : 0;
    let event = null;
    if (this.count >= this.frames) { this.pinched = !this.pinched; this.count = 0; event = this.pinched ? 'down' : 'up'; }
    // Opening or closing the fingers nudges the hand, so grab and drop where it was 0.1 s earlier.
    const { x, y } = event ? this.trail[0] : this.pos;
    return { x, y, pinched: this.pinched, event };
  }
}
