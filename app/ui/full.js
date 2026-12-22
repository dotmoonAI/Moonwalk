// The Full Moon card: a moon that wakes, a ring of its phases, and moths that can't stay away from the light.
// It only exists while the panel is open, and gives everything back afterwards.
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const CARD = [340, 560];
const MIDDLE = [170, 188], R = 79, MOTHS = 13, DUST = 90;

const HEAD = '#version 300 es\nprecision highp float; precision highp int; precision highp sampler2D;\n';
const SKY = `${HEAD}out vec4 result;
uniform vec2 size, look; uniform float dpr, time, sun, spin, ring, rays, glow, wave, dim; uniform vec3 at; uniform sampler2D rock;
const float PI = 3.14159265;
float hash(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
// A line of a given width around d = 0, soft by one pixel.
float line(float d, float w, float px) { return clamp(.5 + (w * .5 - abs(d)) / px, 0., 1.) * min(1., w / px); }
vec4 moon(vec2 p, float px) {
  float r = length(p); if (r > 1. + px) return vec4(0.);
  float z = sqrt(max(0., 1. - r * r)), c = cos(-.24), s = sin(-.24);
  vec3 S = vec3(mat2(c, s, -s, c) * vec2(p.x, -p.y), z);
  vec2 uv = vec2(atan(S.x, S.z) / (2. * PI) + spin + .5, .5 - asin(clamp(S.y, -1., 1.)) / PI);
  float lod = max(0., log2(1280. * px / (2. * PI)) - .4 * log2(max(z, .08)));
  vec2 one = vec2(1., 1. / 3.); uv.y = clamp(uv.y, .004, .996);
  float land = textureLod(rock, uv * one, lod).r;
  vec2 slope = vec2(textureLod(rock, (uv + vec2(0., 1.)) * one, lod).r, textureLod(rock, (uv + vec2(0., 2.)) * one, lod).r) * 2. - 1.;
  vec3 E = normalize(vec3(S.z, 0., -S.x) + 1e-5), N = cross(S, E);
  vec3 n = normalize(S - (slope.x * E + slope.y * N) * .85 * smoothstep(0., .25, z));
  vec3 L = normalize(vec3(sin(sun), .16, cos(sun)));
  float day = smoothstep(-.06, .20, dot(S, L)), lit = pow(max(dot(n, L), 0.), .72) * day;
  // The dark side still shows a breath of earthshine, so it is a ball and not a hole.
  vec3 color = vec3(1., .985, .955) * (pow(land, 1.9) * (lit * 2.5 + .02) + pow(1. - z, 3.) * lit * .3);
  return vec4(1. - exp(-color * 1.9), 1.) * clamp((1. - r) / px + .5, 0., 1.);
}
void main() {
  vec2 p = vec2(gl_FragCoord.x, size.y * dpr - gl_FragCoord.y) / dpr, q = (p - at.xy) / at.z;
  float px = 1. / (at.z * dpr), full = .5 + .5 * cos(sun);
  vec2 h = q + look * .035; float r = length(h), a = atan(h.x, -h.y), side = abs(a) / PI, light = 0.;

  // The ring is drawn from the top, down both sides.
  if (ring > .001 && r > 1.08 && r < 1.5) {
    float drawn = smoothstep(0., .05, ring * 1.1 - side), turn = time * .012;
    light += drawn * (line(r - 1.13, .009, px) * .55 + line(r - 1.152, .016, px) * .9 + line(r - 1.42, .009, px) * .5 + line(r - 1.441, .013, px) * .8);
    float n = (a / (2. * PI) - turn) * 180., k = floor(n + .5), arc = abs(n - k) * 2. * PI / 180. * r, big = mod(k, 15.) == 0. ? .055 : mod(k, 5.) == 0. ? .036 : .02;
    light += drawn * line(arc, .008, px) * step(1.166, r) * step(r, 1.166 + big) * .75;
    // Each little moon waxes on its way up and wanes on its way down.
    float step28 = 2. * PI / 28., i = floor((a - turn * 5.) / step28 + .5), mid = i * step28 + turn * 5.; mid = mod(mid + PI, 2. * PI) - PI;
    float up = .5 + .5 * cos(mid), pop = clamp((ring * 1.25 - abs(mid) / PI) * 7., 0., 1.); pop = pop * pop * (3. - 2. * pop) * (1. + .5 * sin(pop * PI));
    float rr = (.046 + .034 * up) * pop + 1e-4; vec2 b = (h - vec2(sin(mid), -cos(mid)) * 1.296) / rr; float d = length(b), bp = px / rr;
    float edge = sqrt(max(0., 1. - b.y * b.y)), lit = clamp(((mid < 0. ? 1. : -1.) * b.x - edge * cos(PI * (1. - abs(mid) / PI))) / bp + .5, 0., 1.);
    float inside = clamp((1. - d) / bp + .5, 0., 1.);
    light = mix(light, 0., inside) + inside * lit * (.82 + .5 * up * glow) + line((d - 1.) * rr, .009, px) * .55 * step(.01, pop);
  }
  // Rays, uneven like an engraving. Light runs outwards along them.
  if (rays > .001 && r > 1.47) {
    float n = (a / (2. * PI) + time * .0022) * 288., k = floor(n + .5), m = k / 288. * 2. * PI, seed = hash(mod(k + 576., 288.));
    float far = 1.51 + .05 * seed + .52 * pow(abs(cos(m * 6.)), 16.) + .2 * pow(abs(cos(m * 12.)), 12.) + .025 * sin(time * 1.3 + seed * 40.);
    far = 1.47 + (far - 1.47) * rays; float arc = abs(n - k) * 2. * PI / 288. * r, along = clamp((r - 1.47) / (far - 1.47), 0., 2.);
    light += line(arc, .0085 + .004 * step(.75, seed), px) * smoothstep(1.02, .72, along) * (.42 + .34 * seed + .5 * pow(.5 + .5 * sin(r * 5. - time * 1.5 + m * 3.), 6.)) * min(1., rays * 2.);
  }
  // The light it throws around itself, and the wave when it turns full.
  float rm = length(q), air = max(rm - 1., 0.);
  float halo = (exp(-air * 26.) * .5 + exp(-air * 1.7) * .115) * glow * mix(.2, 1., full * full);
  float swell = wave > 0. && wave < 1. ? (exp(-pow((rm - 1. - wave * 3.6) / .035, 2.)) * .55 + exp(-pow(max(0., 1. + wave * 3.6 - rm) / .5, 1.)) * step(rm, 1. + wave * 3.6) * .16) * (1. - wave) * (1. - wave) : 0.;
  light *= 1. + swell * 2.5;
  float noise = (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 200.;
  vec3 c = vec3(1., .978, .94) * (light * .92 + halo + swell); float alpha = clamp(max(light, halo + swell) + noise, 0., 1.);
  vec4 m = moon(q, px);
  result = vec4(min(c + noise, 1.) * (1. - m.a) + m.rgb, alpha * (1. - m.a) + m.a) * dim;
}`;

// A moth is two wings that beat around its body, turned and placed in space.
const WING = [`${HEAD.replace('precision highp sampler2D;', '')}in vec2 v; out vec2 uv; uniform vec2 size; uniform vec4 place; uniform vec4 pose; uniform float hand;
void main() {
  uv = v; float x = v.x * 1. - .06, y = (v.y * 1.3 - .52), beat = pose.x + .3 * x * x * sign(pose.x);
  vec3 p = hand == 0. ? vec3((v.x - .5) * .15, v.y * .66 - .36, .05) : vec3(hand * x * cos(beat), y, x * sin(beat) + .06 * (v.y - .4));
  float c = cos(pose.z), s = sin(pose.z); p = vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s);           // it leans into a turn
  c = cos(pose.w); s = sin(pose.w); p = vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c);                 // and is seen a little from below
  c = cos(pose.y); s = sin(pose.y); p.xy = mat2(c, s, -s, c) * p.xy;
  vec2 at = place.xy + p.xy * place.z * (1. + p.z * .25);
  gl_Position = vec4(at / size * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
}`, `${HEAD}in vec2 uv; out vec4 result; uniform sampler2D moth; uniform vec2 light; uniform float hand;
void main() {
  vec4 c = texture(moth, uv);
  if (hand == 0.) { vec2 b = uv * 2. - 1.; float round = 1. - b.x * b.x / (1.02 - b.y * b.y); c = vec4(vec3(.62 + .3 * sin(uv.y * 40.)) * (.5 + .5 * round), 1.) * smoothstep(0., .4, round); }
  result = vec4(c.rgb * light.x, c.a) * light.y; }`];
const SPECK = [`${HEAD.replace('precision highp sampler2D;', '')}in float i; out float shine; uniform vec2 size, look; uniform float dpr, time, dust; uniform vec3 at;
float hash(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
void main() {
  float a = hash(i), b = hash(i + 200.), c = hash(i + 400.), near = pow(c, 5.);
  vec2 p = vec2(a * size.x + sin(time * (.1 + .2 * b) + a * 40.) * 14., mod(b * size.y - time * (2. + 7. * c), size.y));
  p += look * (6. + 26. * near);
  float d = length(p - at.xy) / at.z;
  shine = dust * (.12 + .8 * exp(-max(d - 1., 0.) * 1.1)) * (.35 + .65 * pow(.5 + .5 * sin(time * (.6 + b) + c * 60.), 2.)) * mix(1., .3, near) * smoothstep(0., 40., p.y) * smoothstep(size.y, size.y - 60., p.y);
  gl_Position = vec4(p / size * vec2(2., -2.) + vec2(-1., 1.), 0., 1.); gl_PointSize = (1.3 + 1.2 * a + 6. * near) * dpr;
}`, `${HEAD}in float shine; out vec4 result;
void main() { float d = length(gl_PointCoord - .5) * 2.; result = vec4(1., .98, .94, 1.) * shine * smoothstep(1., .35, d); }`];

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, k) => a + (b - a) * k;
const smooth = x => { x = clamp(x); return x * x * x * (x * (x * 6 - 15) + 10); };
const out = x => 1 - (1 - clamp(x)) ** 4;
/** Goes a little too far and comes back. */
const back = x => { x = clamp(x) - 1; return 1 + 2.3 * x ** 3 + 1.3 * x ** 2; };

export class FullMoon {
  constructor(canvas) {
    this.canvas = canvas;
    this.look = [0, 0]; this.aim = [0, 0];
    this.begun = this.left = this.poked = -1e9;
    this.ready = this.build().catch(e => { console.warn(e); this.gl = null; });
  }

  async build() {
    const gl = this.gl = this.canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true, powerPreference: 'low-power' });
    if (!gl) return;
    const make = (vertex, fragment, ...names) => {
      const program = gl.createProgram();
      for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
        const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
        gl.attachShader(program, s);
      }
      gl.bindAttribLocation(program, 0, vertex.includes('in float i') ? 'i' : 'v');
      gl.linkProgram(program);
      const at = { program }; for (const n of names) at[n] = gl.getUniformLocation(program, n);
      return at;
    };
    this.sky = make('#version 300 es\nin vec2 v; void main() { gl_Position = vec4(v * 2. - 1., 0., 1.); }', SKY, 'size', 'look', 'dpr', 'time', 'sun', 'spin', 'ring', 'rays', 'glow', 'wave', 'dim', 'at', 'rock');
    this.wing = make(...WING, 'size', 'place', 'pose', 'hand', 'moth', 'light');
    this.speck = make(...SPECK, 'size', 'look', 'dpr', 'time', 'dust', 'at');
    // One square, cut finely enough for the wings to bend.
    const n = 6, grid = [];
    for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) for (const [a, b] of [[0, 0], [1, 0], [0, 1], [0, 1], [1, 0], [1, 1]]) grid.push((x + a) / n, (y + b) / n);
    const buffer = data => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW); return b; };
    this.square = buffer(grid); this.corners = grid.length / 2;
    this.dots = buffer(Array.from({ length: DUST }, (_, i) => i + 1));
    gl.enableVertexAttribArray(0);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const load = async (file, unit, clampX) => {
      const image = await createImageBitmap(await (await fetch(file)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'premultiply' });
      gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image); gl.generateMipmap(gl.TEXTURE_2D); image.close();
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, clampX ? gl.CLAMP_TO_EDGE : gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    };
    await Promise.all([load('full.webp', 0, false), load('moth.webp', 1, true)]);
  }

  /** Comes in. `from` is the little moon that was tapped: x, y and radius on the card. */
  async enter(from) {
    await this.ready;
    this.from = from; this.leaving = false; this.begun = performance.now(); this.left = 1e15;
    this.run();
  }
  /** Goes out through an eclipse. `to` is where the moon ends up. Resolves when it is dark. */
  leave(to, ms = 720) {
    if (!this.gl || calm) { this.stop(); return Promise.resolve(); }
    this.to = to; this.leaving = true; this.left = performance.now(); this.fall = ms;
    return new Promise(done => { this.gone = done; });
  }
  poke() { if (performance.now() - this.poked > 1600 && this.since() > 2.6) this.poked = performance.now(); }
  since() { return (performance.now() - this.begun) / 1000; }
  run() { if (!this.running && this.gl) { this.running = true; const f = () => { if (!this.running) return; this.paint(); requestAnimationFrame(f); }; f(); } }
  stop() { this.running = false; this.gone?.(); this.gone = null; }
  free() { this.stop(); this.gl?.getExtension('WEBGL_lose_context')?.loseContext(); this.gl = null; }

  /** Everything about this moment, from the clock alone. */
  now() {
    const t = calm ? 60 : this.since(), x = this.leaving ? clamp((performance.now() - this.left) / this.fall) : 0;
    const poke = (performance.now() - this.poked) / 1000, poked = poke >= 0 && poke < 2.4 ? poke : -1;
    const fly = back(t / 1.15), go = smooth((x - .3) / .7);
    const rest = [MIDDLE[0] + this.look[0] * -5, MIDDLE[1] + this.look[1] * -5 + Math.sin(t * .55) * 2.2, R * (1 + Math.sin(t * .8) * .008)];
    // An arc rather than a straight line.
    const place = rest.map((v, i) => mix(this.from[i], v, i === 2 ? out(t / 1.25) : i ? fly : out(t / .8)));
    const at = place.map((v, i) => mix(v, this.to?.[i] ?? v, go));
    // It arrives as the little full moon, goes dark on the way, and then the sun comes round.
    const wax = t < .36 ? mix(-.2, -2.95, smooth(t / .36)) : mix(2.95, .34, smooth((t - .36) / 1.6));
    // Leaving, the shadow crosses it, and it is full again by the time it is small.
    const sun = mix(wax + Math.sin(t * .21) * .16 * smooth((t - 3) / 3), -6.1, smooth(x / .5) * .52 + smooth((x - .45) / .5) * .48);
    return {
      t, x, at, sun, spin: -.42 * (1 - out((t - .1) / 2.3)) + Math.sin(t * .13) * .012 + this.look[0] * .012 + (poked >= 0 ? smooth(poked / 2.2) : 0) - .22 * go,
      ring: smooth((t - .85) / 1.35) * (1 - smooth(x / .55)), rays: back((t - 1.65) / 1.1) * smooth((t - 1.65) / .3) * (1 - smooth(x / .38)),
      glow: smooth((t - 1.2) / 1) * (1 + .10 * Math.sin(t * .8) + 1.1 * Math.exp(-((t - 2.0) ** 2) * 9) + (poked >= 0 ? Math.exp(-((poked - .25) ** 2) * 12) : 0)) * (1 - smooth(x / .6)),
      wave: poked >= 0 ? poked / 1.7 : (t - 1.85) / 1.7, dust: smooth((t - .6) / 2) * (1 - smooth(x / .7)), scatter: poked >= 0 ? Math.sin(Math.PI * clamp(poked / 2.3)) ** 2 : 0,
    };
  }

  /** Where each moth is, and which way it faces. */
  moth(i, s) {
    const h = n => { const v = Math.sin((i + 1) * 127.1 + n * 311.7) * 43758.5453; return v - Math.floor(v); };
    const where = t => {
      const way = i % 3 ? 1 : -1, a = (i * .618 + h(1) * .1) * 6.283 + way * t * (.20 + .16 * h(2)) + .5 * Math.sin(t * .37 + i), tilt = (h(3) - .5) * 1.5, turn = (h(4) - .5) * 1.1;
      const come = 1 + 2.2 * (1 - out((t - 1.25 - i * .09) / 2.4)), r = (1.42 + .55 * h(5) + .12 * Math.sin(t * .9 + i * 2)) * R * come * (1 + .75 * s.scatter * h(8));
      let x = Math.cos(a) * r, y = Math.sin(a) * r * Math.sin(tilt), z = Math.sin(a) * r * Math.cos(tilt);
      [x, y] = [x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn)];
      // A flutter: moths never fly straight.
      y += Math.sin(t * 5.1 + i * 9) * 2.1 + Math.sin(t * 1.7 + i) * 6; x += Math.sin(t * 3.7 + i * 5) * 1.6;
      const near = 1 / (1 - z / 620);
      return [MIDDLE[0] + x * near - this.look[0] * z * .07, MIDDLE[1] + y * near - this.look[1] * z * .07, z, near];
    };
    let [x, y, z, near] = where(s.t); const [x2, y2] = where(s.t + .06);
    let heading = Math.atan2(x2 - x, -(y2 - y)), size = (9 + 9 * h(6) ** 2) * near, lean = Math.sin(s.t * 1.3 + i) * .5, from = .7;
    let beat = .25 + .85 * Math.sin(s.t * (13 + 6 * h(7)) + i) * (.45 + .55 * Math.sin(s.t * .9 + i * 3) ** 2);
    // One of them is tame. Now and then it comes down to the button and rests there.
    if (i === 1 && !calm) {
      const c = (s.t + 9.5) % 19, sit = smooth((c - 9.2) / 2.2) * (1 - smooth((c - 16) / 1.6)) * (s.t > 5 ? 1 : 0) * (1 - s.scatter);
      [x, y, z] = [mix(x, 246, sit), mix(y, 487, sit) - Math.sin(Math.PI * sit) * 26, mix(z, 80, sit)];
      heading = mix(Math.atan2(Math.sin(heading), Math.cos(heading)), .45, sit); size = mix(size, 19, sit); lean *= 1 - sit; from = mix(from, .35, sit);
      beat = mix(beat, .62 + .5 * Math.sin(s.t * 1.6), smooth((sit - .8) / .2));
    }
    // Leaving, they all fall into the light.
    const fall = smooth((s.x - i * .012) / .62);
    if (fall) { const a = fall * 2.2, dx = x - s.at[0], dy = y - s.at[1], k = 1 - fall; x = s.at[0] + (dx * Math.cos(a) - dy * Math.sin(a)) * k; y = s.at[1] + (dx * Math.sin(a) + dy * Math.cos(a)) * k; size *= mix(1, .15, fall); }
    const d = Math.hypot(x - s.at[0], y - s.at[1]) / s.at[2], shown = smooth((s.t - 1.2 - i * .06) / .7) * (1 - smooth((s.x - .45) / .3));
    // In front of the moon they are shadows. Beside it they catch its light.
    const lit = (z > 0 ? mix(.16, 1, smooth((d - .82) / .4)) : 1) * clamp(1.25 - (d - 1) * .26, .4, 1.15) * mix(.25, 1, clamp(s.glow));
    return { place: [x, y, size, 0], pose: [beat, heading, lean, from], light: [lit, shown], front: z > 0 || (i === 1 && y > 330) };
  }

  paint() {
    const { gl, canvas } = this, [w, h] = CARD, dpr = Math.min(devicePixelRatio, 2);
    if (gl.isContextLost()) return this.stop();
    const [cw, ch] = [Math.round(canvas.clientWidth * dpr) || w, Math.round(canvas.clientHeight * dpr) || h];
    if (canvas.width !== cw || canvas.height !== ch) [canvas.width, canvas.height] = [cw, ch];
    this.look = this.look.map((v, i) => v + (this.aim[i] - v) * .07);
    const s = this.now(), k = cw / w; // a narrow phone gets a slightly smaller card
    gl.viewport(0, 0, cw, ch); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    const moths = Array.from({ length: MOTHS }, (_, i) => this.moth(i, s)), size = [w, ch / k];
    const fly = front => {
      gl.useProgram(this.wing.program); gl.bindBuffer(gl.ARRAY_BUFFER, this.square); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.uniform2fv(this.wing.size, size); gl.uniform1i(this.wing.moth, 1);
      for (const m of moths) if (m.front === front && m.light[1] > .01) {
        gl.uniform4fv(this.wing.place, m.place); gl.uniform4fv(this.wing.pose, m.pose); gl.uniform2fv(this.wing.light, m.light);
        for (const hand of [1, -1, 0]) { gl.uniform1f(this.wing.hand, hand); gl.drawArrays(gl.TRIANGLES, 0, this.corners); }
      }
    };
    fly(false);
    gl.useProgram(this.sky.program); gl.bindBuffer(gl.ARRAY_BUFFER, this.square); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const u = this.sky; gl.uniform2fv(u.size, size); gl.uniform2fv(u.look, this.look); gl.uniform1f(u.dpr, k); gl.uniform1f(u.time, s.t); gl.uniform1i(u.rock, 0);
    for (const n of ['sun', 'spin', 'ring', 'rays', 'glow', 'wave']) gl.uniform1f(u[n], s[n]);
    gl.uniform1f(u.dim, 1); gl.uniform3fv(u.at, s.at);
    gl.drawArrays(gl.TRIANGLES, 0, this.corners);
    gl.useProgram(this.speck.program); gl.bindBuffer(gl.ARRAY_BUFFER, this.dots); gl.vertexAttribPointer(0, 1, gl.FLOAT, false, 0, 0);
    const d = this.speck; gl.uniform2fv(d.size, size); gl.uniform2fv(d.look, this.look); gl.uniform1f(d.dpr, k); gl.uniform1f(d.time, s.t); gl.uniform1f(d.dust, s.dust); gl.uniform3fv(d.at, s.at);
    gl.drawArrays(gl.POINTS, 0, DUST);
    fly(true);
    if (s.x >= 1 || calm) this.stop();
  }
}
