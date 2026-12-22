/* The opening of DotMoon's page: drops of liquid black race in from everywhere, run together, and turn into the things we make.
   It's drawn by the graphics card, one ray per dot. Every shape starts as a flat drawing below. */
class Liquid {
  static SHAPES = [      // drawn around 0,0, about 90 across
    'M-37 -36Q-41 -46 -31 -43L38 -17Q48 -12 38 -7L12 3Q6 5 4 11L-6 38Q-11 48 -16 38Z',                                                                                    // a cursor
    'M-26 -38H26Q46 -38 46 -18V8Q46 28 26 28H-2L-22 44Q-28 48 -28 40V28Q-46 27 -46 8V-18Q-46 -38 -26 -38ZM-25 -13V-1H25V-13Z',                                             // a message
    'M-27 -28H27C45 -28 49 18 47 28C44 41 30 41 24 30L16 17H-16L-24 30C-30 41 -44 41 -47 28C-49 18 -45 -28 -27 -28ZM-29 -16V-9H-36V0H-29V7H-20V0H-13V-9H-20V-16ZM19 -5A8 8 0 1 0 35 -5A8 8 0 1 0 19 -5Z', // a game
    'M-27 -38Q-27 -48 -18 -43L39 -8Q48 -2 39 4L-18 41Q-27 46 -27 36Z',                                                                                                   // play
    'M0 42C-60 2 -48 -40 -22 -40C-10 -40 -3 -33 0 -25C3 -33 10 -40 22 -40C48 -40 60 2 0 42Z',                                                                              // free, with love
    'M-34 -38H34Q47 -38 47 -25V25Q47 38 34 38H-34Q-47 38 -47 25V-25Q-47 -38 -34 -38ZM-32 -9V23H32V-9Z',                                                                    // a window
    'M-18 -30Q-18 -36 -12 -38L32 -46Q41 -48 41 -39V20A16 15 0 1 1 27 6V-22L-4 -16V30A16 15 0 1 1 -18 16Z',                                                                  // music
    'M-44 -32L-32 -43L-1 -13Q5 -6 -1 1L-32 31L-44 20L-19 -6ZM4 22H44V38H4Z',                                                                                              // code
  ];
  static CODE = `#version 300 es
precision highp float; precision highp sampler2D; out vec4 result;
uniform vec2 at; uniform float high, px, melt, mixing, time, rough, night, grow, fade; uniform mat3 turn; uniform vec4 a1, a2, b1, b2, drops[11]; uniform sampler2D one, two;
float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
float body(vec3 p) {
  float r = length(p); if (melt < .995 && r > 2.2) return r - 1.3;
  vec3 q = turn * p; float ball = r - .74;
  float d = ball;
  if (melt < .995) {
    vec2 uv = q.xy / 2.8 + .5, c = clamp(uv, .01, .99); float out2 = length(uv - c) * 2.8; vec4 t1 = texture(one, c), t2 = texture(two, c);
    float flat2 = mix(dot(t1, a1) + dot(t2, a2), dot(t1, b1) + dot(t2, b2), mixing) + out2, puff = .17 + .13 * smoothstep(0., .34, -flat2);
    vec2 w = vec2(flat2 + .15, abs(q.z) - puff + .15); d = mix(min(max(w.x, w.y), 0.) + length(max(w, 0.)) - .15, ball, melt);
  }
  return d + rough * (sin(p.x * 3.7 + time * 2.6) * sin(p.y * 3.1 - time * 2.1) * sin(p.z * 3.3 + time * 1.7) + .4 * sin(p.x * 6.1 - time * 3.1 + p.y * 4.));
}
float scene(vec3 p) {
  float d = grow > .01 ? body(p / grow) * grow : 9.;
  for (int i = 0; i < 11; i++) if (drops[i].w > .002) d = smin(d, length(p - drops[i].xyz) - drops[i].w, .06 + drops[i].w * 1.3);
  return d;
}
float soft(float a, float b, float x) { return smoothstep(a, b, x); }
// A dark studio with a few big lamps. That's what shines on it.
vec3 studio(vec3 r) {
  float lamp = soft(.40, .52, r.y) * soft(-.92, -.6, r.x) * soft(.9, .3, r.x) * mix(4.4, 1.0, soft(.42, .98, r.y));
  float left = soft(-.74, -.82, r.x) * soft(-.7, -.3, r.y) * soft(.62, .4, r.y) * mix(3.8, 1.5, soft(-.76, -1., r.x));
  float right = soft(.80, .88, r.x) * soft(-.5, -.1, r.y) * soft(.6, .3, r.y) * 2.6;
  float low = soft(-.5, -.95, r.y) * .8;
  return vec3(lamp + left + right + low + .035 + .05 * soft(-.3, .4, r.y));
}
void main() {
  vec2 v = vec2(gl_FragCoord.x, high - gl_FragCoord.y) * px - at; v.y = -v.y;
  float gap = length(v) - 1.4 * grow; for (int i = 0; i < 11; i++) if (drops[i].w > .002) gap = min(gap, length(v - drops[i].xy) - drops[i].w * 1.6);
  if (gap > .1) { result = vec4(0.); return; }
  vec3 p = vec3(v, 1.7), n; float near = 9., z = 1.7, d = 0.; bool hit = false;
  for (int i = 0; i < 64; i++) { d = scene(vec3(v, z)); if (d < near) { near = d; p.z = z; } if (d < px * .4) { hit = true; break; } z -= max(d * .82, px * .5); if (z < -1.7) break; }
  float cover = hit ? 1. : clamp(1. - near / (px * 1.25), 0., 1.); if (cover <= 0.) { result = vec4(0.); return; }
  if (hit) p.z = z;
  vec2 e = vec2(.012, -.012); n = normalize(e.xyy * scene(p + e.xyy) + e.yyx * scene(p + e.yyx) + e.yxy * scene(p + e.yxy) + e.xxx * scene(p + e.xxx));
  vec3 eye = normalize(vec3(-v * .16, 1.)), r = reflect(-eye, n); float facing = max(dot(n, eye), 0.), edge = pow(1. - facing, 4.);
  vec3 light = studio(r) * mix(.5, 1.2, edge) + edge * mix(.10, .55, night);
  light += .025 * max(dot(n, normalize(vec3(-.4, .7, .6))), 0.);
  light = 1. - exp(-light * 1.5); light = pow(light, vec3(.92)); light += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 200.;
  result = vec4(clamp(light, 0., 1.), 1.) * cover * fade;
}`;
  /** How far every spot is from the edge of a drawing. Smoothed, so nothing creases in the reflections. */
  static far(path, n = 176) {
    const c = Object.assign(document.createElement('canvas'), { width: n, height: n }), g = c.getContext('2d', { willReadFrequently: true }), s = n / 140; g.setTransform(s, 0, 0, s, n / 2, n / 2); g.fill(new Path2D(path), 'evenodd'); const a = g.getImageData(0, 0, n, n).data;
    const line = (f, at, step, m) => { const v = new Int32Array(m), z = new Float32Array(m + 1), h = new Float32Array(m); for (let i = 0; i < m; i++) h[i] = f[at + i * step]; let k = 0; z[0] = -1e9; z[1] = 1e9; for (let q = 1; q < m; q++) { let x; do { const r = v[k]; x = (h[q] + q * q - h[r] - r * r) / (2 * (q - r)); } while (x <= z[k] && --k > -1); k++; v[k] = q; z[k] = x; z[k + 1] = 1e9; } k = 0; for (let q = 0; q < m; q++) { while (z[k + 1] < q) k++; f[at + q * step] = (q - v[k]) ** 2 + h[v[k]]; } };
    const [out, inn] = [0, 1].map(side => { const f = new Float32Array(n * n); for (let i = 0; i < n * n; i++) { const w = a[i * 4 + 3] / 255, e = side ? w - .5 : .5 - w; f[i] = w === (side ? 0 : 1) ? 0 : w === (side ? 1 : 0) ? 1e6 : Math.max(0, .5 + (side ? w - .5 : .5 - w) - .5) ** 2; } for (let i = 0; i < n; i++) line(f, i, n, n); for (let i = 0; i < n; i++) line(f, i * n, 1, n); return f; });
    let d = new Float32Array(n * n); for (let i = 0; i < n * n; i++) d[i] = (Math.sqrt(out[i]) - Math.sqrt(inn[i])) / n * 2.8;
    for (let pass = 0; pass < 5; pass++) for (const step of [1, n]) { const o = new Float32Array(n * n); for (let i = 0; i < n * n; i++) { let t = 0; for (let k = -2; k <= 2; k++) t += d[Math.min(n * n - 1, Math.max(0, i + k * step))]; o[i] = t / 5; } d = o; }
    return d;
  }

  constructor(canvas) {
    this.canvas = canvas; this.still = matchMedia('(prefers-reduced-motion: reduce)').matches; const gl = this.gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'high-performance' }); if (!gl) return;
    const p = gl.createProgram(); for (const [kind, code] of [[gl.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 p=vec2(gl_VertexID%2,gl_VertexID/2)*4.-1.;gl_Position=vec4(p,0.,1.);}'], [gl.FRAGMENT_SHADER, Liquid.CODE]]) { const s = gl.createShader(kind); gl.shaderSource(s, code); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.warn(gl.getShaderInfoLog(s)); gl.attachShader(p, s); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { this.gl = null; return; } gl.useProgram(p); this.u = new Proxy({}, { get: (o, k) => o[k] ??= gl.getUniformLocation(p, k) }); gl.uniform1i(this.u.two, 1);
    this.n = 176; this.pixels = [0, 1].map(() => new Float32Array(this.n ** 2 * 4)); this.maps = [0, 1].map(i => { gl.activeTexture(gl.TEXTURE0 + i); const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); for (const f of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, f, gl.LINEAR); for (const f of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, f, gl.CLAMP_TO_EDGE); return t; });
    this.known = 0; this.x = this.y = 0; this.size = 200; this.scale = 1; this.slow = 0; this.time = 0; this.grow = 0; this.wob = 0; this.wobv = 0; this.melt = 1; this.a = this.b = 0; this.mixing = 0; this.spin = 0; this.lean = [0, 0]; this.goal = [0, 0]; this.night = 0; this.nightTo = 0; this.jobs = []; this.friend = [0, 0, 0]; this.next = Infinity; this.seen = true;
    this.drops = Array.from({ length: 11 }, () => [0, 0, 0, 0]); new IntersectionObserver(e => { this.seen = e[0].isIntersecting; this.wake(); }).observe(canvas); addEventListener('visibilitychange', () => this.wake());
  }
  /** Learns one more shape. A bit at a time, so nothing stutters. */
  learn() {
    if (!this.gl || this.known >= Liquid.SHAPES.length) return false; const i = this.known, d = Liquid.far(Liquid.SHAPES[i]), n = this.n, to = this.pixels[i >> 2], gl = this.gl;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) to[((n - 1 - y) * n + x) * 4 + i % 4] = d[y * n + x]; gl.activeTexture(gl.TEXTURE0 + (i >> 2)); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, n, n, 0, gl.RGBA, gl.FLOAT, to); this.known++; return true;
  }
  place(x, y, size) { this.x = x; this.y = y; this.size = size; if ((this.still || this.tired) && this.gl) this.draw(); }
  over(ms, f, how = t => t < .5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2, late = 0) { return new Promise(done => this.jobs.push({ t: -late, ms, f, how, done })); }
  kick(v) { this.wobv += v; }
  /** Drops from everywhere. */
  enter() {
    if (!this.gl) return; if (this.still) { while (this.learn()); this.grow = 1; this.melt = 0; this.spin = -.42; this.lean = [.12, .1]; return this.draw(); }
    const w = this.canvas.clientWidth / this.size, h = this.canvas.clientHeight / this.size, cx = this.x / this.size, cy = this.y / this.size, from = [[.62, -.12], [.45, 1.12], [-.04, .3], [1.06, .85], [.25, -.1], [.8, 1.14], [-.05, .8], [1.06, .1], [.1, 1.1]], sizes = [.42, .26, .34, .46, .22, .38, .27, .4, .2]; let sum = 0;
    from.forEach(([u, v], i) => { const s = [(u * w - cx), -(v * h - cy), .25 * Math.sin(i * 7)], side = i % 2 ? 1 : -1, bend = [s[0] * .45 - s[1] * .5 * side, s[1] * .45 + s[0] * .5 * side], r = sizes[i];
      this.over(1080 + i * 30, k => { const q = 1 - k; this.drops[i] = [s[0] * q * q + 2 * bend[0] * q * k, s[1] * q * q + 2 * bend[1] * q * k, s[2] * q, r * Math.min(1, q * 9) * (1 + .12 * Math.sin(this.time * 9 + i))]; }, t => .85 * t + .15 * t * t * t, i * 55).then(() => { this.drops[i][3] = 0; sum += r ** 3; const from = this.grow, to = i === 8 ? 1 : Math.min(1, .35 + .72 * Math.cbrt(sum / .29)); this.kick(3.2); this.over(420, k => { this.grow = Math.max(this.grow, from + (to - from) * k); }, t => 1 - (1 - t) ** 3); });
    }); this.wake();
  }
  /** Melts, spins around, and is something else. */
  form(which = this.b + (this.formed ? 1 : 0)) {
    if (!this.gl || this.still || this.forming || !this.known) return; if (this.tired) { this.formed = true; this.b = which % this.known; this.mixing = 1; this.melt = 0; return this.draw(); } this.forming = true; const first = !this.formed; this.formed = true; which %= this.known; this.a = this.b; this.b = which; this.mixing = first ? 1 : 0; const spin = this.spin, melt = this.melt;
    this.over(first ? 1150 : 1500, k => { this.spin = spin + k * Math.PI * 2; this.mixing = first ? 1 : Math.min(1, Math.max(0, (k - .35) / .3)); this.melt = first ? 1 - Math.min(1, k * 1.15) : .82 * Math.sin(k * Math.PI) ** 1.5; }).then(() => { this.spin = spin; this.melt = 0; this.forming = false; this.kick(.9); this.next = this.time + 2.3; });
  }
  /** Pressed: it bursts, and comes back together. */
  splash() {
    if (this.tired) return this.form(); if (!this.gl || this.still || this.bursting || this.grow < .99) return; this.bursting = true; this.kick(5); const turn = Math.random() * 6;
    this.over(1150, k => { const out = Math.sin(k * Math.PI) ** .8; for (let i = 0; i < 9; i++) { const a = turn + i * .698, far = (1.25 + .45 * Math.sin(i * 5)) * out; this.drops[i] = [Math.cos(a + k * 1.4) * far, Math.sin(a + k * 1.4) * far, .3 * Math.sin(i * 3) * out, (.13 + .06 * Math.sin(i * 4)) * Math.min(1, out * 3)]; } this.grow = 1 - .22 * out; }, t => t).then(() => { this.bursting = false; this.grow = 1; this.drops.forEach((d, i) => { if (i < 9) d[3] = 0; }); this.kick(3); });
    if (this.formed) this.form();
  }
  point(x, y) { if (!this.gl) return; this.mouse = [(x - this.x) / this.size, -(y - this.y) / this.size]; this.goal = [Math.max(-1, Math.min(1, this.mouse[0] * .4)), Math.max(-1, Math.min(1, this.mouse[1] * .4))]; }
  near(x, y) { return this.gl && Math.hypot(x - this.x, y - this.y) < this.size * 1.05; }
  wake() { if (!this.on && !this.tired && this.gl && !this.still && this.seen && !document.hidden && (this.jobs.length || this.grow)) { this.on = true; this.last = 0; requestAnimationFrame(t => this.step(t)); } }
  /** For a computer that can't keep up at all: a still picture, sharp, that changes when there's a reason to. */
  rest() { this.tired = true; this.on = false; for (const j of this.jobs) j.done(); this.jobs = []; this.scale = 1; this.grow = 1; this.wob = 0; this.drops.forEach(d => { d[3] = 0; }); if (this.formed) { this.melt = 0; this.mixing = 1; this.spin = 0; } this.draw(); }
  step(t) {
    if (this.tired) { this.on = false; return; }
    if (!this.seen || document.hidden) { this.on = false; return; } requestAnimationFrame(t => this.step(t)); const real = this.last ? t - this.last : 16, dt = Math.min(.05, real / 1000); this.last = t; this.time += dt;
    // On a slow computer it's drawn with fewer dots, not fewer times.
    this.slow = this.slow * .94 + real * .06; if (this.time > .5 && this.slow > 23 && this.scale > .6) { this.scale *= .82; this.slow = 17; }
    if (this.time > 2 && this.scale <= .6 && this.slow > 60) return this.rest();
    this.jobs = this.jobs.filter(j => { j.t += dt * 1000; if (j.t < 0) return true; const k = Math.min(1, j.t / j.ms); j.f(j.how(k)); if (k < 1) return true; j.done(); });
    this.wobv += (-this.wob * 90 - this.wobv * 5) * dt; this.wob += this.wobv * dt; const soft = r => 1 - Math.exp(-dt * r); this.lean = this.lean.map((v, i) => v + (this.goal[i] - v) * soft(5)); this.night += (this.nightTo - this.night) * soft(5);
    if (this.time > this.next && !this.bursting) { this.next = Infinity; this.form(); }
    // One drop follows your mouse, one goes round.
    const m = this.mouse, close = m && Math.hypot(...m) < 2 && this.grow > .9, to = close ? [m[0], m[1], .15] : [0, 0, 0]; this.friend = this.friend.map((v, i) => v + (to[i] - v) * soft(i === 2 ? 5 : 8)); this.drops[9] = [this.friend[0], this.friend[1], .2, this.friend[2]]; const a = this.time * .9; this.drops[10] = [Math.cos(a) * 1.22, Math.sin(a * 1.3) * .75, Math.sin(a) * .8, .1 * Math.max(0, this.grow * 4 - 3)];
    this.draw();
  }
  draw() {
    const { gl, u, canvas } = this, d = Math.min(devicePixelRatio || 1, 2) * this.scale, W = Math.round(canvas.clientWidth * d), H = Math.round(canvas.clientHeight * d); if (!W) return; if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    const s = this.size * d, X = this.x * d, Y = this.y * d; let l = X - 1.55 * s * this.grow, r = X + 1.55 * s * this.grow, t = Y - 1.55 * s * this.grow, b = Y + 1.55 * s * this.grow; for (const q of this.drops) if (q[3] > .002) { const e = q[3] * 1.8 + .1; l = Math.min(l, X + (q[0] - e) * s); r = Math.max(r, X + (q[0] + e) * s); t = Math.min(t, Y - (q[1] + e) * s); b = Math.max(b, Y - (q[1] - e) * s); }
    gl.disable(gl.SCISSOR_TEST); gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); l = Math.max(0, Math.floor(l)); t = Math.max(0, Math.floor(t)); r = Math.min(W, Math.ceil(r)); b = Math.min(H, Math.ceil(b)); if (r <= l || b <= t) return; gl.enable(gl.SCISSOR_TEST); gl.scissor(l, H - b, r - l, b - t);
    const idle = this.still ? 0 : 1, yaw = this.spin + this.lean[0] * .75 + idle * (.42 * Math.sin(this.time * .62) - .1), pitch = this.lean[1] * .55 + idle * .16 * Math.sin(this.time * .83 + 1), roll = idle * .06 * Math.sin(this.time * .7), [cy, sy, cp, sp, cr, sr] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch), Math.cos(roll), Math.sin(roll)];
    // the world turned back to how the drawing lies
    const m = [[cy * cr + sy * sp * sr, cp * sr, -sy * cr + cy * sp * sr], [-cy * sr + sy * sp * cr, cp * cr, sy * sr + cy * sp * cr], [sy * cp, -sp, cy * cp]]; gl.uniformMatrix3fv(u.turn, false, [0, 1, 2].flatMap(c => [0, 1, 2].map(q => m[q][c])));
    const pick = (i, g) => [0, 1, 2, 3].map(k => +(i === g * 4 + k)); gl.uniform4fv(u.a1, pick(this.a, 0)); gl.uniform4fv(u.a2, pick(this.a, 1)); gl.uniform4fv(u.b1, pick(this.b, 0)); gl.uniform4fv(u.b2, pick(this.b, 1));
    gl.uniform2f(u.at, this.x / this.size, this.y / this.size); gl.uniform1f(u.high, H); gl.uniform1f(u.px, 1 / s); gl.uniform1f(u.melt, this.still ? 0 : Math.min(1, this.melt)); gl.uniform1f(u.mixing, this.still ? 1 : this.mixing); gl.uniform1f(u.time, this.time); gl.uniform1f(u.rough, .018 + .05 * this.melt + Math.min(.11, Math.abs(this.wob) * .35) + .13 * (this.voice?.() || 0)); gl.uniform1f(u.night, this.night); gl.uniform1f(u.grow, this.grow); gl.uniform1f(u.fade, 1); gl.uniform4fv(u.drops, this.drops.flat());
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
