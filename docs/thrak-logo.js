/* Thrak's logo, alive. The logo is a cube that lost a piece, so the opening is a model learning: a cloud of noise trains into a
   glass cube while the step count climbs and the loss falls. Almost all of it fits. One corner never does: it stays red, the part
   that is still learning, and when the cube snaps into place that corner cracks off and lands where the shard sits in his logo.
   Hover: the cube turns a quarter in 3D, which lands on the same outline, and the shard dips back into its notch and out again.
   Everything is drawn in the logo's own units (its SVG viewBox, 540 550 520 480). */
const ThrakLogo = (() => {
const still = matchMedia('(prefers-reduced-motion: reduce)').matches, TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a, b, k) => a + (b - a) * k, soft = k => { k = clamp(k); return k * k * (3 - 2 * k); };
const span = (t, a, b) => clamp((t - a) / (b - a)), outCubic = k => 1 - (1 - clamp(k)) ** 3, inOut = k => { k = clamp(k); return k < .5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2; };
const back = (k, o = 1.7) => { k = clamp(k) - 1; return 1 + (o + 1) * k ** 3 + o * k ** 2; };
const chance = seed => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const RED = '#e01b2b', WHITE = '#f2f2f4';

// The logo. BODY is the white cube with its notch, HOME the piece that fits the notch, OUT the shard where it sits in the logo.
const BODY = [[681, 595], [878, 595], [778, 832], [1002, 738], [1036, 795], [920, 1009], [680, 1009], [563, 795]];
const HOME = [[878, 595], [920, 595], [961, 666.5], [1002, 738], [778, 832]], OUT = [[918, 572], [992, 588], [1035, 665], [1018, 702], [825, 785]];
const HEX = [[681, 595], [920, 595], [1036, 795], [920, 1009], [680, 1009], [563, 795]], CRACK = [[878, 595], [778, 832], [1002, 738]];
const inside = (p, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) c = !c; } return c; };

// 3D. A cube from -1 to 1. Screen: x right, y down, z toward you.
const mul = (A, B) => A.map((r, i) => [0, 1, 2].map(j => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
const turn = ([x, y, z], a) => { const l = Math.hypot(x, y, z); x /= l; y /= l; z /= l; const c = Math.cos(a), s = Math.sin(a), C = 1 - c; return [[c + x * x * C, x * y * C - z * s, x * z * C + y * s], [y * x * C + z * s, c + y * y * C, y * z * C - x * s], [z * x * C - y * s, z * y * C + x * s, c + z * z * C]]; };
const apply = (M, [x, y, z]) => [M[0][0] * x + M[0][1] * y + M[0][2] * z, M[1][0] * x + M[1][1] * y + M[1][2] * z, M[2][0] * x + M[2][1] * y + M[2][2] * z];
const CORNERS = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]];
const FACES = [[[0, 3, 2, 1], [0, 0, -1]], [[4, 5, 6, 7], [0, 0, 1]], [[0, 1, 5, 4], [0, -1, 0]], [[2, 3, 7, 6], [0, 1, 0]], [[1, 2, 6, 5], [1, 0, 0]], [[0, 4, 7, 3], [-1, 0, 0]]];

// The turn at which the cube's outline is his logo: corner (1, -1, 1) toward you, then turned in the picture until it fits best.
const FIT = (() => {
  const d = [1, -1, 1].map(v => v / Math.sqrt(3)), axis = [d[1], -d[0], 0], toward = turn(axis, Math.acos(d[2]));
  const cx = HEX.reduce((s, p) => s + p[0], 0) / 6, cy = HEX.reduce((s, p) => s + p[1], 0) / 6, size = Math.sqrt(HEX.reduce((s, [x, y]) => s + (x - cx) ** 2 + (y - cy) ** 2, 0) / 6);
  let best = null;
  for (let a = 0; a < TAU / 6; a += .002) {
    const M = mul(turn([0, 0, 1], a), toward), ring = CORNERS.map(p => apply(M, p)).filter(p => Math.hypot(p[0], p[1]) > .5), r = Math.sqrt(ring.reduce((s, p) => s + p[0] ** 2 + p[1] ** 2, 0) / ring.length), k = size / r;
    let err = 0; for (const [x, y] of HEX) err += Math.min(...ring.map(p => (p[0] * k + cx - x) ** 2 + (p[1] * k + cy - y) ** 2));
    if (!best || err < best.err) best = { err, M, k, cx, cy };
  }
  return best;
})();
const put = ([x, y, z], k = FIT.k) => [x * k + FIT.cx, y * k + FIT.cy, z];
// The unfinished corner as a piece of the cube itself, so it turns with it: each corner of HOME, found back on the face it lies on.
const PIECE = HOME.map(([x, y]) => {
  const qx = (x - FIT.cx) / FIT.k, qy = (y - FIT.cy) / FIT.k, T = [0, 1, 2].map(i => [FIT.M[0][i], FIT.M[1][i], FIT.M[2][i]]); let best = null;
  for (const [, n] of FACES) { if (apply(FIT.M, n)[2] <= 0) continue; const a = apply(T, [qx, qy, 0]), b = apply(T, [0, 0, 1]), i = n.findIndex(v => v), z = (n[i] - a[i]) / b[i], p = a.map((v, j) => v + b[j] * z), off = Math.max(...p.map(Math.abs)) - 1; if (!best || off < best.off) best = { off, p: p.map(v => Math.max(-1, Math.min(1, v))) }; }
  return best.p;
});

/** One logo on one canvas. `hud` draws the training numbers under it, for the opening. */
class Logo {
  constructor(canvas, { hud = false, pad = .34 } = {}) {
    this.c = canvas; this.g = canvas.getContext('2d'); this.hud = hud; this.pad = pad; this.mode = 'rest'; this.t0 = 0; this.step = 132350; this.loss = 1.3914; this.hover = -9; this.raf = 0;
    // Which way round the piece's corners go when it faces you, so it can hide when its face turns away.
    const h = HOME; this.side = Math.sign((h[1][0] - h[0][0]) * (h[4][1] - h[0][1]) - (h[1][1] - h[0][1]) * (h[4][0] - h[0][0]));
    new ResizeObserver(() => this.fit()).observe(canvas); this.fit();
  }
  fit() { const d = Math.min(devicePixelRatio || 1, 2), b = this.c.getBoundingClientRect(); this.c.width = Math.max(1, Math.round(b.width * d)); this.c.height = Math.max(1, Math.round(b.height * d)); this.w = b.width; this.h = b.height; this.d = d; this.draw(); }
  /** The opening. `done` is called when the shard has landed. */
  open(done) { this.mode = still ? 'rest' : 'open'; this.t0 = performance.now(); this.done = done; if (still) { this.draw(); done?.(); } else this.run(); }
  /** The hover. Again only once it has finished. */
  poke() { if (still || this.mode !== 'rest') return; this.mode = 'hover'; this.t0 = performance.now(); this.run(); }
  run() { if (this.raf) return; const tick = () => { this.raf = 0; const more = this.draw(); if (more) this.raf = requestAnimationFrame(tick); }; this.raf = requestAnimationFrame(tick); }

  draw() {
    const { g, w, h, d } = this, t = (performance.now() - this.t0) / 1000; if (!w) return false;
    g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
    const fit = Math.min(w, h * (this.hud ? .78 : 1)) / (520 * (1 + this.pad * 2)); g.save(); g.translate(w / 2, (this.hud ? h * .44 : h / 2)); g.scale(fit, fit); g.translate(-800, -790); this.px = 1 / fit;
    let more = false;
    if (this.mode === 'open') more = this.opening(t); else if (this.mode === 'hover') more = this.turning(t); else this.flat(OUT, 0);
    g.restore(); if (!more && this.mode !== 'rest') { this.mode = 'rest'; this.done?.(); this.done = null; }
    return more;
  }

  /** The flat logo: the white body, and the shard at `shard` (a polygon), with `flip` of a turn about its long side. */
  flat(shard, flip = 0, body = 1, crack = 0) {
    const { g } = this, path = pts => { g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); };
    g.globalAlpha = body; path(BODY); g.fillStyle = WHITE; g.fill(); g.globalAlpha = 1;
    if (crack > 0) { g.beginPath(); CRACK.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.lineWidth = 7; g.strokeStyle = `rgb(255 255 255 / ${crack})`; g.lineJoin = 'round'; g.stroke(); }
    // The flip: squash across the long side, through the middle of the piece. The back of it is darker.
    const cx = shard.reduce((s, p) => s + p[0], 0) / shard.length, cy = shard.reduce((s, p) => s + p[1], 0) / shard.length, ax = shard[0][0] - shard[4][0], ay = shard[0][1] - shard[4][1], l = Math.hypot(ax, ay), ux = ax / l, uy = ay / l, c = Math.cos(flip * TAU);
    const flipped = shard.map(([x, y]) => { const dx = x - cx, dy = y - cy, along = dx * ux + dy * uy, across = -dx * uy + dy * ux; return [cx + along * ux - across * c * uy, cy + along * uy + across * c * ux]; });
    path(flipped); g.fillStyle = c < 0 ? '#8a0f19' : RED; g.fill();
    if (c > 0) { g.beginPath(); g.moveTo(...flipped[4]); g.lineTo(...flipped[0]); g.lineTo(...flipped[1]); g.strokeStyle = `rgb(255 170 178 / ${.55 * c})`; g.lineWidth = 5; g.lineJoin = 'round'; g.stroke(); }
  }

  /** The cube in 3D, solid, turned by M. `flat` is how far its three faces have merged into the logo's one white. `piece` shows the
      unfinished corner in red, as part of its face, so it turns with the cube. */
  solid(M, flat = 0, piece = 1, k = FIT.k, at = [0, 0]) {
    const { g } = this, pts = CORNERS.map(p => { const q = put(apply(M, p), k); return [q[0] + at[0], q[1] + at[1]]; }), light = [-.5, -.75, .45];
    const seen = FACES.map(([idx, n]) => ({ idx, n: apply(M, n) })).filter(f => f.n[2] > .001).sort((a, b) => a.n[2] - b.n[2]);
    for (const { idx, n } of seen) {
      const lit = Math.max(0, n[0] * light[0] + n[1] * light[1] + n[2] * light[2]) / Math.hypot(...light), tone = mix(92 + lit * 150, 242, flat);
      g.beginPath(); idx.forEach((i, j) => j ? g.lineTo(pts[i][0], pts[i][1]) : g.moveTo(pts[i][0], pts[i][1])); g.closePath();
      g.fillStyle = `rgb(${tone} ${tone} ${tone + 2})`; g.fill(); g.strokeStyle = g.fillStyle; g.lineWidth = 1.2; g.lineJoin = 'round'; g.stroke();
    }
    if (piece > 0) { const pp = PIECE.map(p => { const q = put(apply(M, p), k); return [q[0] + at[0], q[1] + at[1]]; }), facing = (pp[1][0] - pp[0][0]) * (pp[4][1] - pp[0][1]) - (pp[1][1] - pp[0][1]) * (pp[4][0] - pp[0][0]); if (facing * this.side > 0) { g.save(); g.globalAlpha *= piece; g.beginPath(); pp.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fillStyle = RED; g.fill(); g.strokeStyle = RED; g.lineWidth = 1.2; g.stroke(); g.restore(); } }
  }

  /** The shard leaving its notch: `u` from 0 (in) to 1 (landed), with an arc, a flip and a little overshoot. */
  pop(u, crack = 0, tilt = 0) {
    const k = back(u, 1.8), arc = Math.sin(clamp(u) * Math.PI), shard = HOME.map((p, i) => [mix(p[0], OUT[i][0], k) + arc * 44, mix(p[1], OUT[i][1], k) - arc * 56]);
    const { g } = this; g.save(); g.translate(800, 802); g.rotate(tilt); g.translate(-800, -802); this.flat(shard, outCubic(u), 1, crack); g.restore();
  }

  opening(t) {
    // It turns in, heavy and smooth, a turn and a half about a slanted axis, and comes to rest exactly on his logo's angle.
    const come = outCubic(span(t, 0, .5)), turnIn = span(t, 0, 2.05), e = 1 - (1 - turnIn) ** 4, wind = 1 - e;
    const M = mul(turn([0, 1, 0], -wind * 3 * Math.PI), mul(turn([1, 0, .3], wind * .9 * Math.PI), FIT.M));
    const flat = soft(span(t, 2.05, 2.35)), zoom = mix(.55, 1, come);
    if (t < 2.4) { this.g.globalAlpha = come; this.solid(M, flat, 1, FIT.k * zoom); this.g.globalAlpha = 1; return true; }
    // Then the corner pops out like a cork, flips once and lands as the shard. The cube flinches.
    const u = span(t, 2.55, 3.25), since = t - 2.55, flinch = since > 0 ? -.05 * Math.exp(-since * 6) * Math.sin(since * 22) : 0, crack = since > -.15 ? Math.exp(-Math.max(0, since) * 7) * soft(span(t, 2.4, 2.55)) : 0;
    this.pop(u, crack, flinch);
    return t < 3.5;
  }

  turning(t) {
    // Like a cube on a desk you spin with a finger: the shard flies home, the whole cube turns once around, and the shard pops out again.
    const home = inOut(span(t, 0, .28)), q = span(t, .22, 1.4), shade = soft(span(t, .16, .3)) * (1 - soft(span(t, 1.32, 1.5)));
    const M = mul(turn([0, 1, 0], inOut(q) * TAU), FIT.M);
    if (t < .3) { const shard = HOME.map((p, i) => [mix(OUT[i][0], p[0], home), mix(OUT[i][1], p[1], home)]); this.flat(shard, 0, 1, 0); return true; }
    if (t < 1.5) { this.solid(M, 1 - shade, 1); return true; }
    this.pop(span(t, 1.5, 2.05), Math.exp(-(t - 1.5) * 8) * .8, 0);
    return t < 2.2;
  }
}
const g_alpha = (g, a, fn) => { if (a <= .001) return; g.save(); g.globalAlpha *= a; fn(); g.restore(); };

return { Logo, BODY, OUT, HOME, HEX, CORNERS, FIT, put, apply, mul, turn, inside, RED, WHITE };
})();
