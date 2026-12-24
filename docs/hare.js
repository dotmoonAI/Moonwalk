/* The hare. It has a spine, legs that fold and ears that come late, and every drawing of it is made from those. */
const Hare = (() => {
  const RAD = Math.PI / 180, mix = (a, b, k) => a + (b - a) * k, KEYS = ['long', 'bend', 'pitch', 'head', 'ears', 'curl', 'h1', 'h2', 'h3', 'f1', 'f2', 'f3'];
  // long, bend: the spine. pitch: the whole body. Then the head, the ears, how the ears curl, and the angle of each bone: 0 is ahead, 90 is down, 180 is behind.
  const P = {
    crouch: [80, 32, 3, 2, 208, 14, 48, 134, 2, 62, 114, 6],
    push: [118, 4, -34, 14, 186, -14, 122, 150, 118, 84, 168, 200],
    fly: [130, -7, -12, 8, 190, -10, 158, 170, 184, 34, 12, 2],
    float: [122, 2, 0, 4, 200, 12, 148, 182, 200, 52, 40, 22],
    tuck: [98, 22, 8, 0, 222, 26, 54, 146, 74, 96, 150, 170],
    reach: [112, 8, 24, -14, 232, 24, 82, 142, 112, 52, 44, 30],
    land: [94, 18, 20, -20, 236, 30, 58, 128, 92, 86, 92, 8],
    gather: [78, 34, 2, -4, 210, 18, 14, 146, 18, 104, 128, 150],
  };
  /** A soft line through the points, thick as each one says: the outline of one part. */
  function tube(points) {
    const L = [], Q = [], n = points.length, at = i => points[Math.max(0, Math.min(n - 1, i))], cr = (a, b, c, d, t) => .5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3), S = [];
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < 9; j++) S.push([0, 1, 2].map(k => cr(at(i - 1)[k], at(i)[k], at(i + 1)[k], at(i + 2)[k], j / 9))); S.push(points[n - 1]);
    S.forEach((p, i) => { const a = S[Math.max(0, i - 1)], b = S[Math.min(S.length - 1, i + 1)], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, x = -(b[1] - a[1]) / d, y = (b[0] - a[0]) / d, r = Math.max(.6, p[2]); L.push([p[0] + x * r, p[1] + y * r]); Q.push([p[0] - x * r, p[1] - y * r]); });
    const cap = (p, q, way) => { const a = Math.atan2(q[1] - p[1], q[0] - p[0]), r = Math.max(.6, p[2]), out = []; for (let i = 1; i < 9; i++) { const t = a + way * (Math.PI / 2 - Math.PI * i / 9); out.push([p[0] + Math.cos(t) * r, p[1] + Math.sin(t) * r]); } return out; }, z = S.length;
    const end = cap(S[z - 1], [2 * S[z - 1][0] - S[z - 2][0], 2 * S[z - 1][1] - S[z - 2][1]], 1), start = cap(S[0], [2 * S[0][0] - S[1][0], 2 * S[0][1] - S[1][1]], 1); return [...L, ...end, ...Q.reverse(), ...start];
  }
  const go = (p, a, l) => [p[0] + Math.cos(a * RAD) * l, p[1] + Math.sin(a * RAD) * l], joint = (p, r) => [p[0], p[1], r];
  /** The parts of one drawing, standing on 0. `other` is the pose of the legs on the far side. */
  function parts(v, other = v) {
    const [long, bend, pitch, head, ears, curl] = v, hip = [-long / 2, 0], chest = [long / 2, 4], top = [0, -bend], out = [], far = 7;
    const leg = (w, back, d) => { const s = back ? go([hip[0] + 4 + d, hip[1] + 6], w[6], 18) : [chest[0] - 6 + d, chest[1] + 10]; if (back) { const o = [hip[0] + 4 + d, hip[1] + 2], knee = go(o, w[6], 50), heel = go(knee, w[7], 52), toe = go(heel, w[8], 42); out.push(tube([joint(o, 27), joint(go(o, w[6], 24), 22), joint(knee, 12.6)]), tube([joint(knee, 12.5), joint(go(knee, w[7], 24), 9), joint(heel, 5.4)]), tube([joint(heel, 5.6), joint(go(heel, w[8], 20), 6), joint(toe, 4.4)])); } else { const elbow = go(s, w[9], 36), wrist = go(elbow, w[10], 40), toe = go(wrist, w[11], 15); out.push(tube([joint(s, 17), joint(go(s, w[9], 18), 12), joint(elbow, 8)]), tube([joint(elbow, 7.6), joint(go(elbow, w[10], 20), 5.6), joint(wrist, 4.6)]), tube([joint(wrist, 4.8), joint(toe, 4)])); } };
    leg(other, true, far); leg(other, false, far); leg(v, true, 0); leg(v, false, 0);
    const neck = go(chest, head - 48, 30), skull = go(neck, head - 40, 17), nose = go(skull, head + 20, 32);
    out.push(tube([[hip[0] - 9, hip[1] + 3, 23], [hip[0] + 2, hip[1], 28], [hip[0] * .4 + top[0], top[1] * .75, 26], [chest[0] * .45, top[1] * .7 + 3, 23], [chest[0], chest[1], 22]]), tube([[chest[0] - 12, chest[1] - 2, 20], [chest[0] + 6, chest[1] - 7, 17.5], [neck[0], neck[1], 13], [skull[0], skull[1], 12.5]]), tube([[skull[0] - 4, skull[1], 14.5], [skull[0] + 6, skull[1] + 1, 15], [(skull[0] + nose[0]) / 2 + 3, (skull[1] + nose[1]) / 2, 11.5], [nose[0], nose[1], 6.5]]));
    for (const [d, l] of [[-15, 60], [6, 66]]) { const o = [skull[0] - 6, skull[1] - 9], a = go(o, ears + d, l * .3), b = go(a, ears + d + curl * .6, l * .38), c = go(b, ears + d + curl * 1.5, l * .32); out.push(tube([joint(o, 4), joint(a, 7.6), joint(b, 7), joint(c, 1.2)])); }
    const tail = [hip[0] - 32, hip[1] - 8 - bend * .15]; out.push(tube([[hip[0] - 22, hip[1] - 3, 9], [tail[0], tail[1], 9.5], [tail[0] - 7, tail[1] - 7, 5]]));
    const c = Math.cos(pitch * RAD), s = Math.sin(pitch * RAD), turned = out.map(p => p.map(([x, y]) => [x * c - y * s, x * s + y * c])), low = Math.max(...turned.flat().map(p => p[1])); return { parts: turned, low };
  }
  /** Between two poses, along a list of [when, pose, …]. */
  function at(keys, t) {
    let i = keys.findIndex(k => k[0] > t); if (i < 0) i = keys.length; i = Math.max(1, Math.min(keys.length - 1, i)); const g = j => keys[Math.max(0, Math.min(keys.length - 1, j))], a = g(i - 1), b = g(i), k = Math.max(0, Math.min(1, (t - a[0]) / (b[0] - a[0]))), A = P[g(i - 2)[1]], B = P[a[1]], C = P[b[1]], D = P[g(i + 1)[1]];
    return B.map((v, j) => { const m = (C[j] - A[j]) * .32, q = (D[j] - v) * .32, k2 = k * k, k3 = k2 * k; return v * (2 * k3 - 3 * k2 + 1) + m * (k3 - 2 * k2 + k) + C[j] * (3 * k2 - 2 * k3) + q * (k3 - k2); });
  }
  /** The whole scene, 24 drawings a second: a hop in, a crouch, the leap, a landing, a hop out. x goes from -1 to 1 along the horizon, up from 0 to 1. */
  const RUN = [[-3, 'push'], [0, 'fly'], [4, 'reach'], [7, 'land'], [10, 'gather'], [13, 'crouch'], [16, 'crouch'], [18.5, 'push'], [22, 'fly'], [28, 'float'], [35, 'tuck'], [40, 'reach'], [43, 'land'], [45.5, 'crouch'], [48.5, 'push'], [51.5, 'fly'], [56, 'reach'], [59, 'land']], LONG = 58;
  const drawn = [];
  function drawing(n, from = .94, small = .16) {
    const key = n + from * 1000, had = drawn[key]; if (had) return had; const HOPS = [[-3, 7, -from - .62, -from - .1, small], [18.5, 43, -from, from, 1], [48.5, 59, from + .07, from + .62, small]], low = t => parts(at(RUN, t)).low;
    let x, up = 0, lift = 0, slope = 0; const hop = HOPS.find(h => n >= h[0] && n <= h[1]);
    if (hop) { const k = (n - hop[0]) / (hop[1] - hop[0]), q = hop[4] === 1 ? 2.7 : 2, e = 2 * k - 1; x = mix(hop[2], hop[3], k); up = hop[4] * (1 - Math.abs(e) ** q); slope = Math.sign(e) * Math.abs(e) ** (q - 1) * (hop[4] === 1 ? 30 : 7); lift = mix(low(hop[0]), low(hop[1]), k); }
    else { const i = HOPS.findIndex(h => h[0] > n), a = HOPS[i - 1], b = HOPS[i], k = (n - a[1]) / (b[0] - a[1]); x = mix(a[3], b[2], 1 - (1 - k) ** 2); }
    const v = at(RUN, n).slice(), late = at(RUN, n - 1.6), ears = at(RUN, n - 2.2); v[4] = ears[4]; v[5] = ears[5]; const far = v.map((o, i) => i > 5 ? late[i] : o); v[2] += slope; far[2] += slope; const d = parts(v, far); return drawn[key] = { x, up, foot: hop ? lift : d.low, parts: d.parts };
  }
  return { P, parts, at, drawing, LONG };
})();
