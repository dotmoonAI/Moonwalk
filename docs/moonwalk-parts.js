/* Moonwalk's own parts, taken from the app: its bar, its voice waves, the moon that wakes up when it listens (app/ui) and its cursor (app/src/cursor.rs). */
const Moonwalk = (() => {
const still = matchMedia('(prefers-reduced-motion: reduce)').matches, dpr = () => Math.min(devicePixelRatio || 1, 2), nap = ms => new Promise(r => setTimeout(r, still ? 0 : ms));

const FRAGMENT = `#version 300 es
precision highp float; precision highp sampler2D;
out vec4 result; uniform vec2 at; uniform float dpr, high, R, awake, turn, dark;
uniform sampler2D surface;
// The moon from the website: the logo's bite is a shadow that slides away as it wakes, leaving lit rock.
const vec2 BITE = vec2(.3693441604, -.3875789224); const float BITE_R = .8278899767, HORN = .1023407383;
float sat(float x) { return clamp(x, 0., 1.); }
float sm(float a, float b, float x) { x = sat((x - a) / (b - a)); return x * x * x * (x * (x * 6. - 15.) + 10.); }
float crescent(vec2 q, vec2 b, float rb, float h) {
  float Rk = 1. - h, rk = rb + h, L = length(b); vec2 d = b / L;
  float x = dot(q, d), y = abs(q.x * d.y - q.y * d.x), l = length(q), e = length(vec2(x - L, y));
  float A = l - Rk, B = rk - e, a = (Rk * Rk - rk * rk + L * L) / (2. * L);
  if (a >= Rk) return A - h;
  if (max(A, B) <= 0.) return max(A, B) - h;
  float D = length(vec2(x - a, y - sqrt(Rk * Rk - a * a)));
  if (A > 0. && x / l * Rk <= a) D = min(D, A);
  if (B > 0. && L + (x - L) / e * rk <= a) D = min(D, B);
  return D - h;
}
vec3 rock(vec2 uv, float lod) {
  vec3 t = textureLod(surface, uv, max(lod, 0.)).rgb;
  vec2 s = clamp((t.rg - .50196) * 2., -.985, .985);
  return vec3(.55 * log((1. + s) / (1. - s)), .35 + 1.05 * t.b);
}
// v: from the moon's centre. R: its radius. k: 0 is the logo's crescent, 1 a full moon. turn: how far it has spun.
vec4 moon(vec2 v, float R, float k, float turn, float dpr) {
  float px = 1. / (R * dpr); vec2 q = v / R + vec2(-.0599558694, .0711883981) * (1. - k); float r = length(q);
  if (r > 1. + 2. * px) return vec4(0.);
  vec2 dir = normalize(BITE);
  float rb = mix(BITE_R, 1.75, k); vec2 cb = dir * (mix(length(BITE) - BITE_R, 1.95, k) + rb);
  float crisp = sat(.5 - crescent(q, cb, rb, HORN * (1. - sm(0., .17, k))) / px), limb = sat(.5 - (r - 1.) / px);
  float z = sqrt(max(1. - r * r, 0.)), cr = cos(-.32), sr = sin(-.32); mat2 roll = mat2(cr, sr, -sr, cr);
  vec3 S = vec3(roll * vec2(q.x, -q.y), z), sun = normalize(vec3(-.69, -.724, 1.72 * mix(.55, 1., sm(.1, 1., k)) * .55)), Ls = vec3(roll * sun.xy, sun.z);
  vec2 uv = vec2((atan(S.x, S.z) + turn) / 6.2831853, .5 - asin(clamp(S.y, -1., 1.)) / 3.14159265);
  float lod = log2(float(textureSize(surface, 0).x) * px / 6.2831853) - .55 * log2(max(z, .06));
  vec3 m = rock(uv, lod); m.x *= smoothstep(.01, .16, length(S.xz));
  vec3 E = normalize(vec3(S.z, 0., -S.x) + 1e-5), N = cross(S, E), n = normalize(S - mix(.75, 1.45, sm(0., .7, k)) * (m.x * E + m.y * N) * smoothstep(0., .18, z));
  float lam = max(dot(n, Ls), 0.) * sm(-.12, .22, dot(S, Ls)), c = 1. - exp(-m.z * (pow(lam, .8) * 1.12 + .01) * 1.6);
  float w = .5 * sm(0., .65, k) + px, shade = rb - length(q - cb);
  float lit = mix(crisp, limb * (1. - smoothstep(-w, w * .55, shade)), sm(.13, .36, k)), rest = max(limb - lit, 0.) * sm(.02, .42, k);
  return vec4(vec3(lit * mix(1., c, sm(-.05, .48, k)) + rest * .035 * m.z), lit + rest);
}
void main() {
  vec2 v = vec2(gl_FragCoord.x, high - gl_FragCoord.y) / dpr - at; if (R < 1.) { result = vec4(0.); return; }
  float shade = dark * smoothstep(R * 1.5, R * .7, length(v - vec2(0., R * .16))); vec4 m = moon(v, R, awake, turn, dpr);
  result = vec4(m.rgb, shade * (1. - m.a) + m.a);
}`;
class Orb {
  constructor(canvas) {
    this.canvas = canvas; const gl = this.gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false }); if (!gl) return;
    const p = gl.createProgram(); for (const [kind, code] of [[gl.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 p=vec2(gl_VertexID%2,gl_VertexID/2)*4.-1.;gl_Position=vec4(p,0.,1.);}'], [gl.FRAGMENT_SHADER, FRAGMENT]]) { const s = gl.createShader(kind); gl.shaderSource(s, code); gl.compileShader(s); gl.attachShader(p, s); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return; gl.useProgram(p); this.u = Object.fromEntries(['at', 'dpr', 'high', 'R', 'awake', 'turn', 'dark'].map(n => [n, gl.getUniformLocation(p, n)]));
    fetch('/moon.webp').then(r => r.blob()).then(b => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })).then(image => {
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image); gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); this.ready = true;
    }).catch(() => {});
  }
  draw(lift, R, awake, turn, dark = .42) {
    if (!this.ready) return; const { gl, u, canvas } = this, d = dpr(), n = Math.round(canvas.clientWidth * d); if (canvas.width !== n) canvas.width = canvas.height = n;
    gl.viewport(0, 0, n, n); gl.uniform2f(u.at, n / d / 2, n / d / 2 - lift); gl.uniform1f(u.dpr, d); gl.uniform1f(u.high, n); gl.uniform1f(u.R, R); gl.uniform1f(u.awake, Math.min(1, Math.max(0, awake))); gl.uniform1f(u.turn, turn); gl.uniform1f(u.dark, dark); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

const spring = (v = 0) => ({ v, to: v, speed: 0, k: 200, c: 20 }), aim = (s, to, k, c) => Object.assign(s, { to, k, c }), snap = (s, v) => Object.assign(s, { v, to: v, speed: 0 });
class Bar {
  constructor(el) {
    this.el = el; this.words = el.querySelector('b span'); this.wave = el.querySelector('.wave'); this.past = { moon: Array(40).fill(0), you: Array(40).fill(0) }; this.level = { moon: 0, you: 0 }; this.voice = ''; this.lift = spring(-20); this.R = spring(); this.awake = spring(); this.turn = 0; this.beat = 0;
    if (!still) setTimeout(() => { this.orb = new Orb(el.querySelector('.orb')); }, 60); document.fonts.ready.then(() => this.draw());
  }
  wake() { if (!this.on && !still) { this.on = true; this.last = performance.now(); requestAnimationFrame(t => this.step(t)); } }
  step(t) {
    const dt = Math.min(.04, (t - this.last) / 1000); this.last = t;
    for (const who of ['moon', 'you']) { const loud = this.voice === who ? .18 + .82 * Math.abs(Math.sin(t * .0105) * Math.sin(t * .0037 + 1)) * (.65 + .35 * Math.random()) : 0; this.level[who] += (loud - this.level[who]) * (1 - Math.exp(-dt * 24)); }
    this.beat += dt; if (this.beat > .033) { this.beat = 0; for (const who of ['moon', 'you']) { this.past[who].unshift(this.level[who]); this.past[who].pop(); } }
    for (const s of [this.lift, this.R, this.awake]) for (let i = 0; i < 4; i++) { s.speed += ((s.to - s.v) * s.k - s.speed * s.c) * dt / 4; s.v += s.speed * dt / 4; }
    this.turn += (.003 + this.level.you * .012) * dt * 60; this.orb?.draw(this.lift.v, Math.max(0, this.R.v) * (1 + this.level.you * .16), this.awake.v, this.turn);
    this.draw(); const calm = !this.voice && this.R.to === 0 && this.R.v < .5 && [...this.past.moon, ...this.past.you].every(v => v < .02);
    if (calm) { this.on = false; snap(this.R, 0); this.orb?.draw(0, 0, 0, 0); for (const who in this.past) this.past[who].fill(0); this.draw(); } else requestAnimationFrame(t => this.step(t));
  }
  draw() {
    const c = this.wave, d = dpr(), w = c.clientWidth, h = c.clientHeight; if (!w) return; if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); }
    const g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
    const both = this.el.classList.contains('listening'), hole = both ? Math.max(20, this.words.getBoundingClientRect().width / 2 + 14) : 0, gap = 6, n = Math.min(40, Math.floor((w / 2 - hole) / gap));
    for (let i = 0; i < n; i++) for (const [who, side] of [[both ? 'you' : 'moon', -1], ['you', 1]]) { const v = this.past[who][i], high = 3 + v * (h - 3) * (1 - i / n * .45); g.fillStyle = v > .02 ? '#fff' : '#ffffff80'; g.beginPath(); g.roundRect(w / 2 + side * (hole + (i + .5) * gap) - 1.5, (h - high) / 2, 3, high, 1.5); g.fill(); }
  }
  /** You talk to it: the moon comes up over the bar and wakes, and your voice runs out from your words. */
  async hear(words, letters, gap = 34) {
    if (still) { this.words.textContent = words; return; } const big = this.el.clientHeight > 56 ? 33 : 27;
    this.words.textContent = ''; this.el.classList.add('listening'); if (this.R.to < 1) { snap(this.lift, -20); snap(this.awake, 0); } aim(this.lift, big / 2, 190, 17); aim(this.R, big, 190, 17); aim(this.awake, 1, 26, 10); this.wake();
    await nap(620); this.voice = 'you'; for (const c of letters(words)) { this.words.textContent += c; await nap(gap); } this.voice = ''; await nap(420);
    const was = this.words.getBoundingClientRect().left; this.el.classList.remove('listening'); this.words.animate({ transform: [`translateX(${was - this.words.getBoundingClientRect().left}px)`, 'none'] }, { duration: 420, easing: 'cubic-bezier(.2,.8,.2,1)' });
    aim(this.lift, -24, 260, 30); aim(this.R, 0, 320, 34); aim(this.awake, 0, 120, 22); this.wake();
  }
  /** And it answers. */
  async say(words) { this.words.textContent = words; this.voice = 'moon'; this.wake(); await nap(900); this.voice = ''; }
}

/* The cursor: the logo while it thinks, and to work it turns and grows a point. Its picture is made here dot by dot, the way the app does it. */
const BITE = [.36934416, -.38757892], BITE_R = .82789, HORN = .10234074;
function edge(x, y, stretch) {
  y = Math.abs(y); const tip = stretch * (1 - HORN), b = (1 - HORN) / tip, a = Math.sqrt(1 - b * b), along = -x, k = -b * y + a * along, body = k < 0 ? Math.hypot(y, along) - 1 : k > a * tip ? Math.hypot(y, along - tip) - HORN : a * y + b * along - 1;
  const bite = Math.hypot(...BITE), inner = 1 - HORN, outer = BITE_R + HORN, hx = (inner * inner - outer * outer + bite * bite) / (2 * bite), hy = Math.sqrt(inner * inner - hx * hx), qx = x - hx, qy = y - hy;
  if (hx * qy - hy * qx <= 0 && (bite - hx) * qy + hy * qx >= 0 && (qx > 0 || qy > 0)) return Math.hypot(qx, qy) - HORN; return Math.max(body, BITE_R - Math.hypot(x - bite, y));
}
function paint(g, size, dpi, point, spread) {
  const stretch = 1.0001 + 1.02 * point, rest = Math.atan2(BITE[1], BITE[0]), turn = rest + (1.02 - rest) * point, sin = Math.sin(turn), cos = Math.cos(turn), r = dpi * 11 * (1.15 - .15 * point) * (spread > 0 && spread < .35 ? .9 : 1), middle = stretch * (1 - HORN) + HORN - (1 - point), ring = (5 + 28 * (1 - (1 - spread) ** 3)) * dpi;
  const far = (x, y) => edge((x * cos + y * sin) / r - middle, (y * cos - x * sin) / r, stretch) * r, clamp = v => Math.min(1, Math.max(0, v)), picture = g.createImageData(size, size), out = picture.data;
  for (let row = 0, i = 0; row < size; row++) for (let col = 0; col < size; col++, i += 4) {
    const x = col - size / 2 + .5, y = row - size / 2 + .5, d = far(x, y), tap = spread > 0 ? clamp(.5 + dpi - Math.abs(Math.hypot(x, y) - ring)) * (1 - spread) * .8 : 0; if (d > 14 * dpi && !tap) continue;
    const white = Math.max(clamp(.5 - d), tap), alpha = white + (1 - white) * Math.max(clamp(.5 - d + .8 * dpi), .42 * clamp(1 - far(x, y - 3 * dpi) / (8 * dpi)) ** 2); out[i] = out[i + 1] = out[i + 2] = alpha ? 255 * white / alpha : 0; out[i + 3] = 255 * alpha;
  }
  g.putImageData(picture, 0, 0);
}
class Cursor {
  constructor(canvas) { this.canvas = canvas; this.pen = canvas.getContext('2d'); this.point = 0; this.worked = this.tapped = -9999; this.shown = false; this.was = ''; }
  work() { this.worked = performance.now(); } tap() { this.worked = this.tapped = performance.now(); }
  show(on) { this.shown = on; if (on && !this.on) { this.on = true; this.point = 0; this.last = performance.now(); requestAnimationFrame(t => this.step(t)); } }
  step(t) {
    const dt = Math.min(.05, Math.max(0, t - this.last) / 1000), busy = t - this.worked < 900, spread = Math.min(1, Math.max(0, (t - this.tapped) / 450)) % 1; this.last = t; this.point += (busy - this.point) * (1 - Math.exp(-(busy ? 22 : 9) * dt));
    const d = dpr(), size = Math.round(this.canvas.clientWidth * d / 2) * 2, look = [size, this.point.toFixed(3), spread.toFixed(3)].join(); if (size && look !== this.was) { this.was = look; if (this.canvas.width !== size) this.canvas.width = this.canvas.height = size; paint(this.pen, size, size / 84, this.point, spread); }
    if (this.shown) { this.gone = t; } if (t - this.gone < 400) requestAnimationFrame(t => this.step(t)); else this.on = false;
  }
}
return { Bar, Cursor, Orb };
})();
