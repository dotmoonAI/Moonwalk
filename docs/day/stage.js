/* What every world of the day stands on: the size of the window, the clock, and a round pen. */
const TAU = Math.PI * 2, RAD = Math.PI / 180, mix = (a, b, k) => a + (b - a) * k, clamp = v => Math.min(1, Math.max(0, v)), soft = k => { k = clamp(k); return k * k * (3 - 2 * k); }, luck = n => { const v = Math.sin(n * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); };
const turn = ([x, y], a) => { const c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c]; }, plus = (a, b) => [a[0] + b[0], a[1] + b[1]];
/** Where the knee is between two ends. way says to which side it goes. */
const bend = (a, b, l1, l2, way) => { const x = b[0] - a[0], y = b[1] - a[1], q = Math.hypot(x, y) || 1, d = Math.min(q, l1 + l2 - .5), m = (d * d + l1 * l1 - l2 * l2) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - m * m)); return [a[0] + x / q * m - y / q * h * way, a[1] + y / q * m + x / q * h * way]; };
/** A soft body along points [x, y, how thick]. */
const limb = (g, p) => { for (let i = 0; i < p.length - 1; i++) { const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(p.length - 1, i + 2)], m = Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / Math.max(1.4, b[2] * .12)) + 1; for (let j = 0; j <= m; j++) { const t = j / m, [x, y, r] = [0, 1, 2].map(k => .5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3)); g.moveTo(x + r, y); g.arc(x, y, Math.max(.3, r), 0, TAU); } } };
function Stage(canvas, { still, paint }, make) {
  const e = { g: canvas.getContext('2d'), W: 0, H: 0, U: 1, d: 1, phone: false, t: 0, still, paint, font: (w, px) => `${w} ${px}px "Hanken Grotesk",system-ui,sans-serif`,
    /** The name, as large as it may be, and where each letter of it stands. */
    fit(name, weight, wide, high, tight = .97) { const { g } = e; g.font = e.font(weight, 100); const size = Math.min(wide / g.measureText(name).width / tight * 100, high); g.font = e.font(weight, size); let x = 0; const letters = [...name].map(c => { const w = g.measureText(c).width * tight, l = { c, x, w, m: x + w / 2 }; x += w; return l; }); return { size, wide: x, letters, font: g.font }; } };
  function size() { e.W = innerWidth; e.H = innerHeight; e.d = Math.min(devicePixelRatio || 1, 2); canvas.width = e.W * e.d; canvas.height = e.H * e.d; e.phone = e.W < e.H * .8; e.U = Math.min(e.H / 800, e.W / (e.phone ? 430 : 1000)); }
  size(); const world = make(e), draw = () => { e.g.setTransform(e.d, 0, 0, e.d, 0, 0); world.draw(); }, begin = () => { e.t = 0; world.begin(); }, go = s => { for (; s > 1e-4; s -= 1 / 90) { const h = Math.min(s, 1 / 90); e.t += h; world.tick(h); } };
  begin(); let last = 0; const loop = now => { go(Math.min(.1, (now - last) / 1000)); last = now; draw(); requestAnimationFrame(loop); };
  addEventListener('resize', () => { size(); const { t } = e; begin(); if (still) go(world.moment ?? 2); else e.t = t; draw(); });
  return { hold(on, x, y) { if (!still) world.hold?.(on, x, y); }, start() { if (still) { go(world.moment ?? 2); return draw(); } last = performance.now(); requestAnimationFrame(loop); }, /** For the tests. */ reset: begin, after(n, show = true) { go(n / 24 - e.t); if (show) draw(); } };
}
