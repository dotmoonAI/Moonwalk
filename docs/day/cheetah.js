/* A cheetah at full speed. Two feet push, it flies stretched out, two feet catch it, it flies folded up, and again.
   A paw that is down stays exactly where it came down; the leg is worked out from there. */
const Cheetah = (() => {
  const RAD = Math.PI / 180, TAU = Math.PI * 2, mix = (a, b, k) => a + (b - a) * k, clamp = v => Math.min(1, Math.max(0, v)), soft = k => { k = clamp(k); return k * k * (3 - 2 * k); };
  const turn = ([x, y], a) => { const c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c]; }, plus = (a, b) => [a[0] + b[0], a[1] + b[1]], both = (a, b, k) => [mix(a[0], b[0], k), mix(a[1], b[1], k)];
  /** A soft line through marks [when, x, y]. */
  const through = (k, m) => { let i = 0; while (i < m.length - 2 && k > m[i + 1][0]) i++; const a = m[Math.max(0, i - 1)], b = m[i], c = m[i + 1], d = m[Math.min(m.length - 1, i + 2)], h = c[0] - b[0], t = clamp((k - b[0]) / h); return [1, 2].map(n => { const s1 = (c[n] - a[n]) / (c[0] - a[0] || 1) * h, s2 = (d[n] - b[n]) / (d[0] - b[0] || 1) * h, t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * b[n] + (t3 - 2 * t2 + t) * s1 + (3 * t2 - 2 * t3) * c[n] + (t3 - t2) * s2; }); };
  // When each paw comes down in a stride, and how long it stays: the far one, then the near one.
  const FEET = [{ hind: true, down: .0, near: false }, { hind: true, down: .1, near: true }, { hind: false, down: .5, near: false }, { hind: false, down: .61, near: true }], STAY = .2, STRIDE = 500, HIP = -60, SHOULDER = 56, TALL = 101;
  /** path: how high the ground is that it runs on, a step: where a paw may come down near x (or null: nothing there), both in its own measure. */
  return function ({ path, step, landed }) {
    let x = 0, stride = 0, start = 0, size = STRIDE, long = STRIDE, extra = 0, feet = [], now = null, plan = null, pace = 1, stay = STAY;
    // A stride can have a longer flight in it. That is a leap.
    const phase = at => { const d = at - start, a = .36 * size; return d < a ? d / size : d < a + extra + .12 * size ? .36 + .12 * (d - a) / (extra + .12 * size) : (d - extra) / size; }, where = p => start + p * size + (p > .42 ? extra : 0);
    const hold = (f, at) => { const near = at + (f.hind ? HIP : SHOULDER) + (f.hind ? 40 : 46); return step(near); };
    /** The faster it goes, the longer its strides: a paw is down for as much ground as before, and for less of the time. */
    function begin(at) { start = at; size = STRIDE * pace; stay = STAY / pace; extra = plan?.(at, size) ?? 0; long = size + extra; stride++; }
    function reset(at) { const p = plan; plan = null; x = at; begin(at); plan = p; feet = FEET.map(f => ({ ...f, spot: null, from: -9, left: null })); now = null; tick(0); }
    /** d: how far it ran. */
    function tick(d) {
      x += d; while (x >= start + long) begin(start + long); const p = phase(x), base = path(x), rise = Math.atan2(path(x + 70) - path(x - 70), 140);
      const fold = Math.cos(TAU * (p - .9)), high = TALL + 7 * Math.cos(2 * TAU * (p - .4)) - 5 * Math.max(0, fold), pitch = rise * .85 + 6.5 * RAD * Math.sin(TAU * (p - .55)), c = [x, base - high], half = mix(1.07, .8, (fold + 1) / 2);
      const hip = plus(c, turn([HIP * half, 3], pitch)), chest = plus(c, turn([SHOULDER * half, 0], pitch)), back = plus(c, turn([-4, -8 - 15 * fold], pitch));
      feet = feet.map(f => { const q = ((p - f.down) % 1 + 1) % 1, joint = f.hind ? hip : chest; let { spot, last } = f; const key = stride - (p < f.down ? 1 : 0);
        if (q < stay) { if (f.key !== key) { const at = hold(f, where(f.down)); spot = at; f = { ...f, key }; if (at && d) landed?.(at); } } else if (spot) { last = [spot.x - joint[0], spot.y - joint[1]]; spot = null; }
        let paw, k = clamp((q - stay) / (1 - stay)); if (spot) paw = [spot.x, spot.y - 4]; else {
          const l = last ?? (f.hind ? [-78, 84] : [-70, 84]), next = f.hind ? [46, 84] : [54, 88], air = q < stay; paw = plus(joint, turn(air ? mix2(next, l, q / stay, 18) : f.hind ? through(k, [[0, l[0], l[1]], [.16, -112, 52], [.36, -72, 28], [.62, 14, 36], [.84, 66, 56], [1, ...next]]) : through(k, [[0, l[0], l[1]], [.18, -84, 44], [.4, -30, 22], [.62, 36, 26], [.84, 90, 48], [1, ...next]]), rise * .6));
          if (!air && k > .86) { const t = hold(f, where(f.down) + (p >= f.down ? long : 0)); if (t && Math.abs(t.x - paw[0]) < 90) paw = both(paw, [t.x, t.y - 4], soft((k - .86) / .14)); } }
        return { ...f, spot, last, paw, q, k }; });
      now = { p, c, hip, chest, back, pitch, rise, fold, head: plus([x + 118, base - TALL - 31 - 2.5 * Math.cos(2 * TAU * (p - .4))], [0, rise * 70]), base };
    }
    const mix2 = (a, b, k, up) => { const m = both(a, b, k); return [m[0], m[1] - Math.sin(k * Math.PI) * up]; };
    // ---- how it looks
    const bend = (a, b, l1, l2, way) => { const x = b[0] - a[0], y = b[1] - a[1], q = Math.hypot(x, y) || 1, tight = Math.min(1, .5 + q / (l1 + l2) * .75); l1 *= tight; l2 *= tight; const d = Math.min(q, l1 + l2 - .5), m = (d * d + l1 * l1 - l2 * l2) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - m * m)); return [a[0] + x / q * m - y / q * h * way, a[1] + y / q * m + x / q * h * way]; };
    const row = (p, fn) => { for (let i = 0; i < p.length - 1; i++) { const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(p.length - 1, i + 2)], m = Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / 1.6) + 1; for (let j = 0; j <= m; j++) { const t = j / m; fn([0, 1, 2].map(k => .5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3)), (i + t) / (p.length - 1)); } } };
    const limb = (g, p) => row(p, ([x, y, r]) => { g.moveTo(x + r, y); g.arc(x, y, Math.max(.4, r), 0, TAU); }), at = (p, r) => [p[0], p[1], r];
    function leg(g, f) {
      const { hip, chest, pitch } = now, { paw, q, k } = f, down = !!f.spot;
      if (f.hind) { const a = down ? mix(-62, -128, q / stay) : k < .3 ? mix(-128, -196, soft(k / .3)) : mix(-196, -62, soft((k - .3) / .7)), root = plus(hip, turn([1, 5], pitch)), hock = plus(paw, turn([-31, 0], (a + 180) * RAD)), knee = bend(root, hock, 45, 45, -1); limb(g, [at(plus(root, [-2, -3]), 22), at(both(root, knee, .55), 17.5), at(knee, 10.5), at(both(knee, hock, .5), 6.6), at(hock, 5)]); limb(g, [at(hock, 5), at(both(hock, paw, .6), 4), at(paw, 4.4)]); toes(g, paw, down ? 0 : a + 62); return; }
      const a = down ? mix(-104, -62, q / stay) : k < .35 ? mix(-62, 40, soft(k / .35)) : mix(40, -112, soft((k - .35) / .6)), root = plus(chest, turn([-3, 9], pitch)), wrist = plus(paw, [Math.cos(a * RAD) * 17, Math.sin(a * RAD) * 17]), elbow = bend(root, wrist, 39, 44, 1); limb(g, [at(plus(root, [0, -8]), 17), at(both(root, elbow, .6), 12), at(elbow, 8), at(both(elbow, wrist, .5), 5.6), at(wrist, 4.4)]); limb(g, [at(wrist, 4.4), at(paw, 4.2)]); toes(g, paw, down ? 0 : (a + 95) * .8);
    }
    const toes = (g, p, a) => limb(g, [at(p, 4.3), at(plus(p, turn([9, .6], a * RAD)), 3.4)]);
    /** skin: its colour. shade: the legs on the far side. ink: the spots. */
    function draw(g, { skin, shade, ink }) {
      const { hip, chest, back, pitch, head, p, fold, rise } = now; for (const [i, f] of feet.entries()) if (!f.near) { g.fillStyle = shade; g.beginPath(); leg(g, f, i); g.fill('nonzero'); }
      const root = plus(hip, turn([-17, -9], pitch)), tail = [at(root, 7)]; let o = root; for (let i = 0; i < 6; i++) { const a = Math.PI + rise * .5 + (.34 - i * .1) + Math.sin(TAU * p - 1.2 - i * .75) * (.12 + i * .075); o = plus(o, [Math.cos(a) * 23, Math.sin(a) * 23]); tail.push(at(o, 5.4 - i * .28)); }
      const spine = [at(plus(hip, turn([-6, -2], pitch)), 21), at(both(hip, back, .55), 19), at(plus(back, [0, 4]), 20.5), at(plus(both(back, chest, .6), [0, 5]), 25), at(plus(chest, turn([2, 3], pitch)), 24.5)], neck = [at(plus(chest, turn([4, -4], pitch)), 21), at(plus(both(chest, head, .55), [0, 0]), 13.5), at(plus(head, [-6, 2]), 12.5)];
      g.fillStyle = skin; g.beginPath(); limb(g, tail); limb(g, spine); limb(g, neck); limb(g, [at(head, 13), at(plus(head, [9, 2.5]), 10.5), at(plus(head, [19, 6]), 7)]); limb(g, [at(plus(head, [-7, -9]), 5.4), at(plus(head, [-10, -13]), 4)]); g.fill('nonzero');
      for (const f of feet) if (f.near) { g.beginPath(); leg(g, f); g.fill('nonzero'); }
      // The spots are sewn on: they go where the back goes.
      g.fillStyle = ink; g.beginPath(); const marks = []; row(spine, (v, k) => marks.push([v, k])); const dot = (k, side, r) => { const [i, m] = [Math.round(k * (marks.length - 1)), marks.length - 1], [v] = marks[Math.min(m, i)], [b] = marks[Math.min(m, i + 2)], [a] = marks[Math.max(0, i - 2)], w = Math.atan2(b[1] - a[1], b[0] - a[0]), q = plus(v, turn([0, side * v[2]], w)); g.moveTo(q[0] + r, q[1]); g.ellipse(q[0], q[1], r * 1.25, r, w, 0, TAU); };
      for (let i = 0; i < 9; i++) { dot(.03 + i * .115, -.62, 2.9); dot(.085 + i * .115 > 1 ? 1 : .085 + i * .115, -.12, 3.1); if (i > 2) dot(.03 + i * .115, .34, 2.5); }
      for (const f of feet) if (f.near) { const j = f.hind ? plus(hip, turn([3, 8], pitch)) : plus(chest, turn([-3, 12], pitch)); for (const [a, b] of f.hind ? [[-8, 6], [5, 2], [1, 13]] : [[-4, 6], [4, 10]]) { g.moveTo(j[0] + a + 2.4, j[1] + b); g.arc(j[0] + a, j[1] + b, 2.4, 0, TAU); } }
      for (const [k, s] of [[.5, .02], [.62, .3], [.76, -.2]]) { const q = both(neck[0], neck[2], k); g.moveTo(q[0] + 2.2, q[1] - 6 + s * 20); g.arc(q[0], q[1] - 6 + s * 20, 2.2, 0, TAU); }
      limb(g, [at(tail[6], 3.9), at(plus(tail[6], [tail[6][0] - tail[5][0], tail[6][1] - tail[5][1]].map(v => v * .28)), 3.4)]); for (const i of [4, 5]) limb(g, [at(both(tail[i], tail[i + 1], .3), tail[i][2] + .15), at(both(tail[i], tail[i + 1], .5), tail[i][2] + .05)]);
      const eye = plus(head, [7, -2.5]); g.moveTo(eye[0] + 2.5, eye[1]); g.arc(eye[0], eye[1], 2.5, 0, TAU); limb(g, [at(plus(eye, [1, 1.500]), 1.3), at(plus(eye, [4.500, 7]), 1.2), at(plus(eye, [6, 12]), 1)]); g.moveTo(head[0] + 27, head[1] + 4); g.arc(head[0] + 24, head[1] + 4, 3, 0, TAU); g.moveTo(head[0] - 6, head[1] - 11); g.arc(head[0] - 9, head[1] - 11, 2.4, 0, TAU); g.fill('nonzero');
    }
    return { reset, tick, draw, get x() { return x; }, get now() { return now; }, get feet() { return feet; }, /** Asked once a stride: how much farther should this one fly? */ set plan(fn) { plan = fn; }, /** 1 is its usual stride, 2 is twice as long. From the next stride on. */ set pace(v) { pace = Math.max(1, v); } };
  };
})();
/** What catches fire when it doesn't stop: flames behind the paws, and prints that go on burning. All of it in the measure of the cheetah. heat: 0 is none, and there is no most. */
Cheetah.fire = () => {
  const TAU = Math.PI * 2, INKS = [['#e8321a', 1, 1], ['#ff9a1f', .7, .74], ['#ffe97a', .38, .46]]; let trails = [], sparks = [], prints = [], due = 0, clock = 0;
  const lick = (g, x, y, r, a, long) => { const c = Math.cos(a), s = Math.sin(a); g.moveTo(x + c * long, y + s * long); g.quadraticCurveTo(x + c * r * .9 - s * r * 1.05, y + s * r * .9 + c * r * 1.05, x - s * r, y + c * r); g.arc(x, y, r, a + TAU / 4, a - TAU / 4); g.quadraticCurveTo(x + c * r * .9 + s * r * 1.05, y + s * r * .9 - c * r * 1.05, x + c * long, y + s * long); };
  /** One tongue: round where it burns, and torn into points on its way back. */
  function tongue(g, x, t, k, till) {
    const l = t.dots, n = Math.max(2, Math.floor(l.length * till)); if (l.length < 3) return; const up = [], down = []; for (let i = 0; i < n; i++) { const p = l[i], q = l[Math.min(l.length - 1, i + 1)], o = l[Math.max(0, i - 1)], dx = q.x - o.x, dy = q.y - o.y, m = Math.hypot(dx, dy) || 1, f = i / (n - 1), w = t.r * k * (1 - f) ** .8 * Math.min(1, .72 + f * 2.2), saw = v => { const u = ((v % 1) + 1) % 1; return u < .8 ? u / .8 : (1 - u) / .2; }, a = w * (.72 + .75 * f ** .5 * saw(f * 2.6 - clock * 5.2 + t.s)), b = w * (.72 + .55 * f ** .5 * saw(f * 2.2 - clock * 4.6 + t.s + .5)); up.push([x + p.x - dy / m * a, p.y + dx / m * a]); down.push([x + p.x + dy / m * b, p.y - dx / m * b]); }
    const all = [...up, ...down.reverse()], [h] = l, r = t.r * k * .72; g.moveTo(...all[0]); for (const p of all.slice(1)) g.lineTo(...p); g.closePath(); g.fill(); g.beginPath(); g.arc(x + h.x, h.y, r, 0, TAU);
  }
  return {
    clear() { trails = []; sparks = []; prints = []; }, /** live: where that print is by now, if what it is on can move. */ print(x, y, heat, live) { if (heat > .12) { prints.push({ x, y, live, a: 0, h: 13 + 11 * Math.min(2, heat) }); if (prints.length > 60) prints.shift(); } },
    feed(cat, heat, h) {
      clock += h; for (const p of prints) { p.a += h; if (p.live) [p.x, p.y] = p.live(); } prints = prints.filter(p => p.a < 1.1); for (const b of sparks) { b.a += h; b.x += b.vx * h; b.y += b.vy * h; } sparks = sparks.filter(b => b.a < b.life); if (heat <= 0) { trails = []; return; }
      const big = Math.min(1, heat) ** .6 * (1 + .4 * Math.log(1 + heat)), wind = 190 + 230 * Math.log(1 + heat * 2), life = .16 + .13 * Math.min(1, heat) + .05 * Math.log(1 + heat), from = cat.feet.map(f => [f.paw[0] - 1, f.paw[1] - 5, 1]); if (heat > 1.6) { const k = Math.min(1, heat - 1.6), n = cat.now; from.push([n.hip[0] - 20, n.hip[1] - 10, k * 1.25], [n.back[0], n.back[1] - 13, k * .95], [n.chest[0] - 6, n.chest[1] - 15, k * .8]); }
      from.forEach(([x, y, k], i) => { const t = trails[i] ??= { s: i * .37, x: x - cat.x, y, dots: [] }, late = 1 - .0001 ** h; t.r = 9.5 * big * k; t.x += (x - cat.x - t.x) * late; t.y += (y - t.y) * late; const lagX = (t.x + cat.x - x) * .35, lagY = (t.y - y) * .8; t.dots = Array.from({ length: 16 }, (_, j) => { const f = j / 15, a = f * life; return { x: x - cat.x - wind * a * (1 + a) + lagX * f, y: y - 60 * a + lagY * f + Math.sin(clock * 19 + i * 2.1 - f * 6) * 5.500 * big * f }; }); });
      due += h * (7 + 5 * Math.min(4, heat)); while (due > 1) { due--; const [x, y, k] = from[Math.floor(Math.random() * from.length)]; sparks.push({ x: x - cat.x - 20, y: y - 6, vx: -wind * (1 + .7 * Math.random()), vy: -30 - 120 * Math.random(), r: (1.6 + 2.2 * Math.random()) * big * k, a: 0, life: .35 + .3 * Math.random() }); }
    },
    /** First what burns behind the legs, then what burns before them. */
    draw(g, cat) { for (const [ink, k, till] of INKS) { g.fillStyle = ink; g.beginPath(); for (const p of prints) { const q = Math.min(1, p.a * 12) * (1 - (p.a / 1.1) ** 2); for (const [o, s] of [[-9, .62], [0, 1], [9, .7]]) lick(g, p.x + o, p.y - 3 * k, 5.4 * q * k * s + .2, -TAU / 4 + Math.sin(clock * 13 + p.x + o) * .22 - .12, p.h * q * k * s + 1); } g.fill('nonzero'); for (const t of trails) { g.beginPath(); tongue(g, cat.x, t, k, till); g.fill('nonzero'); } if (k > .5) { g.beginPath(); for (const b of sparks) { const r = b.r * (1 - b.a / b.life) * k; if (r > .2) lick(g, cat.x + b.x, b.y, r, Math.atan2(b.vy, b.vx), r * 3); } g.fill('nonzero'); } } },
  };
};
/** The real upper edge of a letter, column by column: [how far from its middle, how high]. */
Cheetah.edge = (char, wide, size, font) => { const c = document.createElement('canvas'), q = Math.min(1, 300 / size), h = Math.ceil(size * q * 1.05), low = h - size * q * .06; c.width = Math.ceil(wide * q) + 8; c.height = h; const x = c.getContext('2d', { willReadFrequently: true }); x.font = font(size * q); x.fillText(char, 4, low); const { data, width } = x.getImageData(0, 0, c.width, h), list = []; for (let i = 4; i < width - 4; i++) { let y = 0; while (y < h && data[(y * width + i) * 4 + 3] < 128) y++; if (y < h) list.push([(i - 4) / q - wide / 2, (low - y) / q]); } return list; };
/** The line that a body takes over them, from how high they are every few steps. One thin tall letter doesn't lift all of it. */
Cheetah.over = (tops, gap) => { const n = tops.length, at = i => tops[Math.min(n - 1, Math.max(0, i))], smooth = (l, w) => l.map((_, i) => { let a = 0, b = 0; for (let j = -w; j <= w; j++) { const g = 1 + Math.cos(j / (w + 1) * Math.PI); a += l[Math.min(n - 1, Math.max(0, i + j))] * g; b += g; } return a / b; }), wide = Math.round(105 / gap), usual = tops.map((_, i) => { const l = []; for (let j = -wide; j <= wide; j++) l.push(at(i + j)); return l.sort((a, b) => a - b)[wide]; }), high = smooth(tops, Math.round(60 / gap)), low = smooth(usual, Math.round(75 / gap)); return high.map((v, i) => Math.max(low[i], v - 40)); };
