/* The opening of DotMoon's page: everything there is to know, inside one dot. The dot that ends the headline opens, and the camera falls in.
   Every world hides a dot, and in that dot is the next, bigger world: a question, an atom, a cell, a flower, an eye, a maze, mathematics,
   machines, music, software, a game, a city, the planets, the Earth. First all of it at once, as a film. Then again beside the headline,
   slowly, and at the end of that the dots that draw the Earth's land become DotMoon's logo.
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
  ring(x, y, r, w, paint = this.ink) { const { c } = this; c.beginPath(); c.arc(x, y, max(0, r), 0, TAU); c.lineWidth = this.thick(w); c.strokeStyle = paint; c.stroke(); }
  /** Never thinner than the screen can show, or it goes grey and blurry. */
  thick(w) { return w && max(w, this.hair / this.px); }
  line(w, make, paint = this.ink) { const { c } = this; c.beginPath(); make(c); c.lineWidth = this.thick(w); c.strokeStyle = paint; c.stroke(); }
  shape(make, paint = this.ink) { const { c } = this; c.beginPath(); make(c); c.fillStyle = paint; c.fill(); }
  box(x, y, w, h, r, paint = this.ink) { const { c } = this; c.beginPath(); c.roundRect(x, y, w, h, r); c.fillStyle = paint; c.fill(); }
  frame(x, y, w, h, r, thick, paint = this.ink) { const { c } = this; c.beginPath(); c.roundRect(x, y, w, h, r); c.lineWidth = this.thick(thick); c.strokeStyle = paint; c.stroke(); }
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
  // ---------- a flower: the angle nature counts with ----------
  {
    door: () => [0, 0, .088, -.75],
    draw(p, t) {
      const { c } = p, turn = t * .035, leaf = (n, r0, r1, w, off, paint, edge) => { for (let i = 0; i < n; i++) { const a = i / n * TAU + turn + off; c.save(); c.rotate(a); const l = r1 + .012 * sin(t * .7 + i * 2.4), make = c => { c.moveTo(r0, 0); c.bezierCurveTo(r0 + .08, -w * 1.15, l - .16, -w, l, 0); c.bezierCurveTo(l - .16, w, r0 + .08, w * 1.15, r0, 0); }; p.shape(make, paint); p.line(edge, make, p.paper); p.line(.0045, c => { c.moveTo(r0 + .12, 0); c.lineTo(l - .09, 0); }, p.paper); c.restore(); } };
      leaf(21, .42, .985, .092, .15, p.ink, .012); leaf(21, .40, .86, .086, 0, p.ink, .014); p.dot(0, 0, .565, p.paper);
      p.shape(c => { for (let i = 14; i < 620; i++) { const r = .0221 * sqrt(i), a = i * 2.399963 + turn * (1 + .0), s = (.0052 + .0102 * smooth(r, .08, .5)) * (1 + .22 * sin(r * 17 - t * 1.1)); if (!p.sees(cos(a) * r, sin(a) * r, .02)) continue; c.moveTo(cos(a) * r + s, sin(a) * r); c.arc(cos(a) * r, sin(a) * r, s, 0, TAU); } }); p.dot(0, 0, .104, p.paper);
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
  // ---------- strategy: a game with more positions than there are atoms ----------
  {
    gap: .105, door() { return [0, 0, .048, .8]; },
    play: '0,0,1 1,1,0 1,0,1 2,0,0 0,1,0 -1,1,1 2,1,1 3,1,0 2,2,1 1,2,0 1,3,1 0,2,1 0,3,0 -1,0,0 -1,-1,1 -2,0,1 -2,1,0 -2,-1,0 -1,-2,1 -3,0,1 0,-1,0 1,-1,1 0,-2,0 1,-2,0 2,-1,1 2,-2,0 3,-1,0 3,0,1 4,0,0 3,-2,1 4,-1,1 -3,2,0 -3,1,1 -4,2,1 -2,3,1 -3,3,0 -4,3,0 -1,4,1 0,4,1 -2,4,0 1,4,0 2,4,0 3,3,1 4,2,0 4,3,1 5,2,1 5,1,0 6,3,1 -4,-2,1 -3,-3,0 -4,-3,0 -5,-2,0 -2,-4,0 -1,-4,1 0,-4,1 -5,-1,1 -6,-3,1 1,-5,0 3,-5,1 4,-4,0 5,-4,1 5,-3,0 6,-2,1 2,-4,1 -1,6,0 1,6,1 3,6,0 4,5,1 -4,5,0 -5,4,1 -6,1,0 -6,0,1 7,0,0 6,-1,0 -3,-6,1 -1,-7,0 1,-7,1 -5,-5,0 5,5,0 -3,7,1 -7,-2,0'.split(' ').map(s => s.split(',').map(Number)),
    draw(p, t, age) {
      const g = this.gap, { c } = p, n = 34 + 48 * smooth(age, 0, 4.4); c.lineCap = 'butt'; p.line(.0052, c => { for (let i = -10; i <= 10; i++) { c.moveTo(i * g, -1.1); c.lineTo(i * g, 1.1); c.moveTo(-1.1, i * g); c.lineTo(1.1, i * g); } }); for (const i of [-6, 0, 6]) for (const j of [-6, 0, 6]) p.dot(i * g, j * g, .013);
      for (const [i, [x, y, white]] of this.play.entries()) { const k = smooth(n - i, 0, 2.6); if (!k) break; const r = .048 * (1 + .7 * (1 - k)) * min(1, k * 3), a = x * g, b = y * g; p.dot(a, b, r + .006, p.paper); if (white) p.dot(a, b, r); else { p.dot(a, b, r, p.ink); p.dot(a, b, r - .0085, p.paper); } if (i && n - i > 1 && n - i < 3.2) p.ring(a, b, .024, .007, white ? p.paper : p.ink); }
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
    gone: 0, spin: t => (14 + 34 * sin(t * .11)) * PI / 180,
    at(lat, lon, t) { const a = lat * PI / 180, b = lon * PI / 180 - this.spin(t), y = sin(a), z = cos(a) * cos(b), k = .21; return [cos(a) * sin(b), -(y * cos(k) - z * sin(k)), y * sin(k) + z * cos(k)]; },
    door(t) { const [x, y] = this.at(4, 21, t); return [x * .8, y * .8, .062, .75]; },
    dots() { let i = 0; const all = [], abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'; for (let lat = 78; lat >= -54; lat -= 4) { const m = Math.round(90 * cos(lat * PI / 180)); for (let j = 0; j < m; j++, i++) if (abc.indexOf(this.land[floor(i / 6)]) >> 5 - i % 6 & 1) all.push([lat, -180 + 360 * (j + .5) / m]); } return all; },
    draw(p, t) {
      this.all ??= this.dots(); const R = .8, [dx, dy] = this.door(t), thin = 1 - smooth(this.gone, 0, .3); if (thin > 0) { p.ring(0, 0, R + .012, .007 * thin); p.ring(0, 0, R + .05, .0025 * thin); }
      if (!this.gone) p.shape(c => { for (const [lat, lon] of this.all) { const [x, y, z] = this.at(lat, lon, t); if (z < .03 || !p.sees(x * R, y * R, .03) || hypot(x * R - dx, y * R - dy) < .088) continue; const r = .0215 * sqrt(z); c.moveTo(x * R + r, y * R); c.arc(x * R, y * R, r, 0, TAU); } });
      if (thin <= 0) return; for (const [i, [a, b]] of this.trips.entries()) {
        const s = (t * .17 + i * .377) % 1.5, A = this.at(...this.towns[a], t), B = this.at(...this.towns[b], t), w = Math.acos(clamp(A[0] * B[0] + A[1] * B[1] + A[2] * B[2], -1, 1)), from = smooth(s, .55, 1.3), to = smooth(s, 0, .8); if (to - from < .004) continue;
        const spot = k => { const u = sin((1 - k) * w) / sin(w), v = sin(k * w) / sin(w), h = R * (1 + .30 * w / 2 * sin(k * PI)); return [0, 1, 2].map(q => (A[q] * u + B[q] * v) * h); };
        for (const [paint, thick] of [[p.paper, .021], [p.ink, .0095]]) p.line(thick * thin, c => { let on = false; for (let k = 0; k <= 30; k++) { const [x, y, z] = spot(mix(from, to, k / 30)); if (z < 0 && hypot(x, y) < R) { on = false; continue; } on ? c.lineTo(x, y) : c.moveTo(x, y); on = true; } }, paint);
        const [x, y, z] = spot(to); if (z > 0) { p.dot(x, y, .022 * thin, p.paper); p.dot(x, y, .016 * thin); }
      }
      p.ring(dx, dy, .079, .005 * thin);
      p.line(.004 * thin, c => c.ellipse(0, 0, .945, .25, -.42, 0, TAU)); for (let i = 0; i < 3; i++) { const a = t * .3 + i * TAU / 3, x = cos(a) * .945, y = sin(a) * .25, q = cos(-.42), s = sin(-.42); p.dot(x * q - y * s, x * s + y * q, .014 * thin); }
    },
  },
];

/** DotMoon's logo: a crescent and 31 dots, in a circle of radius 100. */
const LOGO = {
  dots: [[85.3, 17.04, 9.6], [62.65, 24.05, 9.6], [38.94, 23.98, 9.6], [16.34, 16.83, 9.6], [-3.1, 3.26, 9.6], [-17.61, -15.5, 9.6], [-25.85, -37.73, 9.6], [-27.08, -61.4, 9.6], [-21.18, -84.37, 9.6], [81.56, -6.05, 8], [61.72, 1.89, 8], [40.35, 1.89, 8], [20.51, -6.04, 8], [5.03, -20.78, 8], [-3.86, -40.21, 8], [-4.9, -61.56, 8], [2.06, -81.76, 8], [78.05, -29.05, 6.5], [61.89, -18.74, 6.5], [42.73, -18.05, 6.5], [25.86, -27.16, 6.5], [15.94, -43.56, 6.5], [15.7, -62.73, 6.5], [25.2, -79.38, 6.5], [69.52, -54.2, 5.1], [62.34, -38.95, 5.1], [45.78, -35.85, 5.1], [33.57, -47.47, 5.1], [35.86, -64.17, 5.1], [50.74, -72.09, 5.1], [49.31, -51.78, 3.9]],
  door: 4, moon: new Path2D('M90.55 33.35A96.5 96.5 0 1 1 -37.73 -88.82A95.5 95.5 0 0 0 90.55 33.35Z'),
  /** Is this spot in the crescent, at least `edge` from its rim? Its inner side is a circle too. */
  has(x, y, edge) { this.bite ??= (() => { const [a, b, c, d] = [90.55, 33.35, -37.73, -88.82], [mx, my] = [(a + c) / 2, (b + d) / 2], l = hypot(a - c, b - d), h = sqrt(95.5 ** 2 - l * l / 4), n = [(d - b) / l, (a - c) / l], one = [mx + n[0] * h, my + n[1] * h], two = [mx - n[0] * h, my - n[1] * h]; return one[0] > two[0] ? one : two; })(); return hypot(x, y) < 100 - edge && hypot(x - this.bite[0], y - this.bite[1]) > 92 + edge; },
  /** Which dot of the Earth goes where. The nearest ones become the logo's dots, and all the others fill its crescent. */
  plan(land, t) {
    const earth = WORLDS.at(-1), free = land.filter(([lat, lon]) => earth.at(lat, lon, t)[2] > .03).map(([lat, lon]) => { const [x, y] = earth.at(lat, lon, t); return { lat, lon, x: x * 100, y: y * 100 }; }), all = [];
    const take = (x, y, r, moon) => { let best = 0, far = 1e9; for (const [i, q] of free.entries()) { const d = hypot(q.x - x, q.y - y); if (d < far) { far = d; best = i; } } const [q] = free.splice(best, 1); all.push({ ...q, to: [x, y, r], moon, wait: clamp((x - y) / 280 + .5) }); };
    for (const [i, [x, y, r]] of this.dots.entries()) if (i !== this.door) take(x, y, r, false);
    let spots = [], gap = 4; do { gap += .1; spots = []; for (let j = -30; j <= 30; j++) for (let i = -30; i <= 30; i++) { const x = (i + (j & 1) / 2) * gap, y = j * gap * .866; if (this.has(x, y, gap * .5)) spots.push([x, y]); } } while (spots.length > free.length);
    // The farthest first, so nobody is left with a long way at the end
    spots.sort((a, b) => hypot(...b) - hypot(...a)); for (const [x, y] of spots) take(x, y, gap * .62, true); for (const q of free) { const [x, y] = spots[floor(abs(q.x * 7 + q.y * 13)) % spots.length]; all.push({ ...q, to: [x, y, gap * .62], moon: true, wait: clamp((x - y) / 280 + .5) }); }
    return all;
  },
};

class Worlds {
  constructor(canvas) {
    this.canvas = canvas; this.still = matchMedia('(prefers-reduced-motion: reduce)').matches; this.c = canvas.getContext('2d'); this.pen = new Pen(this.c); this.z = 0; this.time = 0; this.scale = 1; this.slow = 16; this.night = 0; this.lean = [0, 0]; this.goal = [0, 0]; this.level = 0; this.came = []; this.at = [0, 0, 0]; this.to = [0, 0, 0]; this.logo = 0; this.end = 0; this.hurry = 0; this.sharp = true; this.seen = true;
    new IntersectionObserver(e => { this.seen = e[0].isIntersecting; this.wake(); }).observe(canvas); addEventListener('visibilitychange', () => this.wake());
  }
  /** Where the logo rests, and how big it is. It glides there. */
  place(x, y, r) { this.to = [x, y, r]; if (!this.started || this.still) this.at = [x, y, r]; if (this.started && !this.on) this.draw(); }
  /** The dot at `from` opens, takes the whole page, and we fall through everything until we land on the Earth. */
  enter(from) {
    this.started = true; if (this.still) return this.appear(); this.again = !from && this.logo === 1; if (this.again) { const [x, y, r] = LOGO.dots[LOGO.door], k = this.at[2] / 100; from = [this.at[0] + x * k, this.at[1] + y * k, r * k]; }
    this.from = from || [this.to[0], this.to[1], 0]; this.film = 0; this.z = 0; this.logo = this.end = this.hurry = 0; this.lost = null; this.at = [...this.from]; if (!WORLDS[5].way) WORLDS[5].dig(); this.wake(); return new Promise(done => this.landed = done);
  }
  /** Without the film: just the logo. */
  appear() { this.started = true; this.logo = 1; this.at = [...this.to]; if (this.still) return this.draw(); this.at[2] *= .9; this.wake(); }
  static LONG = 6.1; static LAST = 13; static END = 27;
  /** Into the next world, now. */
  dive() { this.hurry = 1; }
  point(x, y) { this.goal = [clamp((x - this.to[0]) / 500, -1, 1), clamp((y - this.to[1]) / 400, -1, 1)]; }
  near(x, y) { return this.film === undefined && hypot(x - this.at[0], y - this.at[1]) < this.at[2]; }
  wake() { if (!this.on && this.started && !this.still && this.seen && !document.hidden) { this.on = true; this.last = 0; requestAnimationFrame(t => this.step(t)); } }
  step(now) {
    if (!this.seen || document.hidden) { this.on = false; return; } requestAnimationFrame(t => this.step(t)); const real = this.last ? now - this.last : 16, dt = min(.05, real / 1000), soft = r => 1 - exp(-dt * r); this.last = now; this.time += dt;
    this.slow = this.slow * .94 + min(200, real) * .06; if (this.slow > 28) { if (this.film === undefined) { if (this.sharp) { this.sharp = false; this.slow = 16; } } else if (this.scale > .6) { this.scale *= .85; this.slow = 18; } }
    this.lean = this.lean.map((v, i) => v + (this.goal[i] - v) * soft(4)); this.level += ((this.voice?.() || 0) - this.level) * soft(8); WORLDS[4].see = this.lean; const was = floor(this.z + .4);
    if (this.film !== undefined) this.fall(dt); else { this.at = this.at.map((v, i) => v + (this.to[i] - v) * soft(7)); if (this.logo < 1) this.stroll(dt); }
    const is = floor(this.z + .4); if (is !== was) this.came[is] = this.time - (this.film === undefined ? .3 : 1.7); this.draw();
  }
  /** The opening, one shot: the dot opens on a question, we fall faster and faster, and slow down over the Earth. */
  fall(dt) {
    this.film += dt; const f = this.film, W = this.canvas.clientWidth, H = this.canvas.clientHeight, [x0, y0, r0] = this.from, whole = hypot(W, H) / 2 * 1.01;
    const open = smooth(f, .15, 1.3) ** 2, wide = hypot(max(x0, W - x0), max(y0, H - y0)) * 1.02, slide = smooth(f, .85, 2.1), x = mix(x0, W / 2, slide), y = mix(y0, H / 2, slide); let r = r0 < 1 ? whole * open : r0 * (wide / r0) ** open;
    // Once it covers everything it can slide to the middle without anybody seeing its edge
    if (f > .85) r = max(r, hypot(max(x, W - x), max(y, H - y)) * 1.01 * smooth(f, .85, 1.3)); if (f > 2.1) r = whole; const home = smooth(smooth(f, 4.4, Worlds.LONG));
    this.at = [mix(x, this.to[0], home), mix(y, this.to[1], home), exp(mix(log(max(1, r)), log(this.to[2]), home))];
    const go = clamp((f - .95) / 4.75), a = .30, b = .70, area = a / 3 + (b - a) + (1 - b) / 3; this.z = Worlds.LAST * (go < a ? go ** 3 / a ** 2 / 3 : go < b ? a / 3 + go - a : a / 3 + b - a + (1 - b) / 3 * (1 - ((1 - go) / (1 - b)) ** 3)) / area;
    if (f >= 5.5) { this.landed?.(); this.landed = null; } if (f >= Worlds.LONG) { this.film = undefined; this.again = false; this.z = Worlds.LAST; this.slow = 16; this.done?.(); this.done = null; }
  }
  /** And once more, slowly: lingering on every world, quick on the way to the next. At the second Earth it ends, as the logo. */
  stroll(dt) {
    if (this.z < Worlds.END) { const u = this.z - floor(this.z), pace = .15 + sin(u * PI) ** 2; this.z = min(Worlds.END, this.z + dt * mix(pace, 2, smooth(this.hurry))); this.hurry = max(0, this.hurry - dt * 1.7); } else { this.end += dt; this.logo = clamp((this.end - .7) / 1.9); }
  }
  /** One world, and through its dot the next. */
  world(k, px, view, depth) {
    const { c, pen } = this, n = WORLDS.length, w = WORLDS[k % n], ink = this.night ? '#fff' : '#000', paper = this.night ? '#000' : '#fff', dark = k % 2 === 0; pen.ink = dark ? paper : ink; pen.paper = dark ? ink : paper; pen.px = px; pen.view = view; const age = (this.time - (this.came[k] ?? -9)) * (this.film === undefined ? 1.5 : 1);
    if (px > 5) { c.save(); w.gone = this.logo; w.draw(pen, this.time, age); c.restore(); }
    const [x, y, r, roll] = w.door(this.time), at = px * r; if (at < .4 || this.logo) return; c.save(); c.translate(x, y); c.rotate(-roll); c.scale(r, r); c.beginPath(); c.arc(0, 0, 1, 0, TAU); c.fillStyle = dark ? paper : ink; c.fill();
    // Over the Earth the picture in the dot fades, because this one is going to be part of the logo
    const seen = k === Worlds.END ? 1 - smooth(this.end, 0, .65) : 1; if (at > 5 && depth < 4 && seen && hypot(view[0] - x, view[1] - y) < view[2] + r) { c.clip(); c.globalAlpha = seen; const q = [(view[0] - x) / r, (view[1] - y) / r]; this.world(k + 1, at, [q[0] * cos(roll) - q[1] * sin(roll), q[0] * sin(roll) + q[1] * cos(roll), view[2] / r], depth + 1); } c.restore();
  }
  /** The logo, in a circle of radius 100. Light moves over its dots, slowly. */
  mark(alive = 1) {
    const { c } = this; c.lineJoin = 'round'; c.lineWidth = 7; c.fill(LOGO.moon); c.stroke(LOGO.moon); c.beginPath(); for (const [x, y, r] of LOGO.dots) { const s = r * (1 + alive * .055 * sin((x - y) * .03 - this.time * 1.1)); c.moveTo(x + s, y); c.arc(x, y, s, 0, TAU); } c.fill();
  }
  /** The Earth's land, on its way to the logo. */
  become(m) {
    const { c } = this, earth = WORLDS[Worlds.LAST], ease = t => t < .5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2; this.lost ??= LOGO.plan(earth.all, this.time);
    c.beginPath(); for (const q of this.lost) {
      const [x, y, z] = earth.at(q.lat, q.lon, this.time), k = ease(clamp((m - q.wait * .30) / .62)), turn = .55 * sin(k * PI), [a, b] = [mix(x * 100, q.to[0], k), mix(y * 100, q.to[1], k)], out = 1 + .10 * sin(k * PI), r = mix(2.69 * sqrt(max(0, z)), q.to[2], k * k * (3 - 2 * k));
      const px = (a * cos(turn) - b * sin(turn)) * out, py = (a * sin(turn) + b * cos(turn)) * out; c.moveTo(px + r, py); c.arc(px, py, r, 0, TAU);
    }
    const [dx, dy, dr] = earth.door(this.time), [lx, ly, lr] = LOGO.dots[LOGO.door], k = ease(clamp(m / .8)), r = mix(dr / .8 * 100, lr, k); c.moveTo(mix(dx / .8 * 100, lx, k) + r, 0); c.arc(mix(dx / .8 * 100, lx, k), mix(dy / .8 * 100, ly, k), r, 0, TAU); c.fill();
    // The crescent grows solid from the inside, and smooths the edge the dots leave
    const full = smooth(m, .72, .97); if (full) { c.save(); c.beginPath(); c.arc(-100, 100, 283 * full + 1, 0, TAU); c.clip(); c.lineJoin = 'round'; c.fill(LOGO.moon); const edge = smooth(m, .8, 1); if (edge) { c.lineWidth = 7 * edge; c.stroke(LOGO.moon); } c.restore(); }
  }
  draw() {
    const { canvas, c } = this, W = canvas.clientWidth, H = canvas.clientHeight, dots = devicePixelRatio || 1, d = this.film !== undefined ? min(dots, 2) * this.scale : this.sharp ? clamp(dots, 2, 3) : dots, w = Math.round(W * d), h = Math.round(H * d); if (!w) return; if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    let [x, y, r] = this.at; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, w, h); c.setTransform(d, 0, 0, d, 0, 0); if (r < .3) return; const ink = this.night ? '#fff' : '#000', paper = this.night ? '#000' : '#fff'; c.fillStyle = c.strokeStyle = ink;
    this.pen.hair = d * .75; if (this.film === undefined) { r *= 1 + .03 * this.level; x += this.lean[0] * 6; y += this.lean[1] * 6; }
    if (this.logo === 1) { r /= 100; c.translate(x, y); c.scale(r, r); this.mark(this.still ? 0 : 1); return; }
    // Falling in again, through one of the logo's own dots
    if (this.again && this.film < 1.4) { const [a, b, s] = LOGO.dots[LOGO.door], q = r / s; c.save(); c.translate(x - a * q, y - b * q); c.scale(q, q); this.mark(0); c.restore(); }
    const k = floor(this.z), u = this.z - k, [dx, dy, dr, roll] = WORLDS[k % WORLDS.length].door(this.time), g = u * u * (3 - 2 * u), go = (1 - dr ** g) / (1 - dr), big = dr ** -u;
    c.save(); c.beginPath(); c.arc(x, y, r, 0, TAU); if (!this.logo) { c.fillStyle = k % 2 ? paper : ink; c.fill(); } c.clip(); c.translate(x, y); c.scale(r * big, r * big); c.rotate(roll * g); c.translate(-dx * go, -dy * go); this.world(k, r * big * d, [dx * go, dy * go, min(1, hypot(max(x, W - x), max(y, H - y)) / r) / big], 0); c.restore();
    if (this.logo) { const q = r * mix(.8, 1, smooth(this.logo, .1, 1)) / 100; c.fillStyle = c.strokeStyle = ink; c.save(); c.translate(x, y); c.scale(q, q); this.become(this.logo); c.restore(); }
    const rim = 1 - smooth(this.logo, 0, .35); if (rim) { c.globalAlpha = rim; c.beginPath(); c.arc(x, y, r - .75, 0, TAU); c.lineWidth = 1.5; c.strokeStyle = ink; c.stroke(); c.globalAlpha = 1; }
  }
}
