/* Thrak's intro. A sealed black cube, monumental in the dark. The only thing you can see is a red hairline seam around one
   corner. The corner slides out, white light pours from inside, and the camera pulls back in one unbroken move while the light
   runs over the cube until every face is white and you are looking at his exact logo. The light inside is Thrak.
   One WebGL2 pipeline: the scene is ray-marched (cube minus the corner, and the corner itself), then bloom, light shafts from
   the opening, a soft shoulder for the highlights and fine grain against banding. The last frames hand over to the flat logo. */
const ThrakIntro = (() => {
const { HOME, OUT, HEX, BODY, FIT } = ThrakLogo;
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), lerp = (a, b, k) => a + (b - a) * k;
const span = (t, a, b) => clamp((t - a) / (b - a)), smooth = k => k * k * (3 - 2 * k);
const inOut3 = k => k < .5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2, inOut2 = k => k < .5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2, out3 = k => 1 - (1 - k) ** 3;
const inOut5 = k => k < .5 ? 16 * k ** 5 : 1 - (-2 * k + 2) ** 5 / 2;

// World space: x right, y up, z toward the final camera. The cube is turned onto his logo's angle, so the last view is straight down -z.
const W = ([X, Y]) => [(X - FIT.cx) / FIT.k, -(Y - FIT.cy) / FIT.k];
const S = [1, -1, 1], Rw = [0, 1, 2].map(i => [0, 1, 2].map(j => FIT.M[i][j] * S[i] * S[j]));   // world = Rw * cube
// The notch's outline, with the corners that sit on the cube's outline pushed a little past it, so the cut never grazes an edge.
const home = [[878, 582], [926, 582], [972, 660], [1013, 732], [778, 832]].map(W), out = OUT.map(W), cen = P => [P.reduce((s, p) => s + p[0], 0) / P.length, P.reduce((s, p) => s + p[1], 0) / P.length];
// Where the corner ends up: the turn and shift that best lays the notch's shape onto the shard's.
const PIECE = (() => { const a = cen(home), b = cen(out); let sc = 0, ss = 0; home.forEach((p, i) => { const u = [p[0] - a[0], p[1] - a[1]], v = [out[i][0] - b[0], out[i][1] - b[1]]; sc += u[0] * v[0] + u[1] * v[1]; ss += u[0] * v[1] - u[1] * v[0]; }); return { c: a, d: [b[0] - a[0], b[1] - a[1]], rot: Math.atan2(ss, sc) }; })();
const SWEEP = (() => { const a = W([930, 640]), b = W([600, 1000]), v = [b[0] - a[0], b[1] - a[1], -.6], l = Math.hypot(...v); return v.map(x => x / l); })();
const NOTCH = (() => { const a = W([778, 832]), b = W([960, 620]), v = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(...v); return { a, d: v.map(x => x / l) }; })();
const HEXC = W([800, 802]), HEXH = (1009 - 595) / FIT.k;

const VS = `#version 300 es
in vec2 p; out vec2 uv; void main() { uv = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`;
const SCENE = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform vec2 res; uniform vec3 camP, camF, camR, camU; uniform float tanH;
uniform mat3 Rw; uniform vec2 poly[5], ppoly[5]; uniform float glide; uniform vec3 off;
uniform float seam, wall, front, edge, faint, red, haze, clear; uniform vec3 L0, D; uniform vec2 NA, ND; uniform float dark, fuse, spark;
float box(vec3 q) { vec3 d = abs(q) - 1.; return length(max(d, 0.)) + min(max(d.x, max(d.y, d.z)), 0.); }
float sdPolyV(vec2 p, vec2 poly[5]) {
  float d = dot(p - poly[0], p - poly[0]), s = 1.;
  for (int i = 0, j = 4; i < 5; j = i, i++) {
    vec2 e = poly[j] - poly[i], w = p - poly[i], b = w - e * clamp(dot(w, e) / dot(e, e), 0., 1.); d = min(d, dot(b, b));
    bvec3 c = bvec3(p.y >= poly[i].y, p.y < poly[j].y, e.x * w.y > e.y * w.x); if (all(c) || all(not(c))) s *= -1.;
  }
  return s * sqrt(d);
}
float sdPoly(vec2 p) { return sdPolyV(p, poly); }
vec3 toPiece(vec3 p) { return p - off; }
// The corner: the part of the cube inside the notch's outline, down to a depth. Straight on, the floor is right behind it.
const float ZCUT = -.75;
float cut(vec3 p) { return max(sdPoly(p.xy), ZCUT - p.z); }
float body(vec3 p) { return max(box(transpose(Rw) * p), -cut(p)); }
// The corner, as it leaves: closed, it is exactly the part of the cube it came from; out, it becomes his shard,
// a slab whose outline is the shard's, so the last frame is his logo straight on.
float piece(vec3 p) { vec3 f = toPiece(p); float slab = max(f.z - 1.15, -.75 - f.z);
  return max(mix(box(transpose(Rw) * f), slab, glide), max(sdPolyV(f.xy, ppoly), ZCUT - f.z)); }
void main() {
  vec2 s = (uv * 2. - 1.) * vec2(res.x / res.y, 1.) * tanH;
  vec3 rd = normalize(camF + s.x * camR + s.y * camU), ro = camP;
  float t = 0., hit = 0., which = 0.;
  // March up to the cube's bounding sphere first.
  float b = dot(ro, rd), c = dot(ro, ro) - 3.6, h = b * b - c;
  if (h > 0.) { t = max(0., -b - sqrt(h));
    for (int i = 0; i < 110; i++) { vec3 p = ro + rd * t; float a = body(p), q = piece(p), d = min(a, q);
      if (d < .35 * t * tanH / res.y + 1e-5) { /* half a pixel, wherever the camera is */ hit = 1.; which = a < q ? 0. : 1.; break; } t += d; if (t > -b + sqrt(h) + 2.) break; }
  }
  float alpha = 0.;
  vec3 col = (1. - clear) * vec3(.0235, .0235, .0275) + haze * vec3(.05, .046, .046) * smoothstep(1.25, 0., length((uv - vec2(.5, .58)) * vec2(res.x / res.y, 1.)));
  vec3 RED = vec3(.878, .106, .169), WHITE = vec3(.949, .949, .957), HOT = vec3(1., .965, .93);
  if (hit > .5) {
    vec3 p = ro + rd * t; alpha = 1.;
    if (which < .5) {
      float inside = box(transpose(Rw) * p), dp = abs(sdPoly(p.xy));
      if (abs(cut(p)) < abs(inside)) {   // nearer the cut than the cube's outside: a wall of the notch
        // The cut walls: the light inside. It stays blown out until a hard edge of dark closes the opening from the
        // inside corner outward, so the notch goes from pure light to pure black with nothing in between.
        float k = dot(p.xy - NA, ND), shut = step(k, dark);
        col = mix(col + HOT * wall, col, shut) + HOT * 1.6 * exp(-pow((k - dark) / .02, 2.)) * step(.001, dark) * (1. - step(2.2, dark));
      }
      else {
        float d = dot(p - L0, D), lit = 1. - smoothstep(front - .05, front, d);   // a straight edge of light washing across the faces
        col = mix(vec3(0.), WHITE, lit) + HOT * edge * exp(-pow((d - front) / .035, 2.));
        // The lead-in: the seam lights like a fuse, from the inside corner outward, a hot spark at its head.
        float fk = length(p.xy - NA) / 1.7, fl = fuse < 0. ? 1. : smoothstep(fuse + .025, fuse - .025, fk) * (.42 + .35 * exp(-max(fuse - fk, 0.) * 6.));
        col += RED * seam * fl * (2.6 * exp(-dp / .0045) + .35 * exp(-dp / .07)) * (1. - lit);
        col += vec3(1., .55, .45) * spark * exp(-dp / .004) * exp(-pow((fk - fuse) / .012, 2.)) * 6. * (1. - lit);
        col -= vec3(faint) * 0.;
      }
    } else {
      vec3 f = toPiece(p); float inside = mix(box(transpose(Rw) * f), max(f.z - 1.15, -.75 - f.z), glide), dp = abs(sdPolyV(f.xy, ppoly));
      // Sealed, the corner is as black as the rest; out in the light it is his red.
      col = RED * red;   // one flat red, inside or out
      float fk = length(f.xy - NA) / 1.7, fl = fuse < 0. ? 1. : smoothstep(fuse + .025, fuse - .025, fk) * (.42 + .35 * exp(-max(fuse - fk, 0.) * 6.));
      col += RED * seam * fl * (2.4 * exp(-dp / .0045) + .3 * exp(-dp / .07));
      col += vec3(1., .55, .45) * spark * exp(-dp / .004) * exp(-pow((fk - fuse) / .012, 2.)) * 6.;
    }
  }
  o = vec4(col, alpha);
}`;
const BRIGHT = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D tex; uniform vec2 px;
void main() { vec3 c = vec3(0.); for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) c += max(texture(tex, uv + vec2(i, j) * px).rgb - 1., 0.); o = vec4(c / 9., 1.); }`;
const BLUR = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D tex; uniform vec2 dir;
void main() { float w[5] = float[](.2270, .1945, .1216, .0541, .0162); vec3 c = texture(tex, uv).rgb * w[0];
  for (int i = 1; i < 5; i++) { c += texture(tex, uv + dir * float(i)).rgb * w[i]; c += texture(tex, uv - dir * float(i)).rgb * w[i]; } o = vec4(c, 1.); }`;
const RAYS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D tex; uniform vec2 light; uniform float jit;
void main() { vec2 d = (light - uv) / 64.; vec2 q = uv + d * jit; vec3 c = vec3(0.); float w = 1.;
  for (int i = 0; i < 64; i++) { c += texture(tex, q).rgb * w; w *= .972; q += d; } o = vec4(c / 22., 1.); }`;
const FINAL = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D scene, bloomA, bloomB, rays; uniform float kBloom, kRays, grain, t, clear;
float hash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
vec3 shoulder(vec3 c) { vec3 k = .93 + .07 * (1. - exp(-(c - .93) / .07)); return mix(c, k, step(.93, c)); }
void main() {
  vec4 sc = texture(scene, uv); vec3 c = sc.rgb + kBloom * (texture(bloomA, uv).rgb * .5 + texture(bloomB, uv).rgb * .9) + kRays * texture(rays, uv).rgb;
  c = shoulder(c);
  c += (hash(gl_FragCoord.xy + fract(t) * 917.) - .5) * grain * (clear > .5 ? sc.a : 1.);
  // On the page the mark has no background of its own: what isn't cube is glow, as see-through as it is dark.
  float m = max(c.r, max(c.g, c.b)), a = max(sc.a, smoothstep(.02, .3, m));
  o = clear > .5 ? vec4(min(c, vec3(a)) * (sc.a > .5 ? 1. : smoothstep(.02, .3, m)), a) : vec4(c, 1.);
}`;

class Intro {
  constructor(box, { mode = 'intro', frame = .42, portrait = false } = {}) {
    this.mode = mode; this.frame = frame; this.portrait = portrait; this.q = 1; this.lean = [0, 0]; this.leanTo = [0, 0];
    this.box = box; if (getComputedStyle(box).position === 'static') box.style.position = 'relative';
    const mk = () => { const c = document.createElement('canvas'); c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block'; box.append(c); return c; };
    this.c = mk(); this.flat = mk(); this.fg = this.flat.getContext('2d');
    this.gl = this.c.getContext('webgl2', { antialias: false, alpha: mode === 'mark', premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
    this.ok = !!this.gl && !!this.gl.getExtension('EXT_color_buffer_float'); this.raf = 0;
    if (this.ok) this.setup();
    new ResizeObserver(() => this.size()).observe(box); this.size();
  }
  setup() {
    const gl = this.gl, sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const prog = fs => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i), name = a.name.replace(/\[0\]$/, ''); u[name] = gl.getUniformLocation(p, a.name); } return { p, u }; };
    this.P = { scene: prog(SCENE), bright: prog(BRIGHT), blur: prog(BLUR), rays: prog(RAYS), final: prog(FINAL) };
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }
  target(w, h) {
    const gl = this.gl, tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); return { tex, fb, w, h };
  }
  size() {
    const b = this.box.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, this.mode === 'intro' ? 1.25 : 1.5) * this.q; /* the full-screen film is ray-marched: keep phones smooth */ this.w = b.width; this.h = b.height; if (!this.w || !this.h) return;
    // The flat logo stays sharp at the screen's own density; only the ray-marched picture scales down.
    const sharp = Math.min(devicePixelRatio || 1, 2); this.flat.width = Math.round(this.w * sharp); this.flat.height = Math.round(this.h * sharp);
    if (this.T) for (const k in this.T) { this.gl.deleteTexture(this.T[k].tex); this.gl.deleteFramebuffer(this.T[k].fb); }
    this.c.width = Math.round(this.w * d); this.c.height = Math.round(this.h * d); this.d = sharp;
    if (this.ok) { const W = this.c.width, H = this.c.height, q = v => Math.max(1, Math.round(v));
      this.T = { scene: this.target(W, H), a: this.target(q(W / 4), q(H / 4)), a2: this.target(q(W / 4), q(H / 4)), b: this.target(q(W / 16), q(H / 16)), b2: this.target(q(W / 16), q(H / 16)), r: this.target(q(W / 4), q(H / 4)) }; }
    this.draw(this.time ?? 0);
  }

  // The film, as a function of time in seconds. Every value comes from here, so any frame can be drawn on its own.
  state(t) {
    if (t < 0) return this.lead(t);
    const cam = inOut3(span(t, 0, 4.75));             // one unbroken move, slow at both ends
    const slide = inOut3(span(t, 1.3, 3.4)), pour = smooth(span(t, 1.35, 2.5));
    const front = lerp(-.3, 3.6, inOut2(span(t, 2.3, 4.6)));
    const settle = smooth(span(t, 3.9, 4.75));
    // The corner slides straight out of the cube first, then glides to where the shard sits.
    const lift = Math.sin(Math.PI * slide) * .7, glide = inOut3(span(t, 1.7, 4.0));
    return {
      cam, seam: (.55 + .45 * smooth(span(t, 0, 1.0))) * (1 - smooth(span(t, 1.4, 2.4))) * (1 + .08 * Math.sin(t * 5.3)),
      wall: 3.2 * pour, dark: lerp(-.05, 2.4, inOut2(span(t, 3.45, 3.85))), haze: 1 - smooth(span(t, 3.0, 4.6)), red: smooth(span(t, 1.8, 3.0)), front, edge: 1.1 * smooth(span(t, 2.3, 2.7)) * (1 - settle), faint: 0,
      off: [0, 0, lift + .35 * slide * (1 - glide)], glide,
      bloom: .42 * (1 - settle), rays: 1.4 * pour * (1 - smooth(span(t, 3.4, 4.0))), grain: .012 * (1 - settle * .7), flat: smooth(span(t, 4.65, 4.9)),
    };
  }
  // The lead-in that goes with the boot sound (2.1 s before the film): dark, then both seams light like a fuse from the
  // inside corner, meet the edge, surge, and settle into the film's first frame.
  lead(t) {
    const s = this.state(0), tl = t + 2.1, u = (tl - .4) / 1.1, head = u < 0 ? -.2 : Math.pow(clamp(u), 1.9) * 1.06;
    const after = tl - 1.5, surge = after > 0 ? 1 + (1.15 * Math.exp(-after * 60 / 7) - .38 * Math.exp(-((((after * 60) - 9) / 2.2) ** 2))) * (1 - smooth(clamp(after / .6))) : 1;
    const amb = smooth(clamp((tl - 1.0) / .83));
    return { ...s, seam: tl < .4 ? 0 : s.seam * surge, fuse: after > 0 ? -1 : head, spark: u >= 0 && u < 1.05 ? clamp((1.05 - u) / .07) * Math.min(1, (tl - .4) * 15) : 0, haze: s.haze * amb };
  }
  // The hover, on the page: the shard slides home and he goes dark, only the red seam left, leaning toward you.
  // Then the corner slides out again and the light floods back.
  markState(t) {
    const shut = inOut3(span(t, 0, .42)), open = inOut3(span(t, 1.0, 1.75)), glide = (1 - shut) + open * 1, g = clamp(glide);
    const dark = shut * (1 - smooth(span(t, 1.15, 1.9)));
    const pour = smooth(span(t, 1.0, 1.25)), close = lerp(-.05, 2.4, inOut2(span(t, 1.55, 1.85)));
    return {
      cam: 1, seam: smooth(span(t, .25, .5)) * (1 - smooth(span(t, 1.0, 1.3))) * (1 + .1 * Math.sin(t * 9)),
      wall: t < .9 ? 0 : 3 * pour, dark: t < .9 ? 9 : close, haze: 0, red: 1 - dark, front: lerp(3.6, -.3, dark), edge: .9 * Math.max(smooth(span(t, .05, .2)) * (1 - smooth(span(t, .35, .5))), smooth(span(t, 1.2, 1.35)) * (1 - smooth(span(t, 1.7, 1.9)))),
      faint: 0, off: [0, 0, Math.sin(Math.PI * open) * .5 + Math.sin(Math.PI * shut) * .25 * (t < .5 ? 1 : 0)], glide: g,
      bloom: .5 * pour * (1 - smooth(span(t, 1.6, 2.1))), rays: .9 * pour * (1 - smooth(span(t, 1.5, 1.95))), grain: 0, flat: t <= 0 || t >= 2.1 ? 1 : 0,
    };
  }
  /** Hover: plays once; the lean follows `to` (-1..1 each way) while it plays. */
  poke() {
    if (still || this.raf || !this.ok) return; const t0 = performance.now();
    const tick = () => { const t = (performance.now() - t0) / 1000; this.lean = this.lean.map((v, i) => v + ((t < 1.2 ? this.leanTo[i] : 0) * .35 - v) * .12);
      this.draw(Math.min(t, 2.1)); if (t < 2.1) this.raf = requestAnimationFrame(tick); else { this.raf = 0; this.lean = [0, 0]; this.draw(0); } };
    this.raf = requestAnimationFrame(tick);
  }
  camera(u) {
    // From right up against the seam, low and to the side, back to straight on and far away (narrow lens, so it lands flat).
    const n = (v => { const l = Math.hypot(...v); return v.map(x => x / l); });
    const seamPt = [...W([905, 690]), 1.05], C0 = seamPt, C1 = [HEXC[0], HEXC[1], 0];
    const d0 = n([.42, .46, .8]), d1 = [0, 0, 1];
    // Direction: a smooth arc from d0 to d1. Distance and lens: exponential, so the pull back feels even all the way.
    const ang = Math.acos(clamp(d0[0] * d1[0] + d0[1] * d1[1] + d0[2] * d1[2], -1, 1)), a = u * ang, sa = Math.sin(ang);
    const dir = d0.map((v, i) => (Math.sin(ang - a) * v + Math.sin(a) * d1[i]) / sa);
    const fov0 = 32, fov1 = 2.6, fov = Math.exp(lerp(Math.log(fov0), Math.log(fov1), u)), tanH = Math.tan(fov * Math.PI / 360);
    // The end: the hexagon fills 42% of the frame height.
    const dist1 = HEXH / this.frame / 2 / Math.tan(fov1 * Math.PI / 360), dist0 = this.portrait ? 3.6 : 2.5, dist = Math.exp(lerp(Math.log(dist0), Math.log(dist1), u));
    const k = smooth(clamp(u * 1.15)), tgt = C0.map((v, i) => lerp(v, C1[i], k));
    // The mark leans toward the pointer: the camera swings a little around him.
    const [lx, ly] = this.lean; if (lx || ly) { const q = n([dir[0] + lx * .5, dir[1] + ly * .5, dir[2]]); dir.splice(0, 3, ...q); }
    const P = tgt.map((v, i) => v + dir[i] * dist), F = dir.map(v => -v);
    let up = [0, 1, 0]; const R = n([F[1] * up[2] - F[2] * up[1], F[2] * up[0] - F[0] * up[2], F[0] * up[1] - F[1] * up[0]]);
    // A slow roll at the start that unwinds to level.
    const roll = (1 - smooth(u)) * -.22, U0 = [R[1] * F[2] - R[2] * F[1], R[2] * F[0] - R[0] * F[2], R[0] * F[1] - R[1] * F[0]];
    const Rr = R.map((v, i) => Math.cos(roll) * v + Math.sin(roll) * U0[i]), Ur = U0.map((v, i) => Math.cos(roll) * v - Math.sin(roll) * R[i]);
    return { P, F, R: Rr, U: Ur, tanH, dist, fov };
  }
  project(cam, p) { const v = p.map((x, i) => x - cam.P[i]), z = v[0] * cam.F[0] + v[1] * cam.F[1] + v[2] * cam.F[2], x = v[0] * cam.R[0] + v[1] * cam.R[1] + v[2] * cam.R[2], y = v[0] * cam.U[0] + v[1] * cam.U[1] + v[2] * cam.U[2]; return [x / z / cam.tanH / (this.w / this.h) * .5 + .5, y / z / cam.tanH * .5 + .5]; }

  draw(t) {
    this.time = t; if (!this.w) return;
    const s = this.mode === 'mark' ? this.markState(t) : this.state(t), cam = this.camera(s.cam);
    this.c.style.visibility = s.flat < 1 ? 'visible' : 'hidden';
    if (this.ok && s.flat < 1) this.render(t, s, cam); else if (this.ok) { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.c.width, this.c.height); gl.clearColor(.0235, .0235, .0275, 1); gl.clear(gl.COLOR_BUFFER_BIT); }
    // The hand-over: his exact flat logo, laid over the last frames where the film already matches it.
    const g = this.fg, d = this.d; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, this.w, this.h);
    const a = this.ok ? s.flat : 1; if (a <= 0) return;
    const end = this.camera(1), c = this.project(end, [HEXC[0], HEXC[1], 0]), e = this.project(end, [HEXC[0] + 1, HEXC[1], 0]), ppw = (e[0] - c[0]) * this.w;   // pixels per world unit
    g.globalAlpha = a; if (!this.ok && this.mode === 'intro') { g.fillStyle = '#060607'; g.fillRect(0, 0, this.w, this.h); }
    g.translate(c[0] * this.w, (1 - c[1]) * this.h); g.scale(ppw / FIT.k, ppw / FIT.k); g.translate(-800, -802);
    const path = P => { g.beginPath(); P.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); };
    path(BODY); g.fillStyle = '#f2f2f4'; g.fill(); path(OUT); g.fillStyle = '#e01b2b'; g.fill(); g.globalAlpha = 1;
  }
  render(t, s, cam) {
    const gl = this.gl, P = this.P, T = this.T, use = (pr, tgt) => { gl.useProgram(pr.p); if (tgt) { gl.bindFramebuffer(gl.FRAMEBUFFER, tgt.fb); gl.viewport(0, 0, tgt.w, tgt.h); } else { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.c.width, this.c.height); } return pr.u; };
    const tex = (u, name, unit, t2) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t2.tex); gl.uniform1i(u[name], unit); }, quad = () => gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    let u = use(P.scene, T.scene);
    gl.uniform2f(u.res, T.scene.w, T.scene.h); gl.uniform3fv(u.camP, cam.P); gl.uniform3fv(u.camF, cam.F); gl.uniform3fv(u.camR, cam.R); gl.uniform3fv(u.camU, cam.U); gl.uniform1f(u.tanH, cam.tanH);
    gl.uniformMatrix3fv(u.Rw, false, [0, 1, 2].flatMap(j => [0, 1, 2].map(i => Rw[i][j])));
    gl.uniform2fv(u.poly, home.flat()); gl.uniform3fv(u.off, s.off); gl.uniform1f(u.glide, s.glide); gl.uniform2fv(u.ppoly, home.flatMap((p, i) => [lerp(p[0], out[i][0], s.glide), lerp(p[1], out[i][1], s.glide)]));
    gl.uniform1f(u.seam, s.seam); gl.uniform1f(u.wall, s.wall); gl.uniform1f(u.front, s.front); gl.uniform1f(u.edge, s.edge); gl.uniform1f(u.faint, s.faint); gl.uniform1f(u.red, s.red); gl.uniform1f(u.haze, s.haze); gl.uniform1f(u.clear, this.mode === 'mark' ? 1 : 0); gl.uniform1f(u.dark, s.dark); gl.uniform1f(u.fuse, s.fuse ?? -1); gl.uniform1f(u.spark, s.spark ?? 0); gl.uniform2fv(u.NA, NOTCH.a); gl.uniform2fv(u.ND, NOTCH.d);
    gl.uniform3fv(u.L0, [...W([930, 640]), 1.]); gl.uniform3fv(u.D, SWEEP); quad();
    u = use(P.bright, T.a); tex(u, 'tex', 0, T.scene); gl.uniform2f(u.px, 1 / T.scene.w, 1 / T.scene.h); quad();
    for (let i = 0; i < 2; i++) { u = use(P.blur, T.a2); tex(u, 'tex', 0, T.a); gl.uniform2f(u.dir, 1.6 / T.a.w, 0); quad(); u = use(P.blur, T.a); tex(u, 'tex', 0, T.a2); gl.uniform2f(u.dir, 0, 1.6 / T.a.h); quad(); }
    u = use(P.blur, T.b); tex(u, 'tex', 0, T.a); gl.uniform2f(u.dir, 0, 0); quad();
    for (let i = 0; i < 2; i++) { u = use(P.blur, T.b2); tex(u, 'tex', 0, T.b); gl.uniform2f(u.dir, 1.5 / T.b.w, 0); quad(); u = use(P.blur, T.b); tex(u, 'tex', 0, T.b2); gl.uniform2f(u.dir, 0, 1.5 / T.b.h); quad(); }
    const L = this.project(cam, [...cen(home), 0]);
    u = use(P.rays, T.r); tex(u, 'tex', 0, T.a); gl.uniform2fv(u.light, L); gl.uniform1f(u.jit, (t * 97.13) % 1); quad();
    u = use(P.final, null); tex(u, 'scene', 0, T.scene); tex(u, 'bloomA', 1, T.a); tex(u, 'bloomB', 2, T.b); tex(u, 'rays', 3, T.r);
    gl.uniform1f(u.kBloom, s.bloom); gl.uniform1f(u.kRays, s.rays); gl.uniform1f(u.grain, s.grain); gl.uniform1f(u.t, t); gl.uniform1f(u.clear, this.mode === 'mark' ? 1 : 0); quad();
  }
  stop() { cancelAnimationFrame(this.raf); this.raf = 0; this.draw(99); }
  /** Plays the film. With `clock` (seconds, e.g. a sound's currentTime minus the lead-in), the picture follows that clock exactly. */
  play(done, clock = null) {
    if (still) { this.draw(99); done?.(); return; }
    cancelAnimationFrame(this.raf); const t0 = performance.now(), END = 5.1;
    // On a slow phone, render fewer pixels rather than drop frames: if frames run long, step the resolution down.
    let last = performance.now(), slow = 0;
    const tick = () => { const now = performance.now(), dt = now - last; last = now; slow = dt > 34 ? slow + 1 : Math.max(0, slow - 1);
      if (slow > 8 && this.q > .45) { this.q *= .75; slow = 0; this.size(); }
      const t = clock ? clock() : (now - t0) / 1000; this.draw(Math.min(t, END)); if (t < END) this.raf = requestAnimationFrame(tick); else { this.raf = 0; done?.(); } };
    this.raf = requestAnimationFrame(tick);
  }
}
return { Intro };
})();
