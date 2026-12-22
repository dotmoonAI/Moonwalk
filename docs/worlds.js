/* The opening of DotMoon's page: everything there is to know, inside one dot. The dot that ends the headline opens, and the camera falls in.
   Every world hides a dot, and in that dot is the next world: a question, the planets, the Earth, a city, an eye, a maze, mathematics,
   machines, music, a flower, a cell, an atom, a game, software. And the last one ends in the question again, so it never stops.
   Each world is drawn in a circle of radius 1. `door` says where its dot is, how big, and how much the camera rolls on the way in. */
const { sin, cos, PI, min, max, abs, hypot, floor, sqrt, atan2, exp, log } = Math, TAU = PI * 2;
const clamp = (v, a = 0, b = 1) => min(b, max(a, v)), smooth = (t, a = 0, b = 1) => { t = clamp((t - a) / (b - a)); return t * t * (3 - 2 * t); }, mix = (a, b, t) => a + (b - a) * t;
const chance = seed => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

/** What the worlds draw with: ink on paper, whichever way round that is in there. */
class Pen {
  constructor(c) { this.c = c; }
  /** Is any of this on the picture? Deep in a world, most of it isn't. */
  sees(x, y, r) { const [a, b, far] = this.view; return hypot(x - a, y - b) < far + r; }
  dot(x, y, r, paint = this.ink) { if (!this.sees(x, y, r)) return; const { c } = this; c.beginPath(); c.arc(x, y, max(0, r), 0, TAU); c.fillStyle = paint; c.fill(); }
  ring(x, y, r, w, paint = this.ink) { const { c } = this; c.beginPath(); c.arc(x, y, max(0, r), 0, TAU); c.lineWidth = w; c.strokeStyle = paint; c.stroke(); }
  line(w, make, paint = this.ink) { const { c } = this; c.beginPath(); make(c); c.lineWidth = w; c.strokeStyle = paint; c.stroke(); }
  shape(make, paint = this.ink) { const { c } = this; c.beginPath(); make(c); c.fillStyle = paint; c.fill(); }
  box(x, y, w, h, r, paint = this.ink) { const { c } = this; c.beginPath(); c.roundRect(x, y, w, h, r); c.fillStyle = paint; c.fill(); }
  frame(x, y, w, h, r, thick, paint = this.ink) { const { c } = this; c.beginPath(); c.roundRect(x, y, w, h, r); c.lineWidth = thick; c.strokeStyle = paint; c.stroke(); }
  write(text, x, y, size, turn = 0, paint = this.ink, weight = 600) {
    if (size * this.px < 1.6 || !this.sees(x, y, size * text.length * .4)) return; const { c } = this;
    c.save(); c.translate(x, y); if (turn) c.rotate(turn); c.scale(size / 100, size / 100); c.font = `${weight} 100px "Hanken Grotesk",system-ui,sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = paint; c.fillText(text, 0, 0); c.restore();
  }
}

const WORLDS = [
  // ---------- a question: "why", in all the languages ----------
  {
    door: () => [0, .455, .098, .5],
    why: ['why', 'por quê', 'なぜ', 'warum', 'чому', 'لماذا', 'pourquoi', '왜', 'क्यों', 'perché', 'γιατί', '为什么', 'neden', 'dlaczego', 'למה', 'varför', 'kenapa', 'ทำไม', 'miért', 'tại sao', 'কেন', 'miksi', 'proč', 'почему', 'cur', 'waarom', 'چرا', 'hvorfor', 'por qué', 'kwa nini', 'de ce', 'ஏன்', 'zergatik', 'pam', 'ինչու', 'რატომ'],
    draw(p, t) {
      // As many words as fit in each ring, evenly spread
      if (!this.rings) { const { c } = p; let n = 0; c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.font = '600 100px "Hanken Grotesk",system-ui,sans-serif'; this.rings = [[.64, .066, 1], [.735, .058, -1], [.82, .050, 1], [.895, .043, -1], [.96, .036, 1]].map(([r, size, way], q) => { const all = [], round = TAU * r; let full = 0; for (;;) { const text = this.why[(n * 5 + q * 11) % 36], l = c.measureText(text).width / 100 * size; if (full + l + size * .62 > round) break; all.push([text, full + l / 2]); full += l + size * .62; n++; } const more = (round - full) / all.length; return { r, size, way, all: all.map(([text, at], i) => [text, (at + i * more) / r]) }; }); c.restore(); }
      for (const { r, size, way, all } of this.rings) for (const [text, at] of all) { const a = at + way * t * .05; p.write(text, sin(a) * r, -cos(a) * r, size, a); }
      p.c.lineCap = 'butt'; p.c.lineJoin = 'round'; p.line(.152, c => { c.arc(0, -.235, .225, PI * 1.03, PI * 2.20); c.bezierCurveTo(.095, -.01, .0, .03, 0, .27); });
    },
  },
  // ---------- the planets ----------
  {
    door(t) { const a = 2.45 - t * .10; return [cos(a) * .47, sin(a) * .47, .068, -.7]; },
    stars: (r => [...Array(150)].map(() => { const a = r() * TAU, d = .2 + .8 * sqrt(r()); return [cos(a) * d, sin(a) * d, .0014 + .003 * r() ** 3]; }))(chance(4)),
    draw(p, t) {
      for (const [x, y, r] of this.stars) p.dot(x, y, r); for (const [r, w] of [[.20, .004], [.31, .004], [.47, .006], [.62, .004], [.76, .004], [.87, .004]]) p.ring(0, 0, r, w);
      p.line(.0035, c => { for (let i = 0; i < 180; i++) { const a = i / 180 * TAU + t * .01, r = i % 15 ? i % 5 ? .955 : .94 : .915; c.moveTo(cos(a) * r, sin(a) * r); c.lineTo(cos(a) * .975, sin(a) * .975); } });
      p.shape(c => { for (let i = 0; i < 24; i++) { const a = i / 24 * TAU + t * .05, l = i % 2 ? .146 : .168; c.moveTo(cos(a - .07) * .115, sin(a - .07) * .115); c.lineTo(cos(a) * l, sin(a) * l); c.lineTo(cos(a + .07) * .115, sin(a + .07) * .115); } }); p.dot(0, 0, .108);
      for (const [r, a0, v, s] of [[.20, 1, .5, .017], [.31, 4.2, .3, .029], [.62, 5.6, .072, .024], [.76, .35, .05, .078], [.87, 3.75, .034, .052]]) {
        const a = a0 - t * v, x = cos(a) * r, y = sin(a) * r; p.dot(x, y, s + .014, p.paper); p.dot(x, y, s);
        if (s === .078) { p.c.save(); p.c.beginPath(); p.c.arc(x, y, s, 0, TAU); p.c.clip(); for (const [d, w] of [[-.042, .008], [-.014, .013], [.022, .007], [.047, .01]]) p.line(w, c => { c.moveTo(x - .1, y + d); c.lineTo(x + .1, y + d); }, p.paper); p.c.restore(); }
        if (s === .052) { p.line(.021, c => c.ellipse(x, y, .103, .028, -.4, 0, TAU), p.paper); p.line(.010, c => c.ellipse(x, y, .100, .026, -.4, 0, TAU)); p.shape(c => c.arc(x, y, s, PI - .4, TAU - .4)); }
      }
      const [x, y, r] = this.door(t), m = t * .8; p.dot(x, y, r + .016, p.paper); p.ring(x, y, .115, .0035); p.dot(x + cos(m) * .115, y + sin(m) * .115, .015);
    },
  },
  // ---------- the Earth, and everything that crosses it ----------
  {
    land: 'AwAADBIG_cR_n_rRv_8_yQP__4D8wEf_-QB_cBP__9AB_4AP___gAB_8AP-__4AAP_AAxm__wAAD_gAET3_9AAAB_gADwf__kAAAD8AAP____AAAABwAAP_u__wAAAAGEAA__-ffAAAAADkAA__uHGAAAAAAMAAP__AQ4AAAAAADgAf_-BAgAAAAAAHwAd_8ABAAAAAAAP4AA_4AAIAAAAAAP-AA_wABIYAAAAAP_gAfwAAgHAAAAAP_gAfgAAACAAAAAf8AD-QAAEAAAAAB_gAfkAAH4CAAAA_gAPsAAf4AAAAB8AA8AAD_gAAAAeAAOAAB_gAAAA4AAgAAIcAAAAcAAAAAAYIAABAAAAAAAIAADAAAAAAAAAAgAAAAAAAAEAAAAAA',
    towns: [[40.7, -74], [51.5, 0], [35.7, 139.7], [-23.5, -46.6], [6.5, 3.4], [28.6, 77.2], [-33.9, 18.4], [55.7, 37.6], [30, 31.2], [1.3, 103.8], [-1.3, 36.8], [48.8, 2.3], [64.1, -21.9], [19.4, -99.1], [41, 29], [24.4, 54.4], [14.7, -17.4], [-34.6, -58.4]],
    trips: [[0, 1], [3, 4], [1, 5], [4, 10], [6, 8], [7, 9], [11, 16], [12, 7], [0, 16], [3, 6], [8, 15], [14, 1], [10, 5], [13, 11], [17, 4], [6, 9], [15, 2], [3, 11]],
    spin: t => (14 + 34 * sin(t * .11)) * PI / 180,
    at(lat, lon, t) { const a = lat * PI / 180, b = lon * PI / 180 - this.spin(t), y = sin(a), z = cos(a) * cos(b), k = .21; return [cos(a) * sin(b), -(y * cos(k) - z * sin(k)), y * sin(k) + z * cos(k)]; },
    door(t) { const [x, y] = this.at(4, 21, t); return [x * .8, y * .8, .062, .75]; },
    dots() { let i = 0; const all = [], abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'; for (let lat = 78; lat >= -54; lat -= 4) { const m = Math.round(90 * cos(lat * PI / 180)); for (let j = 0; j < m; j++, i++) if (abc.indexOf(this.land[floor(i / 6)]) >> 5 - i % 6 & 1) all.push([lat, -180 + 360 * (j + .5) / m]); } return all; },
    draw(p, t) {
      this.all ??= this.dots(); const R = .8, [dx, dy] = this.door(t); p.ring(0, 0, R + .012, .007); p.ring(0, 0, R + .05, .0025);
      p.shape(c => { for (const [lat, lon] of this.all) { const [x, y, z] = this.at(lat, lon, t); if (z < .03 || !p.sees(x * R, y * R, .03) || hypot(x * R - dx, y * R - dy) < .088) continue; const r = .0215 * sqrt(z); c.moveTo(x * R + r, y * R); c.arc(x * R, y * R, r, 0, TAU); } });
      for (const [i, [a, b]] of this.trips.entries()) {
        const s = (t * .17 + i * .377) % 1.5, A = this.at(...this.towns[a], t), B = this.at(...this.towns[b], t), w = Math.acos(clamp(A[0] * B[0] + A[1] * B[1] + A[2] * B[2], -1, 1)), from = smooth(s, .55, 1.3), to = smooth(s, 0, .8); if (to - from < .004) continue;
        const spot = k => { const u = sin((1 - k) * w) / sin(w), v = sin(k * w) / sin(w), h = R * (1 + .30 * w / 2 * sin(k * PI)); return [0, 1, 2].map(q => (A[q] * u + B[q] * v) * h); };
        for (const [paint, thick] of [[p.paper, .021], [p.ink, .0095]]) p.line(thick, c => { let on = false; for (let k = 0; k <= 30; k++) { const [x, y, z] = spot(mix(from, to, k / 30)); if (z < 0 && hypot(x, y) < R) { on = false; continue; } on ? c.lineTo(x, y) : c.moveTo(x, y); on = true; } }, paint);
        const [x, y, z] = spot(to); if (z > 0) { p.dot(x, y, .022, p.paper); p.dot(x, y, .016); }
      }
      p.ring(dx, dy, .079, .005);
      p.line(.004, c => c.ellipse(0, 0, .945, .25, -.42, 0, TAU)); for (let i = 0; i < 3; i++) { const a = t * .3 + i * TAU / 3, x = cos(a) * .945, y = sin(a) * .25, q = cos(-.42), s = sin(-.42); p.dot(x * q - y * s, x * s + y * q, .014); }
    },
  },
  // ---------- a city, from above ----------
  {
    heart: [-.16, .10], door() { return [...this.heart, .088, -.9]; },
    plan() {
      const r = chance(21), R = [.165, .285, .42, .575, .75, .945, 1.16, 1.4], many = [12, 12, 24, 24, 48, 48, 48], all = []; for (let i = 0; i < 7; i++) for (let j = 0; j < many[i]; j++) { const kind = r(), cut = R[i + 1] - R[i] > .13 && kind < .55; const [a, b, s] = [R[i], R[i + 1], TAU / many[i]]; if (cut) { const m = mix(a, b, .35 + r() * .3); all.push([a, m, j * s, s, 1], [m, b, j * s, s, r() < .1 ? 0 : 1]); } else all.push([a, b, j * s, s, kind > .93 ? 0 : 1]); }
      this.streets = R; this.cars = [...Array(190)].map(() => { const ring = r() < .5, i = 1 + floor(r() * 5); return { ring, r: R[i], a: ring ? r() * TAU : floor(r() * 12) / 12 * TAU, from: r() * 1.5, way: r() < .5 ? 1 : -1, v: .035 + .05 * r() }; }); return all;
    },
    draw(p, t) {
      this.blocks ??= this.plan(); const [hx, hy] = this.heart, { c } = p; c.save(); c.translate(hx, hy); p.view[0] -= hx; p.view[1] -= hy;
      const g = .0135; c.lineJoin = 'round';
      for (const [r0, r1, a, s, full] of this.blocks) { const m = (r0 + r1) / 2; if (!p.sees(cos(a + s / 2) * m, sin(a + s / 2) * m, .14)) continue; const w = floor(a / (TAU / 12) + .01) * TAU / 12 - a > -.01 ? g * 1.25 : g * .62, e = floor((a + s) / (TAU / 12) + .01) * TAU / 12 - a - s > -.01 ? g * 1.25 : g * .62, A = r0 + g, B = r1 - g;
        const make = c => { c.arc(0, 0, B, a + w / B, a + s - e / B); c.arc(0, 0, A, a + s - e / A, a + w / A, true); c.closePath(); }; if (full) p.shape(make); else { p.line(.004, make); for (let i = 1; i < 4; i++) for (let j = 1; j < 3; j++) { const q = a + s * i / 4, d = mix(A, B, j / 3); p.dot(cos(q) * d, sin(q) * d, .0095); } } }
      const river = c => { c.moveTo(-1.5, .95); c.bezierCurveTo(-.7, .75, -.35, .30, .15, .42); c.bezierCurveTo(.6, .52, .62, .0, 1.4, -.25); }; p.line(.115, river); p.line(.103, river, p.paper); c.save(); c.setLineDash([.05, .035, .02, .06]); for (const [o, v] of [[-.024, 1], [.008, .7], [.03, 1.2]]) { c.save(); c.translate(o * .3, o); c.lineDashOffset = -t * .035 * v; p.line(.0032, river); c.restore(); } c.restore();
      p.ring(0, 0, .105, .003); p.ring(0, 0, .152, .003);
      for (const q of this.cars) { const k = q.from + t * q.v * q.way, d = q.ring ? q.r + q.way * .0055 : .15 + ((k % 1.2) + 1.2) % 1.2, a = q.ring ? q.a + k / q.r * .8 : q.a + q.way * .0065 / d; p.dot(cos(a) * d, sin(a) * d, .0044); }
      c.restore(); p.view[0] += hx; p.view[1] += hy;
    },
  },
  // ---------- somebody's eye ----------
  {
    look(t) { return [this.see[0] * .06 + .05 * sin(t * .5), this.see[1] * .035 + .02 * sin(t * .37 + 1)]; }, see: [0, 0], door(t) { const [x, y] = this.look(t); return [x * 1.25, y * 1.25, .088, .8]; },
    hair: (r => [...Array(150)].map((_, i) => [i / 150, .6 + .4 * r(), r()]))(chance(9)),
    draw(p, t) {
      const { c } = p, [x, y] = this.look(t), W = .86, H = .43, lid = c => { c.moveTo(-W, .03); c.bezierCurveTo(-W * .52, -H * 1.32, W * .46, -H * 1.36, W, -.02); c.bezierCurveTo(W * .5, H * 1.22, -W * .5, H * 1.22, -W, .03); c.closePath(); };
      // Rays all around, the way an engraver would do it
      p.line(.0042, c => { for (const [a, l, q] of this.hair) { const b = a * TAU, w = .01 * sin(t * .8 + q * 9), e = 1 / sqrt((cos(b) / .9) ** 2 + (sin(b) / .47) ** 2), f = mix(e + .05, 1.06, l * .5 + .06 * sin(t * .6 + a * TAU * 5)); c.moveTo(cos(b) * (e + .035), sin(b) * (e + .035)); c.lineTo(cos(b + w) * f, sin(b + w) * f); } });
      p.shape(lid); c.save(); c.beginPath(); lid(c); c.clip(); p.dot(x, y, .335, p.paper);
      p.line(.0062, c => { for (let i = 0; i < 110; i++) { const a = i / 110 * TAU, l = .30 - .028 * abs(sin(i * 12.9)), s = .155 + .035 * abs(sin(i * 7.7 + 1)) + .006 * sin(t + i); c.moveTo(x + cos(a) * s, y + sin(a) * s); c.lineTo(x + cos(a + .05 * sin(i * 3)) * l, y + sin(a + .05 * sin(i * 3)) * l); } });
      p.ring(x, y, .313, .007); p.dot(x * 1.15, y * 1.15, .142, p.paper); p.ring(x * 1.2, y * 1.2, .114, .0055); c.restore();
      p.line(.022, c => { c.moveTo(-W * .96, -.13); c.bezierCurveTo(-W * .5, -H * 1.62, W * .5, -H * 1.66, W * .98, -.17); });
    },
  },
  // ---------- a maze, and a mind finding its way through ----------
  {
    door: () => [0, 0, .082, -.8], many: [8, 16, 16, 32, 32, 32, 64, 64], first: .135, wide: .105,
    dig() {
      const { many } = this, r = chance(77), key = (i, j) => i * 64 + j, from = { 0: -1 }, open = new Set(), stack = [[0, 0]], next = (i, j) => { const n = many[i], all = [[i, (j + 1) % n], [i, (j + n - 1) % n]]; if (i) all.push([i - 1, floor(j * many[i - 1] / n)]); if (i < 7) for (let q = many[i + 1] / n, k = 0; k < q; k++) all.push([i + 1, j * q + k]); return all; };
      while (stack.length) { const [i, j] = stack.at(-1), free = next(i, j).filter(([a, b]) => !(key(a, b) in from)); if (!free.length) { stack.pop(); continue; } const [a, b] = free[floor(r() * free.length)]; from[key(a, b)] = key(i, j); open.add(key(a, b) + ',' + key(i, j)).add(key(i, j) + ',' + key(a, b)); stack.push([a, b]); }
      // From the way in that takes the most thinking
      let best = []; for (let j = 0; j < 64; j++) { const way = []; for (let k = key(7, j); k >= 0; k = from[k]) way.push(k); if (way.length > best.length && way.length < 74) best = way; } this.way = best; this.open = open; this.kids = {}; for (const k in from) (this.kids[from[k]] ||= []).push(+k);
      this.wrong = []; for (const [i, k] of best.entries()) for (let q of this.kids[k] || []) if (!best.includes(q)) { const go = [k]; while (q !== undefined && go.length < 6) { go.push(q); q = this.kids[q]?.[0]; } this.wrong.push([i / best.length, this.trail(go)]); }
      this.right = [[...this.mid(best[0], 1.02)], ...this.trail(best), [0, 0]]; let l = 0; this.far = this.right.map((q, i) => l += i ? hypot(q[0] - this.right[i - 1][0], q[1] - this.right[i - 1][1]) : 0);
    },
    mid(k, at) { const i = floor(k / 64), a = (k % 64 + .5) / this.many[i] * TAU, d = at || this.first + (i + .5) * this.wide; return [cos(a) * d, sin(a) * d]; },
    trail(way) { const all = [this.mid(way[0])]; for (let q = 1; q < way.length; q++) { const [k, m] = [way[q - 1], way[q]], [i, j] = [floor(k / 64), floor(m / 64)], a = (k % 64 + .5) / this.many[i] * TAU; let b = (m % 64 + .5) / this.many[j] * TAU; while (b - a > PI) b -= TAU; while (b - a < -PI) b += TAU; const d = this.first + (min(i, j) === i && i !== j ? i + .5 : i + .5) * this.wide, e = this.first + (j + .5) * this.wide; for (let s = 1; s <= 5; s++) { const g = mix(a, b, s / 5); all.push([cos(g) * d, sin(g) * d]); } all.push([cos(b) * e, sin(b) * e]); } return all; },
    part(c, all, k) { const n = (all.length - 1) * clamp(k); if (n <= 0) return; c.moveTo(...all[0]); for (let i = 1; i <= n; i++) c.lineTo(...all[i]); const i = floor(n), f = n - i; if (f && all[i + 1]) c.lineTo(mix(all[i][0], all[i + 1][0], f), mix(all[i][1], all[i + 1][1], f)); },
    draw(p, t, age) {
      if (!this.way) this.dig(); const { many, first, wide, open } = this, { c } = p, k = smooth(age, .1, 3.3), way = this.way[0] % 64; c.lineCap = 'round'; c.lineJoin = 'round';
      p.line(.0125, c => { for (let i = 0; i < 8; i++) { const n = many[i], d = first + i * wide, s = TAU / n; for (let j = 0; j < n; j++) { const me = i * 64 + j, a = j * s; if (!open.has(me + ',' + (i * 64 + (j + n - 1) % n))) { c.moveTo(cos(a) * d, sin(a) * d); c.lineTo(cos(a) * (d + wide), sin(a) * (d + wide)); } if (i ? !open.has(me + ',' + ((i - 1) * 64 + floor(j * many[i - 1] / n))) : j) { c.moveTo(cos(a) * d, sin(a) * d); c.arc(0, 0, d, a, a + s); } } } const d = first + 8 * wide, s = TAU / 64; c.moveTo(cos((way + 1) * s) * d, sin((way + 1) * s) * d); c.arc(0, 0, d, (way + 1) * s, way * s + TAU); });
      for (const [when, go] of this.wrong) p.line(.017, c => this.part(c, go, 1.25 * smooth(k, when * .97, when * .97 + .10) * (1 - smooth(k, when * .97 + .13, when * .97 + .26))));
      const L = this.far.at(-1) * k; let i = 0; while (i < this.far.length - 1 && this.far[i + 1] < L) i++; p.line(.043, c => this.part(c, this.right, (i + (L - this.far[i]) / max(1e-6, (this.far[i + 1] ?? 9e9) - this.far[i])) / (this.right.length - 1)));
    },
  },
  // ---------- mathematics: circles on circles drawing a wave ----------
  {
    hub: [-.40, -.02], door() { return [...this.hub, .075, .9]; }, pi: '3.14159265358979323846264338327950288419716939937510582097494459230781640628620899862803482534211706798214808651328230664709384460955058223172',
    laws: [['E = mc²', -.42, -.62, .085], ['a² + b² = c²', .22, -.73, .066], ['F = ma', .52, -.50, .08], ['∇·E = ρ/ε₀', -.10, -.50, .056], ['+ 1 = 0', .20, .60, .088], ['e', -.055, .60, .088], ['iπ', .003, .567, .052], ['i² = −1', -.50, .55, .07], ['Σ 1/n² = π²/6', -.16, .755, .056], ['S = k log W', .50, .44, .06], ['φ = 1.6180339…', .35, .742, .05], ['Ĥψ = Eψ', -.66, .40, .055], ['∫ eˣ dx = eˣ', .60, -.33, .048], ['P(A|B)', -.70, -.40, .05], ['x = (−b ± √(b² − 4ac)) / 2a', -.02, -.865, .042], ['0, 1, 1, 2, 3, 5, 8, 13, 21', 0, .865, .042]],
    draw(p, t) {
      for (let i = 0; i < 126; i++) { const a = i / 126 * TAU - t * .045; p.write(this.pi[i], sin(a) * .948, -cos(a) * .948, .052, a); }
      for (const [s, x, y, z] of this.laws) p.write(s, x, y, z); const [hx, hy] = this.hub, w = t * 1.15, right = .045; let [x, y] = [hx, hy]; const f = q => { let v = hy; for (let n = 1; n < 10; n += 2) v += .235 / n * sin(n * q); return v; };
      for (let n = 1; n < 10; n += 2) { const r = .235 / n, [a, b] = [x, y]; p.ring(a, b, r, n > 1 ? .004 : .008); x += r * cos(n * w); y += r * sin(n * w); p.line(.0065, c => { c.moveTo(a, b); c.lineTo(x, y); }); }
      p.line(.0035, c => { c.moveTo(right, hy); c.lineTo(.90, hy); c.moveTo(right, hy - .3); c.lineTo(right, hy + .3); for (let i = 1; i < 9; i++) { c.moveTo(right + i * .1, hy - .012); c.lineTo(right + i * .1, hy + .012); } });
      p.line(.0035, c => { c.moveTo(x, y); c.lineTo(right, y); }); p.c.lineJoin = 'round'; p.line(.015, c => { c.moveTo(right, f(w)); for (let i = 1; i <= 170; i++) c.lineTo(right + i * .005, f(w - i * .075)); }); p.dot(right, y, .019); p.dot(x, y, .015); p.dot(hx, hy, .095, p.paper); p.ring(hx, hy, .095, .005);
    },
  },
  // ---------- machines ----------
  {
    door: () => [-.17, .13, .082, -.6],
    gear(p, x, y, n, turn, kind) {
      const m = .0262, r = n * m / 2, a = TAU / n, { c } = p; if (!p.sees(x, y, r + .04)) return; c.save(); c.translate(x, y); c.rotate(turn); c.lineJoin = 'round';
      p.shape(c => { for (let i = 0; i < n; i++) { const b = i * a; for (const [d, q] of [[r - m * 1.02, -.29], [r + m * .15, -.22], [r + m * .82, -.12], [r + m * .82, .12], [r + m * .15, .22], [r - m * 1.02, .29]]) c.lineTo(cos(b + q * a) * d, sin(b + q * a) * d); } c.closePath(); });
      if (kind) { const inner = max(.05, r * .3), out = r - m * 2.7; for (let i = 0; i < kind; i++) { const b = i / kind * TAU, s = TAU / kind; p.shape(c => { const g = .017; c.arc(0, 0, out, b + g / out, b + s - g / out); c.arc(0, 0, inner, b + s - g / inner, b + g / inner, true); c.closePath(); }, p.paper); } }
      c.restore();
    },
    draw(p, t) {
      const m = .0262, main = [-.17, .13, 44, 0], turn = t * .16, all = [[...main, turn, 0]], join = (from, n, angle, kind) => { const [x, y, k, , o] = all[from], d = (k + n) * m / 2; all.push([x + cos(angle) * d, y + sin(angle) * d, n, 0, angle + PI + PI / n - (o - angle) * k / n, kind]); };
      join(0, 20, -.55, 5); join(1, 32, .25, 6); join(0, 14, 1.15, 0); join(3, 26, .35, 5); join(0, 24, -1.75, 6); join(5, 16, -.35, 0); join(6, 30, -.25, 5); join(0, 18, 2.75, 5); join(8, 26, 1.9, 6); join(4, 12, 1.2, 0); join(5, 22, -2.6, 5); join(2, 16, 1.1, 0);
      for (const [x, y, n, , o, kind] of all.slice(1)) { this.gear(p, x, y, n, o, kind); p.dot(x, y, min(.03, n * m * .15), kind ? p.ink : p.paper); if (kind) p.dot(x, y, .013, p.paper); }
      const [x, y] = main; this.gear(p, x, y, 44, turn, 0); p.dot(x, y, .47, p.paper); p.c.save(); p.c.translate(x, y); p.c.rotate(turn); for (let i = 0; i < 7; i++) { p.c.rotate(TAU / 7); p.shape(c => { c.moveTo(.1, -.06); c.quadraticCurveTo(.24, -.012, .485, -.052); c.lineTo(.485, .052); c.quadraticCurveTo(.24, .012, .1, .06); }); } p.c.restore();
      p.dot(x, y, .155); p.dot(x, y, .112, p.paper);
    },
  },
  // ---------- music ----------
  {
    wave: (x, t) => .085 * sin(x * 2.6 - t * .7) + .035 * sin(x * 5.3 + t * .5), space: .1,
    spot(x, line, t) { return [x, this.wave(x, t) + line * this.space / 2]; }, door(t) { return [...this.spot(.12, -1, t), .075, .7]; },
    notes: [[-.78, 3, 1], [-.60, 0, 2], [-.42, 1, 0], [-.25, 2, 3], [-.07, -2, 3], [.12, -1, 1], [.34, 1, 2], [.52, 0, 0], [.74, 3, 1]],
    draw(p, t) {
      const { c } = p; c.lineCap = 'round'; for (let i = -2; i <= 2; i++) p.line(.0065, c => { for (let k = 0; k <= 60; k++) { const x = -1.05 + k * .035; c.lineTo(x, this.wave(x, t) + i * this.space); } });
      // The sound itself, all around it
      p.line(.0088, c => { for (let i = 0; i < 180; i++) { const a = i / 180 * TAU, n = .5 + .5 * sin(a * 3 + t * .9) * sin(a * 5 - t * .6) + .32 * sin(a * 11 + t * 1.3) * sin(a * 2 - t * .4), l = .02 + .25 * clamp(n) ** 1.5 * (.35 + .65 * sin(a) ** 2); c.moveTo(cos(a) * .965, sin(a) * .965); c.lineTo(cos(a) * (.965 - l), sin(a) * (.965 - l)); } });
      let beam; for (const [x, l, kind] of this.notes) {
        const [a, b] = this.spot(x, l, t), main = x === .12, up = -1, s = a - up * (main ? .068 : .057), e = b + up * .36; c.save(); c.translate(a, b); if (!main) { c.rotate(-.35); c.scale(1.25, .92); } p.dot(0, 0, main ? .075 : .051); c.restore();
        p.line(.015, c => { c.moveTo(s, b); c.lineTo(s, e); }); if (kind === 2) beam = [s, e]; if (kind === 0) p.shape(c => { c.moveTo(beam[0] - .0075, beam[1]); c.lineTo(s + .0075, e); c.lineTo(s + .0075, e + .05); c.lineTo(beam[0] - .0075, beam[1] + .05); });
        if (kind === 1 && !main) p.shape(c => { c.moveTo(s, e - .008); c.bezierCurveTo(s + .012, e + .09, s + .115, e + .10, s + .078, e + .225); c.bezierCurveTo(s + .09, e + .14, s + .035, e + .115, s, e + .10); });
      }
    },
  },
  // ---------- a flower: the angle nature counts with ----------
  {
    door: () => [0, 0, .088, -.75],
    draw(p, t) {
      const { c } = p, turn = t * .035, leaf = (n, r0, r1, w, off, paint, edge) => { for (let i = 0; i < n; i++) { const a = i / n * TAU + turn + off; c.save(); c.rotate(a); const l = r1 + .012 * sin(t * .7 + i * 2.4), make = c => { c.moveTo(r0, 0); c.bezierCurveTo(r0 + .08, -w * 1.15, l - .16, -w, l, 0); c.bezierCurveTo(l - .16, w, r0 + .08, w * 1.15, r0, 0); }; p.shape(make, paint); p.line(edge, make, p.paper); p.line(.0045, c => { c.moveTo(r0 + .12, 0); c.lineTo(l - .09, 0); }, p.paper); c.restore(); } };
      leaf(21, .42, .985, .092, .15, p.ink, .012); leaf(21, .40, .86, .086, 0, p.ink, .014); p.dot(0, 0, .565, p.paper);
      p.shape(c => { for (let i = 14; i < 620; i++) { const r = .0221 * sqrt(i), a = i * 2.399963 + turn * (1 + .0), s = (.0052 + .0102 * smooth(r, .08, .5)) * (1 + .22 * sin(r * 17 - t * 1.1)); if (!p.sees(cos(a) * r, sin(a) * r, .02)) continue; c.moveTo(cos(a) * r + s, sin(a) * r); c.arc(cos(a) * r, sin(a) * r, s, 0, TAU); } }); p.dot(0, 0, .104, p.paper);
    },
  },
  // ---------- life ----------
  {
    door: t => [-.10 + .012 * sin(t * .5), .05 + .012 * cos(t * .43), .105, .65],
    blob(c, x, y, r, t, seed, wob = .035) { for (let i = 0; i <= 72; i++) { const a = i / 72 * TAU, d = r * (1 + wob * sin(a * 3 + t * .6 + seed) + wob * .7 * sin(a * 5 - t * .45 + seed * 2)); c.lineTo(x + cos(a) * d, y + sin(a) * d); } c.closePath(); },
    draw(p, t) {
      const { c } = p, [x, y] = this.door(t), r = chance(12); c.lineJoin = c.lineCap = 'round';
      for (const [a, b, s, q] of [[.80, -.62, .30, 1], [-.86, .60, .27, 2], [.74, .74, .33, 3], [-.72, -.80, .31, 4], [1.03, .10, .20, 5], [-1.04, -.12, .19, 6]]) { p.line(.016, c => this.blob(c, a, b, s, t, q)); p.dot(a + .02 * sin(t * .4 + q), b, s * .3); for (let i = 0; i < 9; i++) { const g = i * 2.4 + q + t * .05, d = s * (.48 + .035 * (i % 5)); p.dot(a + cos(g) * d, b + sin(g) * d, .008 + .006 * (i % 3)); } }
      p.shape(c => this.blob(c, 0, 0, .70, t, 0, .024), p.paper); p.line(.026, c => this.blob(c, 0, 0, .70, t, 0, .024)); p.line(.005, c => this.blob(c, 0, 0, .665, t, 0, .024));
      for (const [k, d] of [.225, .262, .299, .336].entries()) p.line(.0105, c => { for (let i = 0; i <= 60; i++) { const a = mix(-2.6 + k * .16, .55 + k * .25, i / 60), e = d + .011 * sin(a * 13 + t * .8 + k * 2); c.lineTo(x + cos(a) * e, y + sin(a) * e); } });
      p.ring(x, y, .165, .012); for (let i = 0; i < 16; i++) { const a = i / 16 * TAU + t * .06; p.dot(x + cos(a) * .165, y + sin(a) * .165, .0125, p.paper); }
      for (const [a, b, g, l] of [[.36, .30, .5, .2], [-.38, .42, -.5, .19], [.40, -.22, -1.0, .18], [-.42, -.27, .7, .17], [.03, .50, .05, .17]]) { c.save(); c.translate(a + .012 * sin(t * .5 + a * 9), b + .012 * cos(t * .4 + b * 9)); c.rotate(g + .08 * sin(t * .3 + a * 5)); p.box(-l / 2, -.05, l, .1, .05); p.line(.0115, c => { for (let i = 0; i <= 8; i++) c.lineTo(-l / 2 + .03 + i * (l - .06) / 8, i % 2 ? .027 : -.027); }, p.paper); c.restore(); }
      for (let i = 0; i < 95; i++) { const a = r() * TAU, d = .20 + .44 * sqrt(r()), v = .15 * (r() - .5), s = .0035 + .009 * r() ** 3; p.dot(cos(a + t * v) * d, sin(a + t * v) * d, s); }
    },
  },
  // ---------- matter ----------
  {
    door: () => [0, 0, .078, -.85], names: 'H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe'.split(' '),
    draw(p, t) {
      const { c } = p; for (const [i, n] of this.names.entries()) { const a = i / 54 * TAU + t * .03; p.write(n, sin(a) * .945, -cos(a) * .945, .056, a); } p.ring(0, 0, .885, .004);
      for (let i = 0; i < 9; i++) { const a = i / 9 * PI + t * .02; p.line(.0055, c => c.ellipse(0, 0, .80, .235, a, 0, TAU)); }
      for (let i = 0; i < 9; i++) { const a = i / 9 * PI + t * .02; for (let k = 0; k < 14; k++) { const b = t * (1.5 + .13 * i) * (i % 2 ? 1 : -1) + i * 2.1 - k * .035 * (i % 2 ? 1 : -1), x = cos(b) * .80, y = sin(b) * .235, q = .027 * (1 - k / 14); p.dot(x * cos(a) - y * sin(a), x * sin(a) + y * cos(a), k ? q * .8 : .027); } }
      p.dot(0, 0, .185, p.paper); for (let i = 0; i < 14; i++) { const a = i * 2.399963 + t * .12, d = .118 + .012 * sin(t * .9 + i * 2), x = cos(a) * d, y = sin(a) * d; p.dot(x, y, .043, p.paper); p.dot(x, y, .037); if (i % 2) p.dot(x, y, .026, p.paper); } p.dot(0, 0, .092, p.paper);
    },
  },
  // ---------- strategy: a game with more positions than there are atoms ----------
  {
    gap: .105, door() { return [0, 0, .048, .8]; },
    play: '0,0,1 1,1,0 1,0,1 2,0,0 0,1,0 -1,1,1 2,1,1 3,1,0 2,2,1 1,2,0 1,3,1 0,2,1 0,3,0 -1,0,0 -1,-1,1 -2,0,1 -2,1,0 -2,-1,0 -1,-2,1 -3,0,1 0,-1,0 1,-1,1 0,-2,0 1,-2,0 2,-1,1 2,-2,0 3,-1,0 3,0,1 4,0,0 3,-2,1 4,-1,1 -3,2,0 -3,1,1 -4,2,1 -2,3,1 -3,3,0 -4,3,0 -1,4,1 0,4,1 -2,4,0 1,4,0 2,4,0 3,3,1 4,2,0 4,3,1 5,2,1 5,1,0 6,3,1 -4,-2,1 -3,-3,0 -4,-3,0 -5,-2,0 -2,-4,0 -1,-4,1 0,-4,1 -5,-1,1 -6,-3,1 1,-5,0 3,-5,1 4,-4,0 5,-4,1 5,-3,0 6,-2,1 2,-4,1 -1,6,0 1,6,1 3,6,0 4,5,1 -4,5,0 -5,4,1 -6,1,0 -6,0,1 7,0,0 6,-1,0 -3,-6,1 -1,-7,0 1,-7,1 -5,-5,0 5,5,0 -3,7,1 -7,-2,0'.split(' ').map(s => s.split(',').map(Number)),
    draw(p, t, age) {
      const g = this.gap, { c } = p, n = 34 + 48 * smooth(age, 0, 4.4); c.lineCap = 'butt'; p.line(.0052, c => { for (let i = -10; i <= 10; i++) { c.moveTo(i * g, -1.1); c.lineTo(i * g, 1.1); c.moveTo(-1.1, i * g); c.lineTo(1.1, i * g); } }); for (const i of [-6, 0, 6]) for (const j of [-6, 0, 6]) p.dot(i * g, j * g, .013);
      for (const [i, [x, y, white]] of this.play.entries()) { const k = smooth(n - i, 0, 2.6); if (!k) break; const r = .048 * (1 + .7 * (1 - k)) * min(1, k * 3), a = x * g, b = y * g; p.dot(a, b, r + .006, p.paper); if (white) p.dot(a, b, r); else { p.dot(a, b, r, p.ink); p.dot(a, b, r - .0085, p.paper); } if (i && n - i > 1 && n - i < 3.2) p.ring(a, b, .024, .007, white ? p.paper : p.ink); }
    },
  },
  // ---------- and what we make with all of it ----------
  {
    door: () => [.02, .505, .072, -.6],
    tiles: [c => { c.moveTo(-.4, .1); c.lineTo(-.1, .4); c.lineTo(.45, -.35); }, c => { c.arc(0, 0, .42, 0, TAU); c.moveTo(0, -.22); c.lineTo(0, 0); c.lineTo(.18, .12); }, c => { c.rect(-.42, -.3, .84, .6); c.moveTo(-.42, -.3); c.lineTo(0, .08); c.lineTo(.42, -.3); }, c => { for (const [i, h] of [.2, .5, .32, .68].entries()) { c.moveTo(-.36 + i * .24, .36); c.lineTo(-.36 + i * .24, .36 - h); } }, c => { c.moveTo(-.2, -.36); c.lineTo(.36, 0); c.lineTo(-.2, .36); c.closePath(); }, c => { for (let i = 0; i <= 24; i++) c.lineTo(-.45 + i * .0375, .24 * sin(i * .8) * sin(i / 24 * PI)); }, c => { c.moveTo(-.12, -.38); c.lineTo(-.4, 0); c.lineTo(-.12, .38); c.moveTo(.12, -.38); c.lineTo(.4, 0); c.lineTo(.12, .38); }, c => { c.arc(-.08, -.08, .3, 0, TAU); c.moveTo(.14, .14); c.lineTo(.42, .42); }],
    code: [[0, .20], [0, .34, .12], [1, .16, .22], [1, .30], [2, .24, .10], [2, .13, .13], [1, .10], [1, .26, .14], [2, .32], [0, .08], [0, .22, .18]],
    draw(p, t, age) {
      const { c } = p, s = .205; c.lineCap = c.lineJoin = 'round'; let n = 0; for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++, n++) { const [a, b] = [x * s + (y % 2 ? s / 2 : 0), y * s]; if (hypot(a, b) > 1.12 || abs(a) < .70 && b > -.60 && b < .67 || !p.sees(a, b, .1)) continue; const up = .5 + .5 * sin(n * 1.7 + t * .5), z = .076 + .006 * up, i = (n * 5 + 3) % 8; c.save(); c.translate(a, b); n % 3 ? p.frame(-z, -z, 2 * z, 2 * z, .036, .0085) : p.box(-z, -z, 2 * z, 2 * z, .036); c.scale(.095, .095); p.line(.115, this.tiles[i], n % 3 ? p.ink : p.paper); c.restore(); }
      const [L, T, W, H] = [-.62, -.53, 1.28, .90]; p.box(L, T, W, H, .06, p.paper); p.frame(L, T, W, H, .06, .016); p.line(.009, c => { c.moveTo(L, T + .105); c.lineTo(L + W, T + .105); c.moveTo(.02, T + .105); c.lineTo(.02, T + H); }); for (let i = 0; i < 3; i++) p.dot(L + .06 + i * .052, T + .053, .0165);
      // It gets written on the left, and appears on the right
      const k = age * 6.2; let from = 0; for (const [i, [tab, ...bars]] of this.code.entries()) { let x = L + .06 + tab * .055; for (const b of bars) { const w = b * clamp((k - from) / b / 10); from += b * 7; if (w > .012) p.box(x, T + .16 + i * .062, w, .025, .0125); x += b + .022; } }
      const e = (a, b) => { const q = clamp((age - a) / (b - a)); return 1 - (1 - q) ** 4; }, a = e(.4, 1.5), b = e(1.0, 2.1), d = e(1.6, 2.7), x = .075, y = T + .16; if (a) p.box(x, y, .53 * a, .30, min(.03, .26 * a)); if (a > .5) { const w = clamp(a * 2 - 1); p.line(.012, c => { for (let i = 0; i <= 40 * w; i++) c.lineTo(x + .05 + i * .0108, y + .15 + .075 * sin(i * .42 - t * 1.6) * sin(i / 40 * PI)); }, p.paper); }
      for (let i = 0; i < 3; i++) { const w = clamp(b * 3 - i * .8); if (w) { c.save(); c.translate(x + .08 + i * .185, y + .42); c.scale(w, w); i === 1 ? p.box(-.08, -.08, .16, .16, .035) : p.frame(-.072, -.072, .144, .144, .035, .013); c.scale(.09, .09); p.line(.11, this.tiles[[4, 6, 0][i]], i === 1 ? p.paper : p.ink); c.restore(); } } if (d) { p.box(x, y + .55, .53 * d, .03, .015); p.box(x, y + .61, .34 * d, .03, .015); }
      // The bar underneath, and the hand on its way to it
      p.box(-.37, .435, .78, .14, .07); p.dot(.02, .505, .086, p.paper); p.line(.0095, c => { for (let i = 0; i < 9; i++) for (const q of [-1, 1]) { const h = .008 + .022 * abs(sin(i * 1.3 + t * 1.4)) * sin((i + 1) / 10 * PI) * 1.5, v = .02 + q * (.13 + i * .023); c.moveTo(v, .505 - h); c.lineTo(v, .505 + h); } }, p.paper);
      const m = smooth(age, 1.4, 3.4), hx = mix(.46, .115, m), hy = mix(-.05, .56, m) - .06 * sin(m * PI); c.save(); c.translate(hx, hy); c.scale(.15, .15); const arrow = c => { c.moveTo(0, 0); c.lineTo(.92, .36); c.lineTo(.5, .52); c.lineTo(.34, .94); c.closePath(); }; p.line(.3, arrow, p.paper); p.line(.12, arrow); p.shape(arrow, p.paper); c.restore();
    },
  },
];

class Worlds {
  constructor(canvas) {
    this.canvas = canvas; this.still = matchMedia('(prefers-reduced-motion: reduce)').matches; this.c = canvas.getContext('2d'); this.pen = new Pen(this.c); this.z = 0; this.time = 0; this.scale = 1; this.slow = 16; this.night = 0; this.lean = [0, 0]; this.goal = [0, 0]; this.hurry = 0; this.level = 0; this.came = []; this.at = [0, 0, 0]; this.to = [0, 0, 0]; this.seen = true;
    new IntersectionObserver(e => { this.seen = e[0].isIntersecting; this.wake(); }).observe(canvas); addEventListener('visibilitychange', () => this.wake());
  }
  /** Where the dot rests, and how big it is. It glides there. */
  place(x, y, r) { this.to = [x, y, r]; if (!this.started || this.still || this.tired) this.at = [x, y, r]; if (this.started && !this.on) this.draw(); }
  /** The dot at `from` opens, takes the whole page, and we fall through everything until we land on Earth. */
  enter(from) {
    this.started = true; if (this.still) return this.appear(); this.from = from || [this.to[0], this.to[1], 0]; this.film = 0; this.at = [...this.from]; WORLDS[5].dig(); this.wake(); return new Promise(done => this.landed = done);
  }
  /** Without the film: it opens where it rests, at the Earth. */
  appear() { this.started = true; this.z = 2; this.time = 5; if (this.still) return this.draw(); this.at = [this.to[0], this.to[1], 0]; this.wake(); }
  static LONG = 7.4; static FAR = 16;
  /** Into the next world, now. */
  dive() { if (this.film === undefined) this.hurry = max(this.hurry, 1); if (this.tired) { this.z = floor(this.z) + 1; this.draw(); } }
  point(x, y) { this.mouse = [x, y]; this.goal = [clamp((x - this.to[0]) / 500, -1, 1), clamp((y - this.to[1]) / 400, -1, 1)]; }
  near(x, y) { return this.film === undefined && hypot(x - this.at[0], y - this.at[1]) < this.at[2]; }
  wake() { if (!this.on && this.started && !this.still && !this.tired && this.seen && !document.hidden) { this.on = true; this.last = 0; requestAnimationFrame(t => this.step(t)); } }
  step(now) {
    if (this.tired || !this.seen || document.hidden) { this.on = false; return; } requestAnimationFrame(t => this.step(t)); const real = this.last ? now - this.last : 16, dt = min(.05, real / 1000), soft = r => 1 - exp(-dt * r); this.last = now; this.time += dt;
    this.slow = this.slow * .94 + min(200, real) * .06; if (this.slow > 24 && this.scale > .5) { this.scale *= .8; this.slow = 17; } if (this.film === undefined && this.scale <= .5 && this.slow > 70) { this.tired = true; this.z = floor(this.z); this.at = [...this.to]; this.draw(); return; }
    this.lean = this.lean.map((v, i) => v + (this.goal[i] - v) * soft(4)); this.level += ((this.voice?.() || 0) - this.level) * soft(8); WORLDS[4].see = this.lean; const was = floor(this.z + .4);
    if (this.film !== undefined) this.fall(dt); else {
      // Slow while there's something to look at, quick on the way to the next
      const u = this.z - floor(this.z), pace = .085 + .72 * sin(u * PI) ** 2; this.z += dt * mix(pace, 1.5, this.hold ? min(1, this.hurry) : smooth(this.hurry)); this.hurry = this.hold ? min(1.4, this.hurry + dt * 2.5) : max(0, this.hurry - dt * 1.25); this.at = this.at.map((v, i) => v + (this.to[i] - v) * soft(7));
    }
    const is = floor(this.z + .4); if (is !== was) this.came[is % WORLDS.length] = this.time - (this.film === undefined ? 0 : 1.7); this.draw();
  }
  /** The opening, one shot: hang on the dot, open, look at the question, fall faster and faster, and slow down over the Earth. */
  fall(dt) {
    this.film += dt * (this.hold ? 2.5 : 1); const f = this.film, W = this.canvas.clientWidth, H = this.canvas.clientHeight, [x0, y0, r0] = this.from, [x1, y1, r1] = this.to, whole = hypot(W, H) / 2 * 1.01;
    const open = smooth(f, .35, 1.55) ** 2.2, shut = smooth(f, 5.8, 7.3), end = shut * shut * (3 - 2 * shut), wide = hypot(max(x0, W - x0), max(y0, H - y0)) * 1.02; let r = r0 < 1 ? whole * open : r0 * (wide / r0) ** open, x = x0, y = y0;
    // Once it covers everything it can slide to the middle without anybody seeing its edge
    const slide = smooth(f, 1.0, 2.3); x = mix(x0, W / 2, slide); y = mix(y0, H / 2, slide); if (f > 1.0) r = max(r, hypot(max(x, W - x), max(y, H - y)) * 1.01 * smooth(f, 1.0, 1.55)); if (f > 2.3) r = whole;
    this.at = [mix(x, x1, end), mix(y, y1, end), exp(mix(log(max(1, r)), log(r1), end))];
    const go = clamp((f - 1.25) / (Worlds.LONG - 1.25)), curve = k => { const a = .30, b = .72, area = a / 3 + (b - a) + (1 - b) / 3; return (k < a ? k ** 3 / a ** 2 / 3 : k < b ? a / 3 + k - a : a / 3 + b - a + (1 - b) / 3 * (1 - ((1 - k) / (1 - b)) ** 3)) / area; }; this.z = Worlds.FAR * curve(go);
    if (f >= 5.7) { this.landed?.(); this.landed = null; } if (f >= Worlds.LONG) { this.film = undefined; this.z = Worlds.FAR; }
  }
  /** One world, and through its dot the next. */
  world(k, px, view, depth) {
    const { c, pen } = this, n = WORLDS.length, w = WORLDS[(k % n + n) % n], ink = this.night ? '#fff' : '#000', paper = this.night ? '#000' : '#fff', dark = k % 2 === 0; pen.ink = dark ? paper : ink; pen.paper = dark ? ink : paper; pen.px = px; pen.view = view; const age = this.still || this.tired ? 9 : this.time - (this.came[(k % n + n) % n] ?? -9);
    if (px > 5) { c.save(); w.draw(pen, this.time, age); c.restore(); }
    const [x, y, r, roll] = w.door(this.time), at = px * r; if (at < .4) return; c.save(); c.translate(x, y); c.rotate(-roll); c.scale(r, r); c.beginPath(); c.arc(0, 0, 1, 0, TAU); c.fillStyle = dark ? paper : ink; c.fill();
    if (at > 5 && depth < 4 && hypot(view[0] - x, view[1] - y) < view[2] + r) { c.clip(); const q = [(view[0] - x) / r, (view[1] - y) / r]; this.world(k + 1, at, [q[0] * cos(roll) - q[1] * sin(roll), q[0] * sin(roll) + q[1] * cos(roll), view[2] / r], depth + 1); } c.restore();
  }
  draw() {
    const { canvas, c } = this, W = canvas.clientWidth, H = canvas.clientHeight, d = min(devicePixelRatio || 1, 2) * this.scale, w = Math.round(W * d), h = Math.round(H * d); if (!w) return; if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    let [x, y, r] = this.at; if (this.film === undefined) { r *= 1 + .035 * this.level; x += this.lean[0] * 7; y += this.lean[1] * 7; } c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, w, h); c.setTransform(d, 0, 0, d, 0, 0); if (r < .3) return;
    const ink = this.night ? '#fff' : '#000', paper = this.night ? '#000' : '#fff', k = floor(this.z), u = this.z - k, n = WORLDS.length, [dx, dy, dr, roll] = WORLDS[k % n].door(this.time), g = u * u * (3 - 2 * u), go = (1 - dr ** g) / (1 - dr), big = dr ** -u;
    c.save(); c.beginPath(); c.arc(x, y, r, 0, TAU); c.fillStyle = k % 2 ? paper : ink; c.fill(); c.save(); c.clip(); c.translate(x, y); c.scale(r * big, r * big); c.rotate(roll * g); c.translate(-dx * go, -dy * go); this.world(k, r * big * d, [dx * go, dy * go, min(1, hypot(max(x, W - x), max(y, H - y)) / r) / big], 0); c.restore();
    c.beginPath(); c.arc(x, y, r - .75, 0, TAU); c.lineWidth = 1.5; c.strokeStyle = ink; c.stroke(); c.restore();
  }
}
