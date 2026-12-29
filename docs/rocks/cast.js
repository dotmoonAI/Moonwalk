const still = matchMedia('(prefers-reduced-motion:reduce)').matches;
const DYES = { White: '#f4f4f4', Red: '#ff5f57', Orange: '#ff9a3c', Yellow: '#ffd23c', Green: '#5fd068', Teal: '#2fc4b2', Blue: '#3d5bff', Purple: '#7b61ff', Pink: '#ff7eb6', Brown: '#9a6236', Black: '#4b4b57' };
const hex = v => '#' + v.map(x => Math.round(x).toString(16).padStart(2, '0')).join(''), eyeOn = h => light(h) < .42 ? '#f4f4f4' : '#1d1d1d';
const lum = h => { const [r, g, b] = rgbOf(h).map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; }, inkOn = h => 1.05 / (lum(h) + .05) > 4.2 ? '#ffffff' : '#1d1d1d';
const gap = (a, b) => { const [r, g, l] = rgbOf(a), [R, G, B] = rgbOf(b); return Math.hypot((r - R) * .8, g - G, (l - B) * .7); };
const clear = (h, on) => gap(h, on) > 75 ? h : light(on) > .62 ? '#262626' : light(on) < .3 ? '#fff0dc' : gap('#fff0dc', on) > gap('#2b3674', on) ? '#fff0dc' : '#2b3674';

// time runs through here, so the pictures can be taken frame by frame
let clock = 0, jobs = [];
const after = (s, f) => { const j = { at: clock + s, f }; jobs.push(j); return j; }, drop = j => { jobs = jobs.filter(q => q !== j); };
const glide = (o, k, to, w, dt) => { const v = 'v' + k, x = o[k] - to, a = (o[v] || 0) + w * x, e = Math.exp(-w * dt); o[k] = to + (x + a * dt) * e; o[v] = ((o[v] || 0) - w * a * dt) * e; };   // critically damped

class Rock {
  constructor(name, colour, extra = {}) { Object.assign(this, { name, colour, since: {}, busy: false, last: '', when: '', gx: 0, gy: 0, gk: 0, look: null, chat: [], actor: new Actor('idle') }, extra); this.actor.t = extra.at ?? Math.random() * 9; this.read(); this.tint = rgbOf(this.body); }
  read() {
    const got = NAMES.read(this.name), g = got.gear, d = g.dye; this.body = this.colour || got.colour || '#f4f4f4'; this.act = got.act; this.scale = lerp(1, got.size, .6);
    for (const [k, q] of [['glasses', 'Frame'], ['hat', 'Hat'], ['laptop', 'Laptop'], ['brush', 'Handle']]) if (d[k]?.[q]) d[k][q] = clear(d[k][q], this.body);
    for (const [k, q] of [['hat', 'Hat'], ['laptop', 'Laptop'], ['brush', 'Handle']]) if (d[k]?.[q] && light(d[k][q]) < .19) d[k][q] = '#4b4b57';                    // black gets lost on the dark page
    if (d.hat && gap(d.hat.Hat, d.hat.Band) < 75) d.hat.Band = light(d.hat.Hat) > .5 ? '#2b3674' : '#fff0dc';
    if (d.brush && gap(d.brush.Paint, d.brush.Handle) < 75) d.brush.Handle = '#f4f4f4';
    if (d.laptop && gap(d.laptop.Laptop, d.laptop.Logo) < 75) d.laptop.Logo = light(d.laptop.Laptop) > .5 ? '#262626' : '#f4f4f4';
    for (const k in GEAR) if (g[k] && !this.gear?.[k]) this.since[k] = this.gear ? 0 : 9;
    this.gear = { shape: 'round', logo: 'wink', shine: true, ...g, pop: {}, time: this.gear?.time || 0 };
  }
  feel(mood) { if (ANIMS[mood]?.once) this.actor.play(mood); }
  get wide() { return this.gear.laptop || this.gear.brush; }
  step(dt) {
    const g = this.gear; g.time += dt; for (const k in GEAR) { this.since[k] = (this.since[k] ?? 9) + dt; g.pop[k] = still ? 1 : 1 - Math.exp(-9 * this.since[k]) * Math.cos(13 * this.since[k]); }
    const to = rgbOf(this.body); this.tint = this.tint.map((v, i) => Math.abs(to[i] - v) < .6 ? to[i] : v + (to[i] - v) * (1 - Math.exp(-dt * 9)));
    const p = this.actor.step(still ? 0 : dt), e = k => 1 - Math.exp(-dt * k), L = this.look;
    this.gk += ((L && this.actor.name === 'idle' && this.actor.cur.split < .02 ? 1 : 0) - this.gk) * e(9); if (L) { this.gx += (L[0] - this.gx) * e(11); this.gy += (L[1] - this.gy) * e(11); }
    p.yaw += wrap(this.gx - p.yaw) * this.gk; p.pitch += (this.gy - p.pitch) * this.gk; p.roll += (this.gx * .2 - p.roll) * this.gk;
    const l = this.loud = (this.loud || 0) + ((this.level || 0) - (this.loud || 0)) * e(this.level > (this.loud || 0) ? 26 : 9); if (l > .01) { p.pitch -= l * .2; p.roll += Math.sin(this.gear.time * 3.1) * l * .13; p.yaw += Math.sin(this.gear.time * 1.7) * l * .16; }   // he nods along to his own voice
    return this.p = p;
  }
  paint(cv, w, h, x, y, R, gear = this.gear, p = this.p) {                                    // w, h, x, y, R in css pixels
    const r = Math.min(devicePixelRatio || 1, 3), W = Math.round(w * r), H = Math.round(h * r), k = this.key(p, gear, R * r) + [W, H, Math.round(x * r * 8), Math.round(y * r * 8)]; if (cv.key === k) return; cv.key = k; const c = cv.getContext('2d'); if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, W, H); this.ink(c, r, { ...p, x: p.x + (x - w / 2) / R }, 0, 0, W, H, (y - h / 2) * r, R, gear);
  }
  /** How he looks, to about a quarter of a pixel. When that is the same as last time, nobody has to draw him again: that is most of the time, and it keeps a long list fast. */
  key(p, gear, k) {
    const q = v => Math.round(v * k * 4), t = gear.time || 0; let s = hex(this.tint) + q(1) + ',' + gear.shape + gear.shine + gear.shades + gear.logo; for (const i in REST) s += ',' + q(i === 'yaw' || i === 'orb' ? wrap(p[i]) : p[i]);
    for (const i in GEAR) if (gear[i]) s += i + q(gear.pop[i] ?? 1); if (gear.brush) s += '|' + q(.07 * Math.sin(t * 1.9) + .03 * Math.sin(t * 3.7)) + q(.05 * Math.cos(t * 1.4)); if (gear.laptop) s += '|' + q(.008 * Math.sin(t * 2.1)); return p.glass ? s + '|' + Math.floor(t * 8) % 4 : s;
  }
  /** Straight onto a bigger canvas, with his middle at x, y. */
  put(c, r, x, y, R, gear = this.gear, p = this.p) { const S = Math.ceil(R * (gear.hat || gear.laptop || gear.brush ? 3.9 : 2.7) * r / 2) * 2, X = Math.round(x * r - S / 2), Y = Math.round(y * r - S / 2); this.ink(c, r, p, X, Y, S, S, 0, R, gear); }
  ink(c, r, p, x, y, w, h, drop, R, gear) { if (R <= .5) return; const b = hex(this.tint), job = [c, p, { body: b, eye: eyeOn(b) }, { ...gear }, { x, y, w, h, k: R * r, drop }]; Rock.jobs ? Rock.jobs.push(job) : draw(...job); }
  /** Whatever is painted in here waits, and is drawn together. */
  static together(f) { if (Rock.jobs) return f(); Rock.jobs = []; try { f(); } finally { const j = Rock.jobs; Rock.jobs = null; drawMany(j); } }
}

