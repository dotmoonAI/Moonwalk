/* Thrak's world in Discover: a black hole. He learns by taking in more text than anyone could read, and nothing comes back out.
   Its disk of hot gas is bent up over its edge by its own gravity, streaked and turning, white at the edge and red further out.
   His name stands on it as a silhouette, and starts as noise that learns its letters one by one, the way he learned to talk. */
const ThrakWorld = (() => {
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), soft = k => { k = clamp(k); return k * k * (3 - 2 * k); };
const RED = '#e01b2b', INK = '#060607';
const SCRAMBLE = 'ABCDEFGHJKLMNOPQRSTUVWXYZ?#%&$@0123456789';

const GLASS = `#version 300 es
precision highp float;
out vec4 result; uniform vec2 at; uniform float dpr, high, R, tilt, wedge, spin, there, time; uniform vec3 sun;
float hash(vec2 p) { p = fract(p * vec2(127.1, 311.7)); p += dot(p, p + 34.5); return fract(p.x * p.y); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y); }
float fbm(vec2 p) { float s = 0., a = .5; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
// Hot gas, from dark red to white.
vec3 heat(float k) { k = clamp(k, 0., 1.6); return mix(mix(vec3(.05, .0, .01), vec3(.88, .06, .1), smoothstep(0., .35, k)), mix(vec3(1., .42, .18), vec3(1., .96, .9), smoothstep(.9, 1.5, k)), smoothstep(.35, .9, k)); }
void main() {
  vec2 v = (vec2(gl_FragCoord.x, high - gl_FragCoord.y) / dpr - at) / R; float c = cos(tilt), s = sin(tilt); v = vec2(c * v.x + s * v.y, -s * v.x + c * v.y); v.y = -v.y;
  float th = atan(v.x, v.y); if (abs(th) > wedge) { result = vec4(0.); return; }
  float r = length(v), px = 1. / (R * dpr);
  // Far away: a few stars.
  vec2 sp = gl_FragCoord.xy / dpr / 3.; vec2 cellp = floor(sp); float rs = fract(sin(dot(cellp, vec2(12.9898, 78.233))) * 43758.5453), star = step(.997, rs) * fract(rs * 91.7) * smoothstep(1.22, 1.5, r);
  vec3 col = vec3(.004, .004, .007) + vec3(star * .7);
  // The disk of gas around it, bent by its gravity over the top: thick and bright near the edge, streaked, turning. One side comes toward you and shines more.
  float dr = r - 1., flow = th * 9. - time * (.55 / (.15 + dr * 3.)) + spin, streak = fbm(vec2(flow, log(max(dr, 1e-3)) * 9.)), fine = fbm(vec2(flow * 2.4, dr * 38.));
  float body = exp(-dr / (.065 + .03 * sin(th * 2. + time * .2))) * (.55 + .7 * streak) * (.75 + .5 * fine), beam = 1. + .55 * sin(th + .9 + sun.x * .6);
  if (r > 1.) col += heat(body * beam * 1.05) * smoothstep(0., .004, dr) * (body * beam);
  // The photon ring: light that went round it once, a hairline at its edge.
  col += vec3(1., .9, .85) * exp(-pow((r - 1.004) / .0028, 2.)) * 1.4 * beam + vec3(1., .5, .4) * exp(-pow((r - 1.02) / .002, 2.)) * .25;
  // Inside: nothing comes back. Only the faintest glow just under the edge.
  if (r < 1.) col = vec3(.003) + vec3(.9, .1, .12) * exp(-(1. - r) * 90.) * .12 * beam;
  col = 1. - exp(-col * 1.4); col = pow(col, vec3(1. / 1.6));
  float a = clamp((r - 1.) / px + .5, 0., 1.);
  result = vec4(col * mix(1., there, 1.), 1.);
}`;

class Planet {
  constructor(canvas) {
    const gl = this.gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false }); this.canvas = canvas; if (!gl) return; const p = gl.createProgram();
    for (const [kind, code] of [[gl.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 p=vec2(gl_VertexID%2,gl_VertexID/2)*4.-1.;gl_Position=vec4(p,0.,1.);}'], [gl.FRAGMENT_SHADER, GLASS]]) { const s = gl.createShader(kind); gl.shaderSource(s, code); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.warn(gl.getShaderInfoLog(s)); gl.attachShader(p, s); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return; gl.useProgram(p); this.u = Object.fromEntries(['at', 'dpr', 'high', 'R', 'tilt', 'wedge', 'spin', 'there', 'time', 'sun'].map(n => [n, gl.getUniformLocation(p, n)])); this.ready = true; this.since = 0;
  }
  draw(W, H, x, y, R, tilt, half, spin, sun, clock) {
    if (!this.ready) return; const { gl, u, canvas } = this, d = Math.min(devicePixelRatio || 1, this.cap ?? (W > 760 ? 1.5 : 2)), w = Math.round(W * d), h = Math.round(H * d); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    this.since ||= clock; const n = Math.hypot(...sun); gl.viewport(0, 0, w, h); gl.uniform2f(u.at, x, y); gl.uniform1f(u.dpr, d); gl.uniform1f(u.high, h); gl.uniform1f(u.R, R); gl.uniform1f(u.tilt, tilt); gl.uniform1f(u.wedge, half); gl.uniform1f(u.spin, spin); gl.uniform1f(u.time, clock);
    gl.uniform1f(u.there, still ? 1 : soft((clock - this.since) / .7)); gl.uniform3f(u.sun, sun[0] / n, sun[1] / n, sun[2] / n); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  clear() { if (!this.ready) return; const { gl } = this; gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
}

/** What a letter of his name shows: noise at first, then it learns it. `i` is its place, `play` how long the world has been in front. */
function letter(char, i, play) {
  if (still || char === ' ' || play > 3) return char; const lock = .25 + i * .17; if (play >= lock) return char;
  return SCRAMBLE[Math.floor(Math.abs(Math.sin((i + 1) * 91.7 + Math.floor(play * 14) * 12.9898) * 43758.5453) % SCRAMBLE.length)];
}
/** The moment a letter learns itself, it jumps a little. */
const learnt = (i, play, dt) => !still && play - dt < .25 + i * .17 && play >= .25 + i * .17;

/** The live line under the button: where his training is right now. */
let asked = false;
function live(el, lang) {
  if (asked || !el) return; asked = true;
  const from = ['https://dotmoonai.github.io/Thrak/status.json', 'https://raw.githubusercontent.com/dotmoonAI/Thrak/main/status.json'];
  (async () => { for (const url of from) { try { const r = await fetch(url + '?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) continue; const d = await r.json(); if (!d.step) continue; el.querySelector('b span').textContent = d.step.toLocaleString(lang); el.querySelector('b').hidden = false; return; } catch { /* the next one */ } } })();
}

const UI = '#f2f2f4';
return { UI, Planet, letter, learnt, live, RED, INK };
})();
