// The website's moon, shared by the app's glass and the page that says you are signed in.
export const MOON = `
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
`;

/** Uploads the moon's surface: slope east, slope north and brightness, in one picture. */
export async function loadSurface(gl, file, unit) {
  const image = await createImageBitmap(file, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.activeTexture(gl.TEXTURE0);
}
