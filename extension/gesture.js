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
export const region = size => ({ x0: 0.5 - size / 2, x1: 0.5 + size / 2, y0: 0.5 - size / 2, y1: 0.5 + size / 2 });
const clamp = v => Math.min(1, Math.max(0, v));

export class HandTracker {
  // Separate close/open thresholds, held for 2 frames, stop flickering grabs.
  constructor({ close = 0.28, open = 0.42, frames = 2, lostMs = 500, size = 0.5 } = {}) {
    Object.assign(this, { close, open, frames, lostMs, size });
    this.fx = new OneEuro(); this.fy = new OneEuro(); this.reset();
  }
  reset() { this.fx.reset(); this.fy.reset(); this.pinched = false; this.count = 0; this.lastSeen = null; this.pos = null; }
  // Returns {x, y (0..1 on the board), pinched, event: null|'down'|'up'|'lost'}, or null if there is no hand.
  update(lm, t, aspect) {
    if (!lm) {
      if (this.lastSeen === null) return null;
      if (t - this.lastSeen < this.lostMs) return { ...this.pos, pinched: this.pinched, event: null };
      const p = this.pos; this.reset();
      return { ...p, pinched: false, event: 'lost' };
    }
    this.lastSeen = t;
    // The index knuckle barely moves while pinching, unlike the fingertips. x is mirrored.
    const k = lm[5], R = region(this.size);
    this.pos = {
      x: this.fx.filter(clamp((1 - k.x - R.x0) / (R.x1 - R.x0)), t),
      y: this.fy.filter(clamp((k.y - R.y0) / (R.y1 - R.y0)), t),
    };
    const r = pinchRatio(lm, aspect);
    const flip = this.pinched ? r > this.open : r < this.close;
    this.count = flip ? this.count + 1 : 0;
    let event = null;
    if (this.count >= this.frames) { this.pinched = !this.pinched; this.count = 0; event = this.pinched ? 'down' : 'up'; }
    return { ...this.pos, pinched: this.pinched, event };
  }
}
