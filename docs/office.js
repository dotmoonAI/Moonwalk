/* DotMoon's office. It never ends: the floor and the ceiling are worked out for every pixel, the desks go on until the haze
   takes them. DotMoon is flat, the way it is drawn, and there are a lot of it. In the middle they are building something. */
const Office = (() => {
const TAU = Math.PI * 2, mix = (a, b, k) => a + (b - a) * k, clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), soft = k => { k = clamp(k); return k * k * (3 - 2 * k); };
/** A color by lightness, strength and angle, from 0 to 1. */
function color(l, c, h) {
  const a = c * Math.cos(h * Math.PI / 180), b = c * Math.sin(h * Math.PI / 180), L = (l + .3963377774 * a + .2158037573 * b) ** 3, M = (l - .1055613458 * a - .0638541728 * b) ** 3, S = (l - .0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * L - 3.3077115913 * M + .2309699292 * S, -1.2684380046 * L + 2.6097574011 * M - .3413193965 * S, -.0041960863 * L - .7034186147 * M + 1.707614701 * S].map(v => clamp(v <= .0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - .055));
}
const HUES = [28, 350, 300, 262, 225, 172, 135, 84];

const HEAD = `#version 300 es
precision highp float; uniform vec3 eye, right, up, fwd, glow; uniform vec2 lens; uniform float side; uniform vec4 bulbs;
const float TOP = 6.6; const vec3 HAZE = vec3(.30, .315, .35);
vec4 see(vec3 p) { vec3 d = p - eye; float w = dot(d, fwd); return vec4(dot(d, right) * lens.x, dot(d, up) * lens.y, (w * 200.4 - 80.) / 199.6, w); }
float far(float d) { return 1. - exp(-pow(d * .021, 1.5)); }
`;
// Everything that isn't a thing: ceiling, lights, floor, and what the floor gives back.
const ROOM = [`#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID % 2, gl_VertexID / 2) * 4. - 1., 1., 1.); }`, HEAD + `
out vec4 result; uniform vec2 size;
float strips(float x, float every, float wide, float w) { x += wide * .5; float a = x - w * .5, b = x + w * .5; return clamp(((floor(b / every) * wide + min(fract(b / every) * every, wide)) - (floor(a / every) * wide + min(fract(a / every) * every, wide))) / w, 0., 1.); }
float lights(vec2 p, vec2 w) { return strips(p.x, 4.4, 1.15, max(w.x, .02)) * strips(p.y, 5.2, 3.5, max(w.y, .02)); }
float hash(vec2 p) { p = fract(p * vec2(127.1, 311.7)); p += dot(p, p + 34.5); return fract(p.x * p.y); }
void main() {
  vec2 q = (gl_FragCoord.xy / size * 2. - 1.) / lens; vec3 d = normalize(fwd + right * q.x + up * q.y), c;
  float t = (d.y > 0. ? TOP - eye.y : -eye.y) / (abs(d.y) < 1e-4 ? 1e-4 : d.y); vec3 p = eye + d * t; vec2 w = min(fwidth(p.xz), vec2(9.));
  if (d.y > 0.) { float l = lights(p.xz, w * 1.4), seam = strips(p.x + 2.2, 2.2, .035, max(w.x, .035)) + strips(p.z, 2.6, .035, max(w.y, .035)); c = mix(vec3(.115, .12, .135) * (1. - .35 * min(seam, 1.)), vec3(1.), l); }
  else {
    // The floor is polished stone: the lights lie in it, softer the further down they are.
    float b = t + (TOP / max(-d.y, 1e-4)); vec3 r = eye + d * t + vec3(d.x, -d.y, d.z) * (TOP / max(-d.y, 1e-4)); float l = lights(r.xz, max(w * 2.6, vec2(1.1, 1.7))), shine = mix(.16, .75, pow(1. - abs(d.y), 4.));
    float seam = max(strips(p.x, 2.2, .025, max(w.x, .025)), strips(p.z, 2.6, .025, max(w.y, .025))); c = vec3(.07, .074, .084) * (1. - .5 * seam) + vec3(.92, .95, 1.) * l * shine * .62;
    c += glow * (.5 * exp(-dot(p.xz - vec2(0., 1.), p.xz - vec2(0., 1.)) * .055));
  }
  c = mix(c, HAZE, far(t)); result = vec4(c + (hash(gl_FragCoord.xy) - .5) / 255., 1.);
}`];
const LIT = `vec3 light(vec3 n, vec3 p, vec3 c) { float sky = .5 + .5 * n.y; vec3 g = normalize(vec3(0., 2., 1.) - p); float near = exp(-dot(p - vec3(0., 2., 1.), p - vec3(0., 2., 1.)) * .05); return c * (mix(vec3(.23, .24, .28), vec3(1.), pow(sky, 1.4)) * .92 + .16 * max(n.z, 0.)) + c * glow * near * max(dot(n, g), 0.) * .8; }`;
const BOXES = [HEAD + `
layout(location = 0) in vec3 at; layout(location = 1) in vec3 mid; layout(location = 2) in vec3 half_; layout(location = 3) in vec4 tint; out vec3 p, l, h; out vec4 c; flat out vec3 f;
void main() { int s = gl_VertexID / 6; f = s == 0 ? vec3(0, 0, 1) : s == 1 ? vec3(0, 1, 0) : s == 2 ? vec3(1, 0, 0) : s == 3 ? vec3(-1, 0, 0) : s == 4 ? vec3(0, -1, 0) : vec3(0, 0, -1); l = at * half_; h = half_; p = mid + l; c = tint; vec3 q = p; q.y *= side; gl_Position = see(q); }`, HEAD + LIT + `
in vec3 p, l, h; in vec4 c; flat in vec3 f; out vec4 result;
void main() { float r = min(.05, min(h.x, min(h.y, h.z)) * .6); vec3 e = sign(l) * smoothstep(h - r, h, abs(l)) * (1. - abs(f)); vec3 n = normalize(f + e * .9), k = light(n, p, c.rgb); k *= .55 + .45 * smoothstep(0., .8, p.y); k = mix(k, c.rgb, c.a);
  float a = far(distance(p, eye)); result = vec4(mix(k, HAZE, a), 1.); if (side < 0.) result = vec4(result.rgb, .2 * exp(-p.y * .55)); }`];
const CARDS = [HEAD + `
layout(location = 0) in vec4 at; layout(location = 1) in vec4 how; layout(location = 2) in vec2 more; out vec2 uv; out vec3 p; out float a; out float lit;
void main() { vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; float cell = floor(how.z + .5), s = sin(how.y), c = cos(how.y); vec2 v = vec2(q.x * how.x * more.y, q.y * at.w); v = vec2(c * v.x + s * v.y, -s * v.x + c * v.y);
  p = more.x > .5 ? at.xyz + vec3(v.x, 0., v.y) : at.xyz + vec3(v, 0.); uv = (vec2(mod(cell, 4.), floor(cell / 4.)) + vec2(q.x, -q.y) * .498 + .5) / 4.; a = how.w; lit = more.x; vec3 w = p; w.y *= side; gl_Position = see(w); }`, HEAD + `
in vec2 uv; in vec3 p; in float a; in float lit; uniform sampler2D cards; out vec4 result;
void main() { vec4 t = texture(cards, uv) * a; if (t.a < .02) discard; vec3 k = t.rgb; if (lit < .5) k *= mix(vec3(1.), vec3(.86, .87, .9), smoothstep(3.5, .2, p.y)); k = mix(k, HAZE * t.a, far(distance(p, eye))); result = vec4(k, t.a); if (side < 0.) result *= .2 * exp(-max(p.y, 0.) * .55); }`];
const ICON = [HEAD + `
layout(location = 0) in vec3 at; layout(location = 1) in vec3 face; uniform vec4 place; uniform vec3 pose; out vec3 p, n; out vec2 uv;
void main() { float c = cos(pose.x), s = sin(pose.x); vec3 v = at * vec3(place.w * (1. + pose.y), place.w * (1. - pose.y), place.w); v = vec3(c * v.x + s * v.z, v.y, -s * v.x + c * v.z); n = vec3(c * face.x + s * face.z, face.y, -s * face.x + c * face.z); p = place.xyz + v; uv = at.xy; vec3 q = p; q.y *= side; gl_Position = see(q); }`, HEAD + LIT + `
in vec3 p, n; in vec2 uv; uniform vec3 tint; uniform float cell; uniform sampler2D cards; out vec4 result;
void main() { vec3 N = normalize(n), v = normalize(p - eye), r = reflect(v, N); vec3 c = mix(tint * .84, mix(tint, vec3(1.), .2), smoothstep(-1., 1., uv.y)); float rim = 1. - smoothstep(.0, .55, abs(N.z));
  vec4 g = texture(cards, (vec2(mod(cell, 4.), floor(cell / 4.)) + vec2(uv.x, -uv.y) * .42 + .5) / 4.), s = texture(cards, (vec2(mod(cell, 4.), floor(cell / 4.)) + vec2(uv.x - .015, -uv.y - .035) * .42 + .5) / 4., 2.5); vec3 k = c * mix(.6, 1.12, smoothstep(-.9, .7, N.y + .55 * abs(N.z))); float front = step(.98, abs(N.z));
  k = mix(k, k * .62, s.a * .5 * front); k = mix(k, vec3(1.), g.a * front);
  // The ceiling's lights run over its edge.
  float t = (TOP - p.y) / max(r.y, .02); vec2 q = p.xz + r.xz * t; vec2 z = abs(fract(q / vec2(4.4, 5.2)) - .5); k += step(.02, r.y) * smoothstep(.30, .12, z.x) * smoothstep(.46, .3, z.y) * (.12 + .75 * rim) * exp(-t * .03); k += .1 * pow(rim, 2.);
  result = vec4(mix(k, HAZE, far(distance(p, eye))), 1.); if (side < 0.) result = vec4(result.rgb, .3 * exp(-p.y * .5)); }`];

// DotMoon itself, as it is drawn everywhere, and what it needs for work.
const MOON = 'M90.55 33.35A96.5 96.5 0 1 1 -37.73 -88.82A95.5 95.5 0 0 0 90.55 33.35Z', DOTS = [[85.3,17.0,9.6],[62.6,24.1,9.6],[38.9,24.0,9.6],[16.3,16.8,9.6],[-3.1,3.3,9.6],[-17.6,-15.5,9.6],[-25.9,-37.7,9.6],[-27.1,-61.4,9.6],[-21.2,-84.4,9.6],[81.6,-6.0,8.0],[61.7,1.9,8.0],[40.4,1.9,8.0],[20.5,-6.0,8.0],[5.0,-20.8,8.0],[-3.9,-40.2,8.0],[-4.9,-61.6,8.0],[2.1,-81.8,8.0],[78.0,-29.1,6.5],[61.9,-18.7,6.5],[42.7,-18.1,6.5],[25.9,-27.2,6.5],[15.9,-43.6,6.5],[15.7,-62.7,6.5],[25.2,-79.4,6.5],[69.5,-54.2,5.1],[62.3,-39.0,5.1],[45.8,-35.9,5.1],[33.6,-47.5,5.1],[35.9,-64.2,5.1],[50.7,-72.1,5.1],[49.3,-51.8,3.9]];
const CELL = { left: 0, right: 1, up: 2, shut: 3, glad: 4, hand: 5, hammer: 6, shade: 7, one: 8, two: 9, spark: 11, paper: 12, mug: 13, z: 14, moon: 15 };
function atlas(glyphs, size) {
  const c = Object.assign(document.createElement('canvas'), { width: size * 4, height: size * 4 }), g = c.getContext('2d'), cell = (i, f) => { g.save(); g.translate((i % 4 + .5) * size, (Math.floor(i / 4) + .5) * size); g.scale(size / 400, size / 400); g.beginPath(); g.rect(-199, -199, 398, 398); g.clip(); f(); g.restore(); };
  const pill = (x, y, w, h, r = Math.min(w, h) / 2) => { g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); }, logo = () => { const m = new Path2D(MOON); g.lineWidth = 7; g.lineJoin = 'round'; g.fill(m); g.stroke(m); for (const [x, y, r] of DOTS) { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); } };
  const me = (x, y, face) => () => { g.fillStyle = '#050506'; g.beginPath(); g.arc(0, 0, 102, 0, TAU); g.fill(); g.fillStyle = g.strokeStyle = '#fff'; logo(); g.fillStyle = g.strokeStyle = '#000'; g.lineWidth = 8.5; g.lineCap = 'round'; g.translate(x, y); if (face) g.stroke(new Path2D(face)); else { pill(-39, 38, 15, 30); pill(9, 46, 15, 30); } };
  cell(0, me(-9, 1)); cell(1, me(13, 0)); cell(2, me(8, -9)); cell(3, me(0, 0, 'M-42 52q11 13 22 0M6 60q11 13 22 0')); cell(4, me(2, 0, 'M-42 60q11 -17 22 0M6 68q11 -17 22 0'));
  cell(5, () => { g.fillStyle = '#050506'; g.beginPath(); g.arc(0, 0, 150, 0, TAU); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, 122, 0, TAU); g.fill(); });
  cell(6, () => { g.fillStyle = '#050506'; pill(-13, -152, 26, 172, 13); pill(-50, -190, 100, 62, 17); g.fillStyle = '#c9ccd4'; pill(-7, -146, 14, 160, 7); g.fillStyle = '#fff'; pill(-44, -184, 88, 50, 12); });
  cell(7, () => { const s = g.createRadialGradient(0, 0, 0, 0, 0, 190); s.addColorStop(0, '#000000d0'); s.addColorStop(.45, '#00000070'); s.addColorStop(1, '#0000'); g.fillStyle = s; g.fillRect(-200, -200, 400, 400); });
  [...glyphs].forEach((ch, i) => cell(8 + i, () => { g.fillStyle = '#fff'; g.font = '800 330px "Hanken Grotesk",system-ui,sans-serif'; g.textAlign = 'center'; const m = g.measureText(ch); g.fillText(ch, (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2, (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2); }));
  cell(11, () => { g.fillStyle = '#fff'; pill(-16, -170, 32, 340); });
  cell(12, () => { g.fillStyle = '#050506'; pill(-94, -120, 188, 240, 22); g.fillStyle = '#fff'; pill(-84, -110, 168, 220, 14); g.fillStyle = '#000'; [110, 80, 100, 56].forEach((w, i) => pill(-58, -70 + i * 38, w, 13)); });
  cell(13, () => { g.strokeStyle = '#fff'; g.lineWidth = 22; g.beginPath(); g.arc(76, 0, 42, -1.4, 1.4); g.stroke(); g.fillStyle = '#fff'; g.beginPath(); g.roundRect(-84, -84, 160, 172, [10, 10, 46, 46]); g.fill(); });
  cell(14, () => { g.fillStyle = '#fff'; g.font = '700 260px "Hanken Grotesk",system-ui,sans-serif'; g.textAlign = 'center'; g.fillText('z', 0, 80); }); cell(15, () => { g.fillStyle = g.strokeStyle = '#fff'; logo(); });
  return c;
}
/** A slab with round corners and round edges, two units wide. */
function slab() {
  const out = [], N = 26, r = .47, deep = .2, b = .075, ring = []; for (let q = 0; q < 4; q++) for (let i = 0; i <= N; i++) { const a = (q + i / N) * TAU / 4, c = Math.cos(a), s = Math.sin(a), e = 1 / (Math.abs(c) ** 2.5 + Math.abs(s) ** 2.5) ** (1 / 2.5); ring.push([(1 - r) * [1, -1, -1, 1][q] + r * c * e, (1 - r) * [1, 1, -1, -1][q] + r * s * e, c, s]); }
  const rows = []; for (let k = 0; k <= 6; k++) { const a = k / 6 * TAU / 4; rows.push([b * (1 - Math.sin(a)), deep - b + b * Math.cos(a), Math.sin(a), Math.cos(a)]); } rows.push([0, -deep, 1, 0]);
  const at = (p, w) => [p[0] - p[2] * w[0], p[1] - p[3] * w[0], w[1], p[2] * w[2], p[3] * w[2], w[3]];
  ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length], a = at(p, rows[0]), z = at(q, rows[0]); out.push(0, 0, deep, 0, 0, 1, ...a, ...z); for (let k = 0; k + 1 < rows.length; k++) { const [A, B, C, D] = [at(p, rows[k]), at(q, rows[k]), at(p, rows[k + 1]), at(q, rows[k + 1])]; out.push(...A, ...C, ...B, ...B, ...C, ...D); } });
  return new Float32Array(out);
}

/** `canvas` to draw on, `signs` is what is written on the things they build. */
return class Office {
  static color = color; static HUES = HUES;
  constructor(canvas, signs = '?', painted = () => {}) {
    const gl = this.gl = canvas.getContext('webgl2', { alpha: false, antialias: true, preserveDrawingBuffer: false }); this.canvas = canvas; this.signs = [...signs]; this.hit = 0; this.bump = this.signs.map(() => ({ at: 0, v: 0 })); this.tint = color(.68, .19, HUES[0]); this.hue = 0; this.sparks = []; this.jump = this.struck = -9; if (!gl) return;
    const build = ([v, f]) => { const p = gl.createProgram(); for (const [kind, code] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const s = gl.createShader(kind); gl.shaderSource(s, code); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s)); gl.attachShader(p, s); } gl.linkProgram(p); const u = {}; for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); } return { p, u }; };
    [this.room, this.boxes, this.cards, this.icon] = [ROOM, BOXES, CARDS, ICON].map(build);
    const array = (data, parts, stride, per) => { const v = gl.createVertexArray(), b = gl.createBuffer(); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, per ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW); let o = 0; for (const [i, n] of parts) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, stride * 4, o * 4); gl.vertexAttribDivisor(i, per); o += n; } return { v, b }; };
    const cube = []; for (const [n, a, b] of [[[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]]]) for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) cube.push(...n.map((v, i) => v + a[i] * s + b[i] * t));
    this.furnish(); this.boxArray = array(new Float32Array(this.things.flat()), [[1, 3], [2, 3], [3, 4]], 10, 1); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(cube), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    this.data = new Float32Array(10 * 2200); this.cardArray = array(this.data, [[0, 4], [1, 4], [2, 2]], 10, 1); const s = slab(); this.slabs = s.length / 6; this.iconArray = array(s, [[0, 3], [1, 3]], 6, 0);
    const paint = () => { gl.bindTexture(gl.TEXTURE_2D, this.tex ??= gl.createTexture()); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas(this.signs, 512)); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); const x = gl.getExtension('EXT_texture_filter_anisotropic'); if (x) gl.texParameterf(gl.TEXTURE_2D, x.TEXTURE_MAX_ANISOTROPY_EXT, 4); };
    paint(); document.fonts.load('800 40px "Hanken Grotesk"', signs).then(() => { paint(); painted(); }); this.ready = true;
  }
  /** Where everything stands. A thing is its middle, its half size, its color and how much it shines. */
  furnish() {
    const rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })(), box = (x, y, z, a, b, c, col, shine = 0) => this.things.push([x, y, z, a, b, c, ...col, shine]), white = [.86, .87, .9], dark = [.1, .105, .12], n = this.signs.length, wide = this.wide = (n - 1) * 2.45; this.things = []; this.staff = [];
    for (let j = 0; j < 17; j++) for (let i = -9; i <= 9; i++) {
      const x = i * 3.3, z = 2.2 - j * 3.7; if (Math.abs(x) < wide + 4.4 && z > -5.5) continue; if (Math.abs(x) > 9 - z * .95 + 6) continue; const k = rnd(), dx = (rnd() - .5) * .5, col = color(.74, .17, HUES[Math.floor(rnd() * HUES.length)]);
      box(x, .86, z, 1.12, .045, .52, white); for (const s of [-1, 1]) box(x + s * 1.05, .42, z, .035, .41, .46, [.5, .51, .55]); box(x, .56, z + .42, 1.0, .2, .02, [.36, .37, .41]);
      if (k < .8) { box(x + dx, .925, z + .1, .36, .018, .25, dark); box(x + dx, 1.14, z + .33, .36, .23, .016, dark); } const s = rnd() < .5 ? -1 : 1; box(x + s * .8, 1.04, z + .12, .13, .13, .045, col, .35);
      this.staff.push({ x: x + dx, z: z - .5, y: 1.5, k, dx, side: -s, off: rnd() * 40, speed: 7 + rnd() * 5, laptop: k < .8, r: .6 + rnd() * .05 });
    }
    // What the crew stands on.
    const edge = wide + 1.72, steel = [.62, .64, .69]; for (const s of [-1, 1]) { const x = s * (edge + 1.35); box(x, 1.86, .1, .95, .05, .6, white); for (const a of [-.85, .85]) for (const c of [-.45, .65]) box(x + a, .92, c, .035, .92, .035, steel); box(x, .75, .65, .85, .03, .03, steel); box(x + s * .85, 2.3, .1, .03, .4, .55, steel); }
    this.crew = []; for (const s of [-1, 1]) this.crew.push({ x: s * (edge + 1.42), y: .62, z: 1.1, to: -s, at: s < 0 ? 0 : n - 1, off: s < 0 ? 0 : .55, hit: [s * edge, .75, .5] }, { x: s * (edge + 1.42), y: 2.53, z: .1, to: -s, at: s < 0 ? 0 : n - 1, off: s < 0 ? .8 : .28, hit: [s * edge, 2.65, .3] });
    this.signs.forEach((_, i) => { const x = i * 4.9 - wide; for (const s of n > 1 ? [i % 2 ? 1 : -1] : [-1, 1]) this.crew.push({ x: x + s * .95, y: 4.08, z: 0, to: -s, at: i, off: .42 + i * .3 + (s > 0 ? .5 : 0), top: true, hit: [x - s * .15, 3.48, .15] }); });
    this.walkers = [{ z: 3.4, from: -13, v: 1.25, off: 0, has: CELL.paper }, { z: -4.1, from: 14, v: -1.5, off: 9, has: CELL.mug }, { z: -4.6, from: -15, v: 1.1, off: 17, has: CELL.paper }, { z: 4.1, from: 13, v: -1.05, off: 15, has: CELL.mug }];
  }
  /** Everybody, at this moment, from the back to the front. */
  people(t, dt, look, still) {
    const list = [], card = (x, y, z, r, cell, { turn = 0, flip = 1, a = 1, floor = 0, wide = r } = {}) => list.push([x, y, z, r, wide, turn, cell, a, floor, flip]), blink = off => (t + off) % 4.3 < .13;
    const shade = (x, z, r, a = .8) => card(x, .012, z, r * .55, CELL.shade, { floor: 1, wide: r * 1.5, a });
    for (const s of this.staff) {
      const nap = s.k > .93, happy = !nap && (t + s.off) % 13 < 1.6, face = nap || blink(s.off) ? CELL.shut : happy ? CELL.glad : (t * .3 + s.off) % 2 < 1.1 ? (s.dx > 0 ? CELL.left : CELL.right) : Math.abs(s.x) < 14 ? CELL.up : CELL.right, y = s.y + (nap ? -.1 + .025 * Math.sin(t * 1.6 + s.off) : .018 * Math.sin(t * 2.2 + s.off)), flip = face === CELL.up && s.x > 0 ? -1 : 1;
      shade(s.x, s.z, 1.1, .55); card(s.x, y, s.z, s.r * 2, face, { flip, turn: nap ? .16 : .04 * Math.sin(t * 1.1 + s.off) }); if (nap) for (let i = 0; i < 2; i++) { const f = (t * .35 + i / 2 + s.off) % 1; card(s.x + .55 + .3 * f, y + .5 + .9 * f, s.z + .01, .16 + .1 * f, CELL.z, { a: Math.sin(f * Math.PI) }); }
      const type = !nap && s.laptop && (t * .7 + s.off) % 5 < 3.8; for (const h of [-1, 1]) { const wave = happy && h === s.side, tap = type ? Math.max(0, Math.sin(t * s.speed + h * 1.7)) * .06 : 0; card(s.x + (wave ? h * .72 + .07 * Math.sin(t * 9) : h * .5), wave ? y + .42 : 1.0 + tap, s.z + (wave ? .02 : .24), .2, CELL.hand); }
    }
    for (const w of this.walkers) { const long = 2 * Math.abs(w.from) / Math.abs(w.v), f = ((t + w.off) % long) / long, x = mix(w.from, -w.from, f), hop = Math.abs(Math.sin((t + w.off) * 4.6)) * .16, d = Math.sign(w.v); shade(x, w.z, 1.15 - hop); card(x, .63 + hop, w.z, 1.24, blink(w.off) ? CELL.shut : CELL.right, { flip: d, turn: d * .07 + .06 * Math.sin((t + w.off) * 4.6) }); card(x + d * .66, .74 + hop * 1.2, w.z + .03, w.has === CELL.paper ? .52 : .3, w.has, { turn: d * -.08, flip: d }); card(x + d * .5, .52 + hop * 1.2, w.z + .05, .22, CELL.hand); }
    for (const c of this.crew) {
      // Up slowly, down fast, and the whole thing feels it.
      const beat = 1.5, f = still ? .3 : ((t / beat + c.off) % 1 + 1) % 1, n = Math.floor(t / beat + c.off), hits = f > .62, down = f < .5 ? 0 : f < .62 ? ((f - .5) / .12) ** 2 : 1 - soft((f - .66) / .3), raise = soft(f / .4) * (f < .5 ? 1 : 0), end = c.top ? 2.02 : 1.5, a = mix(-.3 - .35 * raise, end, down), lean = mix(-.07 - .06 * raise, .15, down), hop = c.top ? .1 * Math.sin(Math.PI * clamp((f - .3) / .32)) : 0;
      if (hits && c.last !== n && !still) { if (c.last !== undefined && dt) { this.bump[c.at].v += c.top ? 1.6 : .8; if (c.top) this.struck = t; this.bump[c.at].turn = (this.bump[c.at].turn || 0) + c.to * (c.top ? 0 : .5); if (this.sparks.length < 60) for (let i = 0; i < 6; i++) { const q = Math.random() * TAU; this.sparks.push({ x: c.hit[0], y: c.hit[1], z: c.hit[2] + .3, vx: Math.cos(q) * 3 - c.to * 1.5, vy: Math.abs(Math.sin(q)) * 3 + 1, age: 0 }); } } c.last = n; } if (c.last === undefined) c.last = n;
      const jump = clamp((t - this.jump) / .5), up = hop + .5 * Math.sin(Math.PI * jump) * (jump < 1), sink = c.top ? -2 * this.bump[c.at].at * 1.7 : 0, x = c.x, y = c.y + up + sink, hx = x + c.to * (.58 + .1 * down), hy = y + .1 + .22 * raise - .1 * down;
      if (c.y < 1) shade(x, c.z, 1.15 - up); card(x, y, c.z, 1.24, blink(c.off * 9) ? CELL.shut : f > .62 && f < .85 ? CELL.glad : CELL.right, { flip: c.to, turn: c.to * lean }); card(hx, hy, c.z + .25, 1.3, CELL.hammer, { turn: c.to * a, flip: c.to }); card(hx, hy, c.z + .27, .23, CELL.hand); card(x - c.to * .6, y - .18 - .1 * down, c.z + .03, .23, CELL.hand);
    }
    this.sparks = this.sparks.filter(s => (s.age += dt) < .45); for (const s of this.sparks) { s.x += s.vx * dt; s.y += s.vy * dt; s.vy -= 9 * dt; const k = 1 - s.age / .45; card(s.x, s.y, s.z, .16 * k + .03, CELL.spark, { turn: Math.atan2(s.vx, s.vy), a: 1 }); }
    list.sort((a, b) => b[8] - a[8] || a[2] - b[2]); let o = 0; for (const [x, y, z, r, w, turn, cell, a, floor, flip] of list) { if (o + 10 > this.data.length) break; this.data.set([x, y, z, r, w, turn, cell, a, floor, flip], o); o += 10; } return o / 10;
  }
  /** `view`: how much has to fit, in units: half the height, half the width, and the height of the middle. */
  draw(w, h, d, t, dt, { look = [0, 0], still = false, tall = 3.65, wide = 3.5, mid = 2.35, far = 11.5 } = {}) {
    if (!this.ready) return; const { gl, canvas } = this, W = Math.max(2, Math.round(w * d)), H = Math.max(2, Math.round(h * d)); if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    const goal = color(.68, .19, HUES[this.hue]); this.tint = this.tint.map((v, i) => v + (goal[i] - v) * (still ? 1 : 1 - Math.exp(-dt * 5))); this.bump.forEach(b => { b.v += (-b.at * 420 - b.v * 13) * dt; b.at = clamp(b.at + b.v * dt, -.06, .06); b.turn = (b.turn || 0) * Math.exp(-dt * 7); });
    const count = this.people(t, dt, look, still), half = Math.max(tall, wide * h / w), eye = [look[0] * 2.4 + .5 * Math.sin(t * .13), 2.9 - look[1] * .9, far], to = [0, mid, 0], sub = (a, b) => a.map((v, i) => v - b[i]), unit = a => { const l = Math.hypot(...a); return a.map(v => v / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], fwd = unit(sub(to, eye)), right = unit(cross(fwd, [0, 1, 0])), up = cross(right, fwd), ly = far / half, lx = ly * h / w;
    gl.viewport(0, 0, W, H); gl.clear(gl.DEPTH_BUFFER_BIT); gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const use = (q, side) => { const { u } = q; gl.useProgram(q.p); gl.uniform3fv(u.eye, eye); gl.uniform3fv(u.right, right); gl.uniform3fv(u.up, up); gl.uniform3fv(u.fwd, fwd); gl.uniform2f(u.lens, lx, ly); if (u.glow) gl.uniform3fv(u.glow, this.tint); if (u.side) gl.uniform1f(u.side, side); return u; };
    gl.bindVertexArray(null); gl.disable(gl.DEPTH_TEST); gl.uniform2f(use(this.room, 1).size, W, H); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.bindBuffer(gl.ARRAY_BUFFER, this.cardArray.b); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, count * 10);
    for (const side of [-1, 1]) {
      // First upside down, as the floor shows them, then themselves.
      if (side > 0) gl.clear(gl.DEPTH_BUFFER_BIT); gl.blendFunc(side < 0 ? gl.SRC_ALPHA : gl.ONE, gl.ONE_MINUS_SRC_ALPHA); use(this.boxes, side); gl.bindVertexArray(this.boxArray.v); gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, this.things.length);
      const u = use(this.icon, side); gl.bindVertexArray(this.iconArray.v); this.signs.forEach((_, i) => { const b = this.bump[i], s = this.signs.length > 1 ? 1.68 : 1.72; gl.uniform4f(u.place, i * 4.9 - this.wide, s * (1 - b.at) + .02, 0, s); gl.uniform3f(u.pose, still ? 0 : .05 * Math.sin(t * .7 + i) + b.turn * .1, b.at, 0); gl.uniform3fv(u.tint, this.signs.length > 1 ? color(.68, .19, HUES[(this.hue + i) % HUES.length]) : this.tint); gl.uniform1f(u.cell, 8 + i); gl.drawArrays(gl.TRIANGLES, 0, this.slabs); });
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); use(this.cards, side); gl.bindVertexArray(this.cardArray.v); gl.depthMask(false); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count); gl.depthMask(true);
    }
  }
  /** Somebody clicked: everybody jumps, and it gets another color. */
  poke(t) { this.jump = t; this.hue = (this.hue + 1) % HUES.length; }
};
})();
