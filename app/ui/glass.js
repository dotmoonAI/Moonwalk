// Liquid glass. Two shapes and the top edge of the screen, melted together in a shader.
const canvas = document.querySelector('#glass');
const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true, powerPreference: 'low-power' });

const FRAGMENT = `
precision highp float;
uniform vec2 size; uniform float dpr, ra, rb, melt, edge, dark, light; uniform vec4 a, b; uniform sampler2D behind;

float box(vec2 p, vec4 e, float r) {
  vec2 h = (e.zw - e.xy) * .5; r = min(r, min(h.x, h.y));
  vec2 q = abs(p - (e.xy + e.zw) * .5) - h + r;
  return min(max(q.x, q.y), 0.) + length(max(q, 0.)) - r;
}
float blend(float x, float y, float k) { float h = max(k - abs(x - y), 0.) / k; return min(x, y) - h * h * k * .25; }
float shapes(vec2 p) {
  float d = box(p, a, ra);
  if (b.z - b.x > 1.) d = blend(d, box(p, b, rb), melt);
  return d;
}
float field(vec2 p) { float d = shapes(p); return edge > .01 ? blend(d, p.y + 2. + (1. - edge) * 26., 22. * edge) : d; }

void main() {
  vec2 p = vec2(gl_FragCoord.x, size.y * dpr - gl_FragCoord.y) / dpr;
  float d = field(p);
  float inside = clamp(.5 - d * dpr, 0., 1.);
  float shadow = .34 * exp(-max(shapes(p - vec2(0., 7.)), 0.) / 13.) * (1. - inside);
  if (inside <= 0.) { gl_FragColor = vec4(0., 0., 0., shadow); return; }

  vec2 n = vec2(field(p + vec2(.7, 0.)) - field(p - vec2(.7, 0.)), field(p + vec2(0., .7)) - field(p - vec2(0., .7)));
  n = length(n) > .001 ? normalize(n) : vec2(0.);
  float rim = clamp(1. + d / 20., 0., 1.);
  vec2 bent = p - n * rim * rim * rim * 26.;                 // light bends near the edge

  vec3 back = vec3(.03);
  if (light > .5) {
    back = vec3(0.); float turn = 0.;
    for (int i = 0; i < 22; i++) {                           // soft blur, golden-angle spiral
      float far = sqrt((float(i) + .5) / 22.) * 17. * (1. - rim * .6);
      back += texture2D(behind, (bent + vec2(cos(turn), sin(turn)) * far) / size).bgr;
      turn += 2.39996;
    }
    back /= 22.;
    float grey = dot(back, vec3(.3, .59, .11));
    back = mix(vec3(grey), back, 1.35);
  }
  float bright = dot(back, vec3(.3, .59, .11));               // go darker over white, so text always reads
  vec3 color = mix(back, vec3(.018, .018, .024), light > .5 ? min(.96, dark + bright * .28) : max(dark, .93));
  float shine = pow(clamp(1. + d / 2.2, 0., 1.), 2.);
  float facing = dot(n, normalize(vec2(-.5, -.85)));
  color += shine * (.10 + .50 * pow(abs(facing), 3.)) * (1. - edge * .75);
  color += pow(rim, 5.) * .07 * max(facing, 0.);
  color += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 160.; // hides banding
  gl_FragColor = vec4(clamp(color, 0., 1.) * inside, inside + shadow);
}`;

const at = {};
if (gl) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, 'attribute vec2 v; void main() { gl_Position = vec4(v, 0., 1.); }'], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.bindAttribLocation(program, 0, 'v');
  gl.vertexAttribPointer(gl.getAttribLocation(program, 'v'), 2, gl.FLOAT, false, 0, 0);
  for (const name of ['size', 'dpr', 'ra', 'rb', 'melt', 'edge', 'dark', 'light', 'a', 'b']) at[name] = gl.getUniformLocation(program, name);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, wrap, gl.CLAMP_TO_EDGE);
  for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR);
  gl.enable(gl.SCISSOR_TEST);
}

let hasLight = 0;
let dpr = 1;

/** What is behind the window: two little-endian sizes, then BGRA. `null` means dark glass. */
export function setBehind(buffer) {
  if (!gl) return;
  hasLight = buffer ? 1 : 0;
  if (!buffer) return;
  const [w, h] = new Uint32Array(buffer, 0, 2);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(buffer, 8));
}

export function resize() {
  dpr = Math.min(devicePixelRatio, 2);
  const [w, h] = [Math.round(innerWidth * dpr), Math.round(innerHeight * dpr)];
  if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
}

let drawn = null;
export function draw({ a, b, ra, rb, melt, edge, dark }) {
  if (!gl) return;
  const show = b[2] - b[0] > 1;
  const area = [Math.min(a[0], show ? b[0] : a[0]) - 70, Math.min(a[1], show ? b[1] : a[1]) - 60, Math.max(a[2], show ? b[2] : a[2]) + 70, Math.max(a[3], show ? b[3] : a[3]) + 80];
  // Only touch pixels that change: this frame's shapes and the last frame's.
  const all = drawn ? [Math.min(area[0], drawn[0]), Math.min(area[1], drawn[1]), Math.max(area[2], drawn[2]), Math.max(area[3], drawn[3])] : [0, 0, innerWidth, innerHeight];
  const cut = ([l, t, r, bottom]) => gl.scissor(Math.floor(l * dpr), Math.floor(canvas.height - bottom * dpr), Math.ceil((r - l) * dpr), Math.ceil((bottom - t) * dpr));
  drawn = area;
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
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}
