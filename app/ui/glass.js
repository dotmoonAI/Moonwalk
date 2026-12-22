// Liquid glass. Two shapes, the listening moon and the edge of the screen, melted together in a shader.
import { MOON, loadSurface } from './moon.js';

const canvas = document.querySelector('#glass');
const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true, powerPreference: 'low-power' });

// The charge around the moon has a program of its own: only an update needs it, and every start would wait for it.
const glass = charge => `#version 300 es
${charge ? '#define CHARGE' : ''}
precision highp float; precision highp sampler2D;
out vec4 result;
uniform vec2 size; uniform float dpr, ra, rb, melt, edge, dark, light; uniform vec4 a, b; uniform sampler2D behind;
uniform vec3 wall;     // the edge of the screen it lives on: which way is in, and where
uniform vec4 orb;      // the listening moon: centre x, y, radius, how awake it is
uniform vec4 sound;    // seconds, loudness, turn of the moon, whether it is listening
#ifdef CHARGE
uniform vec4 ring;     // the charge around the moon: how full, how much of it is there, a bulge running round it, how far the bar is drawn into it
uniform vec2 mouth;    // from the moon to where the bar goes in
#endif

float box(vec2 p, vec4 e, float r) {
  vec2 h = (e.zw - e.xy) * .5; r = min(r, min(h.x, h.y));
  vec2 q = abs(p - (e.xy + e.zw) * .5) - h + r;
  return min(max(q.x, q.y), 0.) + length(max(q, 0.)) - r;
}
float blend(float x, float y, float k) { float h = max(k - abs(x - y), 0.) / k; return min(x, y) - h * h * k * .25; }
#ifdef CHARGE
vec2 hoop() { return vec2(orb.z + 12. * ring.y, 3.9 * ring.y); }   // its radius, and half its width
float charger(vec2 p) {
  vec2 v = p - orb.xy, h = hoop(); float r = length(v);
  float far = acos(clamp(dot(v / max(r, .01), mouth), -1., 1.)) / 3.14159265, off = (far - ring.z * 1.1) * 5.;
  return abs(r - h.x) - h.y - 3.2 * sin(3.14159265 * clamp(ring.z, 0., 1.)) * exp(-off * off);
}
// The bar. On its way into the ring it narrows like water going down a drain.
float bar(vec2 p) {
  if (min(a.z - a.x, a.w - a.y) < 1.) return 1e4;
  if (ring.w < .01) return box(p, a, ra);
  vec2 c = orb.xy + mouth * hoop().x, across = vec2(-mouth.y, mouth.x);
  float v = dot(p - c, mouth), k = mix(1., mix(.05, 1., pow(clamp((v + 5.) / 125., 0., 1.), 1.7)), ring.w);
  float one = dot(a.xy - c, mouth), two = dot(a.zw - c, mouth);
  return -blend(-box(c + mouth * v + across * dot(p - c, across) / k, a, ra) * k, -max(min(one, two) - v, v - max(one, two)), 1. + 26. * ring.w * clamp(abs(one - two) / 50., 0., 1.));
}
#else
float bar(vec2 p) { return box(p, a, ra); }
#endif
float shapes(vec2 p) {
  float d = bar(p);
  if (b.z - b.x > 1.) d = blend(d, box(p, b, rb), melt);
#ifdef CHARGE
  if (ring.y > .01) d = blend(d, charger(p), mix(5., 20., ring.w));
#endif
  return d;
}
float field(vec2 p) { float d = shapes(p); return edge > .01 ? blend(d, dot(p, wall.xy) + wall.z + 2. + (1. - edge) * 26., 22. * edge) : d; }

${MOON}
// Sound, drawn as lines behind the moon.
float lines(vec2 p, float loud) {
  float gap = 8.5, x = (p.x - orb.x) / 150., y = (p.y - orb.y) / gap, env = exp(-x * x * 5.5), bright = 0.;
  for (float j = -2.; j <= 2.; j++) {
    float n = floor(y) + j + .5; if (abs(n) > 6.) continue;
    float t = sound.x, a = loud * env * (1. - n * n / 46.) * 1.5;
    float w = a * (sin(x * 9. + t * 2.1 + n * .55) * .55 + sin(x * 17. - t * 2.9 + n * .9) * .34 + sin(x * 31. + t * 4.1 - n * 1.3) * .17);
    float slope = a * (cos(x * 9. + t * 2.1 + n * .55) * 4.95 + cos(x * 17. - t * 2.9 + n * .9) * 5.8 + cos(x * 31. + t * 4.1 - n * 1.3) * 5.3) * gap / 150.;
    bright = max(bright, smoothstep(1.1, .1, abs(y - n - w) * gap / sqrt(1. + slope * slope)) * (1. - abs(n) / 6.6));
  }
  return bright * exp(-x * x * 5.);
}
#ifdef CHARGE
// How far it is: a white line round the ring, brighter towards its end, with a gleam running along it.
vec4 charged(vec4 under, vec2 p) {
  if (ring.y < .01 || ring.x < .002) return under;
  vec2 v = p - orb.xy, h = hoop(); float turn = fract(atan(v.x, -v.y) / 6.2831853), end = ring.x * 6.2831853, along = turn <= ring.x ? turn / ring.x : step(turn - ring.x, 1. - turn);
  float d = (turn <= ring.x || ring.x > .998 ? abs(length(v) - h.x) : min(length(v + vec2(0., h.x)), length(v - h.x * vec2(sin(end), -cos(end))))) - h.y * .6;
  float on = sat(.5 - d * dpr), gleam = along - fract(sound.x * .45) * 1.5 + .25;
  float ink = min(1., mix(mix(.72, 1., smoothstep(.8, 1., ring.x)), 1., along) + .35 * exp(-gleam * gleam * 60.)), glow = .34 * exp(-max(d - 1.6, 0.) / 5.) * smoothstep(.9, 2.6, d) * sat(ring.y);
  return vec4(mix(under.rgb, vec3(ink), on) + glow * (1. - under.rgb), mix(under.a, 1., on) + glow * (1. - under.a));
}
#else
vec4 charged(vec4 under, vec2 p) { return under; }
#endif
// What floats over whatever is there: the moon alone, and a soft shadow so it stands out on white.
vec4 over(vec4 under, vec2 p) {
  if (orb.z < 1.) return under;
  vec2 v = p - orb.xy; float R = orb.z;
  float shade = .42 * smoothstep(R * 1.5, R * .7, length(v - vec2(0., R * .16)));
  under = vec4(under.rgb * (1. - shade), under.a + shade * (1. - under.a));
  vec4 m = moon(v, R, orb.w, sound.z, dpr);
  return charged(vec4(under.rgb * (1. - m.a) + m.rgb, under.a * (1. - m.a) + m.a), p);
}
vec4 air(vec2 p, float shadow) {
  float hum = orb.z > 1. ? lines(p, sound.y) * sm(.5, 1., orb.w) * (.16 + .7 * sound.y) * sound.w : 0.;
  return over(vec4(vec3(hum), hum + shadow * (1. - hum)), p);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, size.y * dpr - gl_FragCoord.y) / dpr;
  float d = field(p);
  float inside = clamp(.5 - d * dpr, 0., 1.);
  float shadow = .34 * exp(-max(shapes(p - vec2(0., 7.)), 0.) / 13.) * (1. - inside);
  if (inside <= 0.) {
    result = air(p, shadow);
    return;
  }

  vec2 n = vec2(field(p + vec2(.7, 0.)) - field(p - vec2(.7, 0.)), field(p + vec2(0., .7)) - field(p - vec2(0., .7)));
  n = length(n) > .001 ? normalize(n) : vec2(0.);
  float rim = clamp(1. + d / 20., 0., 1.);
  vec2 bent = p - n * rim * rim * rim * 26.;                 // light bends near the edge

  vec3 back = vec3(.03);
  if (light > .5) {
    back = texture(behind, bent / size).rgb;               // already frosted, see frost()
    back = mix(vec3(dot(back, vec3(.3, .59, .11))), back, .82); // a touch calmer than what is behind it
  }
  float bright = dot(back, vec3(.3, .59, .11));               // go darker over white, so text always reads
  vec3 color = mix(back, vec3(.045, .045, .055), light > .5 ? min(.96, dark + bright * .28) : max(dark, .93));
  float shine = pow(clamp(1. + d / 2.2, 0., 1.), 2.);
  float facing = dot(n, normalize(vec2(-.5, -.85)));
  color += shine * (.10 + .50 * pow(abs(facing), 3.)) * (1. - edge * .75);
  color += pow(rim, 5.) * .07 * max(facing, 0.);
  color += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 160.; // hides banding
  result = over(vec4(clamp(color, 0., 1.) * inside, inside + shadow), p);
}`;

// Frosts the picture once when it arrives, one direction at a time, so every frame after that is cheap.
const FROST = `#version 300 es
precision highp float; precision highp sampler2D;
out vec4 result;
uniform vec2 size, along; uniform sampler2D picture; uniform float swap;
void main() {
  vec4 sum = vec4(0.); float total = 0.;
  for (int i = -12; i <= 12; i++) {
    float weight = exp(-float(i * i) / 50.);
    sum += texture(picture, (gl_FragCoord.xy + along * float(i)) / size) * weight;
    total += weight;
  }
  sum /= total;
  result = vec4(swap > .5 ? sum.bgr : sum.rgb, 1.);
}`;

function build(fragment, names) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, '#version 300 es\nin vec2 v; void main() { gl_Position = vec4(v, 0., 1.); }'], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.bindAttribLocation(program, 0, 'v');
  gl.linkProgram(program);
  return { program, ...Object.fromEntries(names.map(n => [n, gl.getUniformLocation(program, n)])) };
}
function texture() {
  const made = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, made);
  for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, wrap, gl.CLAMP_TO_EDGE);
  for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR);
  return made;
}

const NAMES = ['size', 'dpr', 'ra', 'rb', 'melt', 'edge', 'dark', 'light', 'a', 'b', 'orb', 'sound', 'surface', 'wall'];
let plain, charger, frosting, picture, halfway, surface;
if (gl) {
  plain = build(glass(false), NAMES);
  frosting = build(FROST, ['size', 'along', 'swap']);
  [picture, halfway, surface] = [texture(), texture(), gl.createFramebuffer()];
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
}

export async function loadMoon() {
  if (gl) await loadSurface(gl, await (await fetch('moon.webp')).blob(), 1);
}

function frost(w, h) {
  gl.bindTexture(gl.TEXTURE_2D, halfway);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.useProgram(frosting.program);
  gl.disable(gl.SCISSOR_TEST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, surface);
  gl.viewport(0, 0, w, h);
  gl.uniform2f(frosting.size, w, h);
  for (const [from, to, x, y, swap] of [[picture, halfway, 1, 0, 1], [halfway, picture, 0, 1, 0]]) {
    gl.bindTexture(gl.TEXTURE_2D, from);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, to, 0);
    gl.uniform2f(frosting.along, x, y);
    gl.uniform1f(frosting.swap, swap);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}

let hasLight = 0, drawn = null;
let dpr = 1, detail = 1;

/** What is behind the window: two little-endian sizes, then BGRA. `null` means dark glass. */
export function setBehind(buffer) {
  if (!gl) return;
  hasLight = buffer ? 1 : 0;
  if (!buffer) return;
  const [w, h] = new Uint32Array(buffer, 0, 2);
  gl.bindTexture(gl.TEXTURE_2D, picture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(buffer, 8));
  frost(w, h);
}

/** For a computer that draws this without a graphics card: the same glass, from fewer dots. */
export function lighter() { detail = .6; resize(); }

export function resize() {
  dpr = Math.min(devicePixelRatio, 2) * detail;
  const [w, h] = [Math.round(innerWidth * dpr), Math.round(innerHeight * dpr)];
  if (canvas.width !== w || canvas.height !== h) { [canvas.width, canvas.height] = [w, h]; drawn = null; }
}

/** Gets the charge ready, so it doesn't stutter once it is needed. */
export function readyCharge() { if (gl) charger ||= build(glass(true), [...NAMES, 'ring', 'mouth']); }

export function draw({ a, b, ra, rb, melt, edge, wall, dark, orb, sound, ring, mouth }) {
  if (!gl) return;
  const show = b[2] - b[0] > 1;
  const parts = [a];
  if (show) parts.push(b);
  if (orb[2] > 1) parts.push([orb[0] - orb[2] - 90, orb[1] - orb[2], orb[0] + orb[2] + 90, orb[1] + orb[2]]);
  const far = (i, pick) => pick(...parts.map(e => e[i]));
  const area = [far(0, Math.min) - 70, far(1, Math.min) - 60, far(2, Math.max) + 70, far(3, Math.max) + 80];
  // Only touch pixels that change: this frame's shapes and the last frame's.
  const all = drawn ? [Math.min(area[0], drawn[0]), Math.min(area[1], drawn[1]), Math.max(area[2], drawn[2]), Math.max(area[3], drawn[3])] : [0, 0, innerWidth, innerHeight];
  const cut = ([l, t, r, bottom]) => gl.scissor(Math.floor(l * dpr), Math.floor(canvas.height - bottom * dpr), Math.ceil((r - l) * dpr), Math.ceil((bottom - t) * dpr));
  drawn = area;
  const charging = ring[1] > .01 || ring[3] > .01;
  if (charging) readyCharge();
  const at = charging ? charger : plain;
  gl.useProgram(at.program);
  gl.bindTexture(gl.TEXTURE_2D, picture);
  gl.enable(gl.SCISSOR_TEST);
  gl.viewport(0, 0, canvas.width, canvas.height);
  cut(all);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  cut(area);
  gl.uniform2f(at.size, canvas.width / dpr, canvas.height / dpr);
  gl.uniform1f(at.dpr, dpr);
  gl.uniform4fv(at.a, a); gl.uniform4fv(at.b, show ? b : [0, 0, 0, 0]);
  gl.uniform1f(at.ra, ra); gl.uniform1f(at.rb, rb);
  gl.uniform1f(at.melt, melt); gl.uniform1f(at.edge, edge); gl.uniform1f(at.dark, dark);
  gl.uniform1f(at.light, hasLight);
  gl.uniform3fv(at.wall, wall); gl.uniform4fv(at.orb, orb); gl.uniform4fv(at.sound, sound); gl.uniform1i(at.surface, 1);
  if (charging) { gl.uniform4fv(at.ring, ring); gl.uniform2fv(at.mouth, mouth); }
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}
