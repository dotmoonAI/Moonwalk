/* Pallow's world: a sea made of a voice. Hold it, and it gets loud. A whale lives in there. */
function World(canvas, how) {
  return Stage(canvas, how, e => {
    const { g } = e; let name, wide, rows, rip, vel, loud, held, float, whale, wait, drops, gulls; const N = 220;
    const wave = (x, t, p) => (Math.sin(x * .0052 - t * 1.05 + p) * .55 + Math.sin(x * .0113 - t * 1.7 + p * 2.1) * .28 + Math.sin(x * .0021 + t * .5 + p) * .4) , talk = (i, t) => Math.abs(Math.sin(t * 2.9 + i * .83) * Math.sin(t * 1.7 - i * .37)) * (.55 + .45 * Math.sin(t * .8 + i * .12));
    function begin() { const { W, H, U } = e; name = e.fit('Pallow', 800, W * (e.phone ? .84 : .66), H * .46, .98); wide = (e.phone ? 21 : 25) * U; rip = new Float32Array(N); vel = new Float32Array(N); loud = 0; held = false; float = name.letters.map(() => ({ y: null, v: 0, a: 0, w: 0 })); whale = null; wait = 1.1; drops = []; gulls = [0, 1, 2].map(i => ({ x: W * (.55 + i * .11), y: H * (.27 + (i % 2) * .05), s: i })); }
    const base = r => e.H * [e.phone ? .6 : .6, e.phone ? .68 : .7, e.phone ? .8 : .84][r], tall = r => [16, 27, 34][r] * e.U;
    /** How high the sea is there. */
    const sea = (x, r) => { const i = clamp((x / e.W + .15) / 1.3) * (N - 1), a = Math.floor(i), v = mix(rip[a], rip[Math.min(N - 1, a + 1)], i - a); return base(r) - wave(x / e.U, e.t, r * 1.9) * tall(r) * (1 + loud * 1.5) - v * [.4, 1, .75][r]; };
    const push = (x, v) => { const c = (x / e.W + .15) / 1.3 * (N - 1); for (let i = 0; i < N; i++) vel[i] += v * Math.exp(-(((i - c) / 5) ** 2)); };
    function jump() { const { W, H, U } = e, back = whale?.to < 0, far = Math.min(W * .74, 900 * U), dir = whale === null || back ? 1 : -1, mid = W * .5, up = H * (e.phone ? .43 : .56), T = 1.95; whale = { t: 0, T, x0: mid - dir * far / 2, vx: dir * far / T, y0: base(1) + 60 * U, G: 8 * up / T / T, vy: 4 * up / T, to: dir, in: 0 }; }
    const spine = t => { const w = whale; return [w.x0 + w.vx * t, w.y0 - w.vy * t + w.G * t * t / 2]; };
    function tick(h) {
      const { W, U, t } = e; loud += ((held ? 1 : 0) - loud) * (1 - .03 ** h);
      for (let s = 0; s < 2; s++) { for (let i = 0; i < N; i++) vel[i] += ((rip[Math.max(0, i - 1)] + rip[Math.min(N - 1, i + 1)] - 2 * rip[i]) * 2600 - rip[i] * 26 - vel[i] * 1.5) * h / 2; for (let i = 0; i < N; i++) rip[i] += vel[i] * h / 2; }
      const left = (W - name.wide) / 2; float.forEach((f, i) => { const l = name.letters[i], x = left + l.m, to = sea(x, 1), tilt = Math.atan2(sea(x + l.w * .5, 1) - sea(x - l.w * .5, 1), l.w); f.y ??= to; f.v += ((to - f.y) * 46 - f.v * 5.2) * h; f.y += f.v * h; f.w += ((tilt * .8 - f.a) * 38 - f.w * 4.2) * h; f.a += f.w * h; });
      if (whale) { whale.t += h; const [x, y] = spine(whale.t), out = y < sea(x, 1), was = whale.out; if (out !== was) { whale.out = out; if (whale.t > .02) { push(x, out ? 260 * U : -620 * U); for (let i = 0; i < (out ? 14 : 34); i++) drops.push({ x: x + (luck(i + t) - .5) * 90 * U, y: sea(x, 1), vx: (luck(i * 3 + t) - .5) * 520 * U + whale.vx * .2, vy: -(150 + luck(i * 7 + t) * (out ? 330 : 620)) * U, r: (3 + luck(i * 5) * 8) * U }); } } if (whale.t > whale.T + 1.1) { const { to } = whale; whale = { to, gone: true, t: -99 }; wait = 4.4; } }
      if (!whale || whale.gone) { wait -= h; if (wait <= 0) { const { to } = whale ?? {}; whale = to ? { to } : null; jump(); } }
      for (const d of drops) { d.vy += 1500 * U * h; d.x += d.vx * h; d.y += d.vy * h; } drops = drops.filter(d => d.vy < 0 || d.y < sea(d.x, 2) + 10);
      for (const q of gulls) { q.x -= (34 + q.s * 7) * U * h; if (q.x < -60 * U) q.x = W + 60 * U; }
    }
    function bars(r, ink) { const { W, H, U, t } = e, w = wide * [.72, 1, 1.5][r], step = w * [1.62, 1.62, 1.55][r], off = (t * [7, 14, 26][r] * U) % step; g.fillStyle = ink; g.beginPath(); for (let i = -2; i <= W / step + 2; i++) { const x = i * step - off, id = i + Math.floor(t * [7, 14, 26][r] * U / step), y = sea(x, r) - talk(id, t) * [14, 26, 30][r] * U * (.6 + loud * 1.9); g.roundRect(x - w / 2, y, w, H + w - y, w / 2); } g.fill(); }
    function fish() {
      const { U } = e, s = 1.22 * U * (e.phone ? .62 : 1), n = 13, long = 330 * s, v = Math.hypot(whale.vx, whale.vy * .62), pts = []; for (let i = 0; i < n; i++) { const q = i / (n - 1), t = whale.t - q * long / v, p = spine(t), wag = Math.sin(e.t * 5.5 - q * 3) * 15 * s * q * q; pts.push([p[0], p[1] + wag]); }
      const at = i => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)]; return Math.atan2(a[1] - b[1], a[0] - b[0]); }, thick = [20, 41, 51, 55, 54, 49, 42, 34, 26, 19, 13, 9, 7].map(v => v * s), side = whale.to > 0 ? 1 : -1;
      // Only what is out of the water, with a white edge, so that it never melts into a letter.
      g.save(); g.beginPath(); g.moveTo(-99, -999); for (let x = -99; x <= e.W + 99; x += 14) g.lineTo(x, sea(x, 1) + 22 * U); g.lineTo(e.W + 99, -999); g.clip();
      g.fillStyle = '#fff'; g.beginPath(); limb(g, pts.map((p, i) => [...p, thick[i] + 6 * U])); g.fill(); g.fillStyle = '#000'; g.beginPath(); limb(g, pts.map((p, i) => [...p, thick[i]])); g.fill();
      // The pale belly, and the lines on it.
      const under = (i, k) => plus(pts[i], turn([0, side * thick[i] * k], at(i))); g.save(); g.beginPath(); limb(g, pts.map((p, i) => [...p, thick[i] * .985])); g.clip(); g.fillStyle = '#fff'; g.beginPath(); limb(g, [0, 1, 2, 3, 4, 5, 6].map(i => [...under(i, 1.02), thick[i] * [.5, .5, .5, .47, .4, .3, .1][i]])); g.fill(); g.strokeStyle = '#000'; g.lineWidth = 2.6 * s; for (const k of [.66, .8, .94]) { g.beginPath(); for (let i = 0; i < 6; i++) g.lineTo(...under(i, k)); g.stroke(); } g.restore();
      const eye = under(1, .18); g.fillStyle = '#fff'; g.beginPath(); g.arc(...eye, 5.2 * s, 0, TAU); g.fill(); g.fillStyle = '#000'; g.beginPath(); g.arc(eye[0], eye[1], 2.8 * s, 0, TAU); g.fill();
      const fin = (i, k, l, a) => { const p = under(i, k), q = at(i) + side * a; g.beginPath(); limb(g, [[...p, 15 * s], [...plus(p, turn([-l * .5 * s, 0], q)), 12 * s], [...plus(p, turn([-l * s, side * -10 * s], q)), 3 * s]]); g.fill(); }; g.strokeStyle = '#fff'; g.lineWidth = 5 * s; const beat = Math.sin(e.t * 4) * .22; fin(3, .72, 108, -.95 + beat); fin(8, -.9, 34, .75);
      const end = pts.at(-1), a = at(n - 1); for (const f of [-1, 1]) { g.beginPath(); limb(g, [[...end, 8 * s], [...plus(end, turn([-26 * s, f * 26 * s], a)), 12 * s], [...plus(end, turn([-52 * s, f * 62 * s], a)), 3 * s]]); g.fill(); }
      g.restore();
    }
    function draw() {
      const { W, H, U, t } = e; e.paint('#ffffff', '#000000'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.fillStyle = '#efefef'; g.beginPath(); g.arc(W * (e.phone ? .7 : .76), H * .42, Math.min(H * .22, W * .3), 0, TAU); g.fill();
      g.strokeStyle = '#000'; g.lineCap = g.lineJoin = 'round'; for (const q of gulls) { const f = Math.sin(t * 5 + q.s * 2) * (Math.sin(t * .7 + q.s * 2) > 0 ? 9 : 1.5) * U, y = q.y + Math.sin(t * .9 + q.s) * 9 * U; g.lineWidth = 4.500 * U; g.beginPath(); g.moveTo(q.x - 22 * U, y - 5 * U + f); g.quadraticCurveTo(q.x - 9 * U, y - 11 * U, q.x, y); g.quadraticCurveTo(q.x + 9 * U, y - 11 * U, q.x + 22 * U, y - 5 * U + f); g.stroke(); }
      bars(0, '#dcdcdc'); const back = whale && !whale.gone && whale.to < 0; if (back) fish(); g.font = name.font; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; const left = (W - name.wide) / 2; name.letters.forEach((l, i) => { const f = float[i]; g.save(); g.translate(left + l.m, f.y + 26 * U); g.rotate(f.a); g.fillStyle = '#000'; g.strokeStyle = '#fff'; g.lineJoin = 'round'; g.lineWidth = 12 * U; g.strokeText(l.c, 0, 0); g.fillText(l.c, 0, 0); g.restore(); });
      if (whale && !whale.gone && !back) fish(); bars(1, '#8d8d8d'); g.fillStyle = '#000'; for (const d of drops) { g.beginPath(); g.arc(d.x, d.y, d.r, 0, TAU); g.fill(); } bars(2, '#000');
    }
    return { begin, tick, draw, moment: 2.2, hold(on, x) { held = on; if (on) push(x ?? e.W / 2, 240 * e.U); } };
  });
}
