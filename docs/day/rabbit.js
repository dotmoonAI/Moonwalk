/* A rabbit. It crouches, pushes, hangs in the air, lands on its front paws, brings its feet after them, and then it sits for a while.
   Feet that are on the ground stay where they are, and everything falls equally fast. */
const Rabbit = (() => {
  const RAD = Math.PI / 180, TAU = Math.PI * 2, mix = (a, b, k) => a + (b - a) * k, clamp = v => Math.min(1, Math.max(0, v)), soft = k => { k = clamp(k); return k * k * (3 - 2 * k); }, both = (a, b, k) => [mix(a[0], b[0], k), mix(a[1], b[1], k)], G = 2.7;
  const turn = ([x, y], a) => { const c = Math.cos(a * RAD), s = Math.sin(a * RAD); return [x * c - y * s, x * s + y * c]; }, plus = (a, b) => [a[0] + b[0], a[1] + b[1]], less = (a, b) => [a[0] - b[0], a[1] - b[1]];
  /** What a value is at k, on its way past some marks: [when, what]. */
  const keyed = (k, marks) => { let i = 0; while (i < marks.length - 2 && k > marks[i + 1][0]) i++; const [a, v] = marks[i], [b, w] = marks[i + 1], e = soft((k - a) / (b - a)); return Array.isArray(v) ? both(v, w, e) : mix(v, w, e); };
  const REST = [8, -37], TOE = [22, -5], PAW = [53, -4];
  return function (from) {
    let hop = null, sit = { at: from, n: 0, long: 1, does: '' }, n = 0, ears = [[-104, 0], [-116, 0]], was = null, now = null, frame = 0, down = null, eyes = 0, gaze = 0;
    /** to: where. up: how far over the higher of the two. */
    function jump(to, { up = 34, quick = false, big = false } = {}) { const a = sit.at, y0 = a.y + REST[1] - 25, y1 = to.y + REST[1] - 9, top = Math.min(y0 - 6, Math.min(a.y, to.y) + REST[1] - up), rise = Math.sqrt(2 * (y0 - top) / G), fall = Math.sqrt(2 * (y1 - top) / G), air = Math.max(6, Math.round(rise + fall)), g = G * ((rise + fall) / air) ** 2, vy = -Math.sqrt(2 * g * (y0 - top)), x0 = a.x + REST[0] + 42, vx = (to.x + REST[0] - 15 - x0) / air;
      hop = { a, b: to, ready: quick ? 4 : big ? 10 : 7, push: 3, air, y0, vy, g, x0, vx, deep: big ? 9 : quick ? 5 : 7, rises: Math.max(-58, Math.atan2(vy, vx) / RAD * .82), quick }; n = 0; }
    function shape() {
      let c, pitch, long, toe, foot, paw, nod = 0, root;
      if (hop) {
        const { a, b, ready, push, air, deep } = hop, A = [a.x, a.y], B = [b.x, b.y], out = [hop.x0, hop.y0], t = n - ready - push;
        if (n <= ready) { const k = soft(n / ready); root = A; c = plus(A, [REST[0] - 7 * k, REST[1] + deep * k]); pitch = mix(-8, -3, k); long = mix(1, .9, k); toe = plus(A, TOE); foot = 0; paw = plus(A, PAW); nod = 5 * k; }
        else if (t < 0) { const k = (n - ready) / push, e = k * k; root = A; c = both(plus(A, [REST[0] - 7, REST[1] + deep]), out, e); pitch = mix(-3, hop.rises, soft(k * 1.1)); long = mix(.9, 1.2, k); toe = plus(A, TOE); foot = 62 * k; paw = both(plus(A, PAW), plus(c, turn([44, 22], pitch)), soft(k)); }
        else if (t <= air) { const k = t / air; c = [hop.x0 + hop.vx * t, hop.y0 + hop.vy * t + hop.g * t * t / 2]; root = both(A, B, k); pitch = keyed(k, [[0, hop.rises], [.5, -4], [1, 19]]); long = keyed(k, [[0, 1.2], [.55, 1.12], [1, 1]]);
          // The feet trail behind for as long as it flies up, and come forward only to land.
          const left = less(plus(A, TOE), out); toe = plus(c, keyed(k, [[0, left], [.24, turn([-97, 27], pitch * .7)], [.52, turn([-90, 31], pitch * .6)], [.8, [-34, 47]], [1, [2, 40]]])); foot = keyed(k, [[0, 62], [.24, 148], [.52, 142], [.8, 74], [1, 22]]); paw = plus(c, keyed(k, [[0, turn([44, 22], hop.rises)], [.35, turn([40, 25], pitch)], [.62, [50, 24]], [1, less(plus(B, PAW), [B[0] + REST[0] - 15, B[1] + REST[1] - 9])]])); }
        else { const l = t - air, k = l / 9; root = B; c = plus(B, [REST[0] + keyed(l, [[0, -15], [4, 3], [9, 0]]), REST[1] + keyed(l, [[0, -9], [3.5, 7], [7, -1.5], [9, 0]])]); pitch = keyed(l, [[0, 19], [3, 8], [9, -8]]); long = keyed(l, [[0, 1], [3.5, .88], [9, 1]]); toe = l < 3 ? both(plus(plus(B, [REST[0] - 15, REST[1] - 9]), [2, 40]), plus(B, TOE), soft(l / 3)) : plus(B, TOE); if (l < 3) toe[1] -= Math.sin(l / 3 * Math.PI) * 5; foot = mix(22, 0, soft(l / 3)); paw = plus(B, PAW); nod = keyed(l, [[0, 0], [4, 9], [9, 0]]); }
      } else { const { at, does } = sit, A = [at.x, at.y], breath = Math.sin(frame * .19), k = does === 'look' ? soft((n - 6) / 9) * (1 - soft((n - sit.long + 11) / 9)) : 0, sniff = does === 'sniff' ? soft((n - 5) / 7) * (1 - soft((n - sit.long + 10) / 7)) : 0; root = A; c = plus(A, [REST[0] - 11 * k + 3 * sniff, REST[1] - 15 * k - breath * .7]); pitch = mix(-8, -60, k) + 9 * sniff; long = 1 + .06 * k; toe = plus(A, TOE); foot = 0; paw = both(plus(A, PAW), plus(c, [37, 0]), k); nod = 30 * sniff + sniff * Math.sin(frame * 1.25) * 2.5; }
      return { c, pitch, long, toe, foot, paw, nod, root };
    }
    const settle = () => { const s = shape(); s.nod += gaze; const hip = plus(s.c, turn([-23 * s.long, 4], s.pitch)), chest = plus(s.c, turn([25 * s.long, 0], s.pitch)), tilt = s.pitch * .38 + s.nod, head = plus(chest, turn([21, -23], tilt * .9 + s.pitch * .22)); return { ...s, hip, chest, head, tilt }; };
    /** h: how much time went by, in twenty-fourths of a second. Any amount will do. */
    function tick(h = 1) {
      const before = n; frame += h; n += h; down = null; if (hop) { const land = hop.ready + hop.push + hop.air; if (before < land && n >= land) down = hop.b; } if (hop && n >= hop.ready + hop.push + hop.air + (hop.quick ? 5 : 9)) { sit = { at: hop.b, long: 1, does: '' }; hop = null; n = 0; }
      was = now?.head ?? null; now = settle(); // The ears are only fastened at one end, so they come later than the head.
      gaze += ((hop ? 0 : eyes) - gaze) * (1 - .8 ** h); const v = was ? less(now.head, was).map(x => x / h) : [0, 0], twitch = !hop && sit.does && n % 31 > 17 && n % 31 < 19; ears = ears.map(([a, w], i) => { const rest = (-103 - i * 13 + now.tilt * .7) * RAD, x = Math.cos(rest) - v[0] * .075, y = Math.sin(rest) - v[1] * .05; let to = Math.atan2(y, x) / RAD; if (to > 60) to -= 360; w += ((to - a) * .17 - w * .42 + (twitch && i ? 9 : 0)) * h; return [a + w * h, w]; });
    }
    // ---- how it looks
    const bend = (a, b, l, way) => { const [x, y] = less(b, a), d = Math.min(Math.hypot(x, y) || 1, 2 * l - .01), m = Math.min(l, d * .56 + 7), h = Math.sqrt(Math.max(0, m * m - d * d / 4)), q = Math.hypot(x, y) || 1; return [a[0] + x / q * d / 2 - y / q * h * way, a[1] + y / q * d / 2 + x / q * h * way]; };
    /** A row of circles that melt into one shape. */
    const limb = (g, p) => { for (let i = 0; i < p.length - 1; i++) { const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(p.length - 1, i + 2)], m = Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / 1.5) + 1; for (let j = 0; j <= m; j++) { const t = j / m, [x, y, r] = [0, 1, 2].map(k => .5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3)); g.moveTo(x + r, y); g.arc(x, y, Math.max(.5, r), 0, TAU); } } };
    function draw(g, color, eye) {
      const { hip, chest, head, c, pitch, tilt, toe, foot, paw } = now, at = (p, r) => [p[0], p[1], r];
      const leg = d => { const t = plus(toe, [d, 0]), heel = less(t, turn([33, 0], foot)), top = plus(hip, [d + 3, 6]), knee = bend(top, heel, 28, -1); limb(g, [at(top, 20), at(knee, 13), at(heel, 6)]); limb(g, [at(heel, 5.5), at(both(heel, t, .55), 5.8), at(t, 4.6)]); };
      const arm = (d, u) => { const p = plus(paw, [d, u]), top = plus(chest, turn([1, 9], pitch)), elbow = bend(top, p, 19, 1); limb(g, [at(top, 13), at(elbow, 8), at(p, 5)]); limb(g, [at(p, 5), at(plus(p, [5, .4]), 4.4)]); };
      g.fillStyle = color; g.beginPath(); leg(6); arm(8, hop && n > hop.ready + 1 && n < hop.ready + hop.push + hop.air ? -5 : 0);
      limb(g, [at(plus(hip, turn([-3, 0], pitch)), 29), at(plus(c, turn([0, -4], pitch)), 28.5), at(chest, 21)]); leg(0); arm(0, 0); const tail = plus(hip, turn([-31, -7], pitch)); g.moveTo(tail[0] + 10, tail[1]); g.arc(tail[0], tail[1], 10, 0, TAU);
      limb(g, [at(chest, 18), at(plus(both(chest, head, .55), [0, 2]), 15), at(head, 17)]); const nose = plus(head, turn([16, 5.5], tilt)); limb(g, [at(head, 17), at(plus(head, turn([8, 2.5], tilt)), 14.5), at(nose, 9)]);
      ears.forEach(([a], i) => { const o = plus(head, turn([-4 - i * 5, -11 + i], tilt)), droop = ears[i][1] * -1.3, p = l => plus(o, turn([l, 0], a + droop * l / 50)); limb(g, [at(p(0), 4.5), at(p(17), 7), at(p(36), 6.6), at(p(53), 2.2)]); }); g.fill('nonzero');
      const e = plus(head, turn([6, -3.5], tilt)), shut = frame % 97 < 2.4; g.fillStyle = eye; g.beginPath(); g.ellipse(e[0], e[1], 2.7, shut ? .6 : 2.9, 0, 0, TAU); g.fill();
    }
    now = settle();
    return { jump, tick, draw, /** Sit there for so many frames, and do something small. */ wait(long, does = '') { sit = { ...sit, long, does }; n = 0; }, get busy() { return !!hop; }, get done() { return !hop && n >= sit.long; }, get place() { return sit.at; }, get landed() { return down; }, /** Something to look at, in degrees up or down. */ watch(a) { eyes = a; }, get now() { return now; } };
  };
})();
