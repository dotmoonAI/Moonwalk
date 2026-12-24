/* Manilla's world: a town of folders. What is in them folds itself into planes and moves house. */
function World(canvas, how) {
  return Stage(canvas, how, e => {
    const { g } = e, INK = '#261900', COLORS = ['#ff8a5c', '#f77fb5', '#b48cf9', '#6f9dfb', '#25bdec', '#2bcda2', '#8fd14f'], shift = (c, k) => { const v = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)); return `rgb(${v.map(x => Math.round(k > 0 ? mix(x, 255, k) : x * (1 + k)))})`; };
    let name, all, main, planes, wait, turns, bits;
    function begin() {
      const { W, H, U, phone } = e; name = e.fit('Manilla', 700, W * (phone ? .74 : .5), H * .3); all = []; planes = []; bits = []; wait = .35; turns = 0; let id = 0;
      for (const [r, top, wide, gap] of phone ? [[0, .4, 118, .82], [1, .5, 150, .84], [2, .61, 196, .86]] : [[0, .39, 168, .9], [1, .51, 222, .9], [2, .64, 300, .92]]) { const step = wide * U * gap, n = Math.ceil(W / step / 2) + 1; for (let i = -n; i <= n; i++) { const w = wide * U; all.push({ id: id++, r, x: W / 2 + (i + (r % 2) * .5) * step + (luck(id) - .5) * 16 * U, y: H * top + (luck(id + 9) - .5) * 34 * U, w, h: H, c: COLORS[(i * 2 + r * 3 + 70) % 7], tab: luck(id + 4) < .5 ? 0 : 1, open: 0, v: 0, up: 0, u: 0, sheets: 1 + Math.floor(luck(id + 2) * 3) }); } }
      const w = Math.max(name.wide * 1.24, phone ? W * .9 : 0); main = { id: id++, r: 3, x: W / 2, y: H * (phone ? .735 : .72), w, h: H, c: '#ffe9ae', tab: 0, open: 0, v: 0, up: 0, u: 0, sheets: 4, main: true }; all.push(main);
    }
    const mouth = f => [f.x, f.y + 12 * e.U], kick = (f, v) => { f.v += v; };
    /** From one folder to another, with a loop on the way when there is room. */
    function send(a, b) {
      const { H, U } = e, dir = Math.sign(b.x - a.x) || 1, [x0, y0] = mouth(a), [x1, y1] = mouth(b), top = Math.min(a.y, b.y) - H * (.13 + luck(turns) * .12), far = Math.abs(x1 - x0), r = Math.min(H * .085, far * .16), mx = (x0 + x1) / 2, my = Math.max(top + r * .2, H * .2 + r), marks = [[x0, y0], [x0, y0 - 40 * U], [x0 + dir * 12 * U, a.y - H * .12]];
      if (far > 300 * U) marks.push([mx - dir * r * 1.7, my + r * 1.05], [mx, my + r], [mx + dir * r, my], [mx, my - r], [mx - dir * r, my], [mx, my + r], [mx + dir * r * 1.8, my + r * .62]); else marks.push([mx, top]); marks.push([x1 - dir * 14 * U, b.y - H * .13], [x1, y1 - 46 * U], [x1, y1 + 30 * U]);
      const way = []; for (let i = 0; i < marks.length - 1; i++) { const p = marks[Math.max(0, i - 1)], q = marks[i], s = marks[i + 1], d = marks[Math.min(marks.length - 1, i + 2)]; for (let j = 0; j < 26; j++) { const t = j / 26; way.push([0, 1].map(k => .5 * (2 * q[k] + (s[k] - p[k]) * t + (2 * p[k] - 5 * q[k] + 4 * s[k] - d[k]) * t * t + (3 * q[k] - p[k] - 3 * s[k] + d[k]) * t ** 3))); } } way.push(marks.at(-1));
      const sum = [0]; for (let i = 1; i < way.length; i++) sum.push(sum[i - 1] + Math.hypot(way[i][0] - way[i - 1][0], way[i][1] - way[i - 1][1])); planes.push({ a, b, way, sum, at: 0, age: 0, dir, roll: 0, c: a.main ? '#ffffff' : shift(a.c, .62), top: Math.min(...way.map(p => p[1])), tail: [], n: turns }); kick(a, 13); a.u -= 210 * U;
    }
    const near = (x, y) => all.filter(f => f.x > 40 * e.U && f.x < e.W - 40 * e.U && (f.main || Math.abs(f.x - e.W / 2) > (f.r === 2 ? main.w * .42 : 0))).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
    function next(from) { const l = all.filter(f => f.x > 50 * e.U && f.x < e.W - 50 * e.U && (f.main || Math.abs(f.x - e.W / 2) > main.w * .42 || f.r < 2)), a = from ?? l[Math.floor(luck(turns * 3 + 5) * l.length)], rest = l.filter(f => Math.abs(f.x - a.x) > e.W * .28); send(a, turns % 4 === 1 && a !== main ? main : rest[Math.floor(luck(turns * 7 + 2) * rest.length)] ?? main); turns++; }
    function tick(h) {
      const { U } = e; wait -= h; if (wait <= 0 && planes.length < (e.phone ? 4 : 7)) { next(); wait = .55 + luck(turns) * .75; }
      for (const f of all) { f.v += (-f.open * 210 - f.v * 13) * h; f.open += f.v * h; f.u += (-f.up * 260 - f.u * 15) * h; f.up += f.u * h; }
      for (const p of planes) {
        p.age += h; const long = p.sum.at(-1); let i = p.i ?? 1; while (i < p.sum.length - 1 && p.sum[i] < p.at) i++; p.i = i; const A = p.way[i - 1], B = p.way[i], k = clamp((p.at - p.sum[i - 1]) / (p.sum[i] - p.sum[i - 1] || 1)), y = mix(A[1], B[1], k); p.x = mix(A[0], B[0], k); p.y = y; const a = Math.atan2(B[1] - A[1], B[0] - A[0]); p.w = p.angle === undefined ? 0 : Math.atan2(Math.sin(a - p.angle), Math.cos(a - p.angle)) / h; p.angle = a;
        // What it loses going up, it gets back coming down.
        const v = Math.sqrt((250 * U) ** 2 + 2 * 620 * U * Math.max(0, y - p.top)) * mix(.35, 1, soft(p.age / .5)); p.at += v * h; if (p.age > .4) { p.tail.push([p.x, p.y]); if (p.tail.length > 34) p.tail.shift(); } if (!p.in && long - p.at < 150 * U) { p.in = true; kick(p.b, 15); } if (p.at >= long) { p.done = true; p.b.u += 330 * U; kick(p.b, -5); for (let j = 0; j < 7; j++) bits.push({ x: p.x, y: p.b.y, vx: (luck(j + turns) - .5) * 330 * U, vy: -(130 + luck(j * 3 + turns) * 230) * U, c: p.c, a: j, t: 0 }); }
      }
      planes = planes.filter(p => !p.done); for (const b of bits) { b.t += h; b.vy += 700 * U * h; b.vx *= .985; b.x += b.vx * h; b.y += b.vy * h; b.a += h * 7; } bits = bits.filter(b => b.t < .8);
    }
    const panel = (x, y, w, h, r, lean) => { g.beginPath(); g.moveTo(x - w / 2, y + h); g.lineTo(x - w / 2 - lean, y + r); g.quadraticCurveTo(x - w / 2 - lean, y, x - w / 2 - lean + r, y); g.lineTo(x + w / 2 + lean - r, y); g.quadraticCurveTo(x + w / 2 + lean, y, x + w / 2 + lean, y + r); g.lineTo(x + w / 2, y + h); g.closePath(); };
    function folder(f, part) {
      const { U, H } = e, { x, w } = f, y = f.y + f.up, r = Math.min(22 * U, w * .09), low = H - y + 40, o = clamp(f.open * 1.15), th = w * (f.main ? .055 : .11), tw = w * (f.main ? .24 : .38);
      if (part === 0) { g.fillStyle = shift(f.c, f.main ? -.14 : -.2); const tx = f.tab ? x + w / 2 - tw : x - w / 2; g.beginPath(); g.roundRect(tx, y - th, tw, th + r * 2, [r * .8, r * .8, 0, 0]); g.fill(); panel(x, y, w, low, r, 0); g.fill(); for (let i = f.sheets - 1; i >= 0; i--) { g.save(); g.translate(x + (luck(f.id + i) - .5) * w * .05, y + w * .035 + i * -5 * U - o * 12 * U); g.rotate((luck(f.id * 3 + i) - .5) * .045); g.fillStyle = i % 2 ? '#fff' : '#fff8ea'; g.beginPath(); g.roundRect(-w * .45, 0, w * .9, low, r * .6); g.fill(); g.restore(); } }
      else { const dy = w * (f.main ? .055 : .1) + o * Math.min(w * .3, 74 * U), lean = o * w * .035; g.fillStyle = f.c; panel(x, y + dy, w, low, r, lean); g.fill(); g.save(); g.clip(); g.strokeStyle = shift(f.c, .5); g.lineWidth = 5 * U; panel(x, y + dy + 1 * U, w, low, r, lean); g.stroke(); g.restore(); if (f.main) { const room = H - y - dy, s = 1 - o * .16; g.save(); g.translate(x, y + dy + Math.min(room * .5, name.size * .72) + name.size * .33 * s); g.scale(1 + o * .03, s); g.fillStyle = INK; g.font = name.font; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillText('Manilla', 0, 0); g.restore(); } }
    }
    function plane(p) {
      const { U } = e, s = 1.25 * U, k = soft((p.age - .12) / .34); if (p.tail.length > 2) { g.strokeStyle = '#ffffff'; g.lineWidth = 3.2 * U; g.lineCap = 'round'; g.setLineDash([1, 12 * U]); g.lineDashOffset = -p.at; g.beginPath(); for (const q of p.tail.slice(0, -5)) g.lineTo(...q); g.stroke(); g.setLineDash([]); }
      g.save(); g.translate(p.x, p.y); g.rotate(p.angle); g.scale(s, s * (p.dir < 0 ? -1 : 1) * (1 - Math.min(.35, Math.abs(p.w) * .035))); const poly = (l, c) => { g.fillStyle = g.strokeStyle = c; g.lineWidth = 3; g.lineJoin = 'round'; g.beginPath(); for (const q of l) g.lineTo(...q); g.closePath(); g.fill(); g.stroke(); }, m = (a, b) => [mix(a[0], b[0], k), mix(a[1], b[1], k)];
      poly([m([30, -22], [42, 0]), m([-30, -22], [-34, -25]), m([-30, 0], [-22, -3]), m([30, 0], [42, 0])], p.c); poly([m([30, 0], [42, 0]), m([-30, 0], [-22, -3]), m([-30, 11], [-27, 13]), m([30, 11], [42, 0])], shift('#d9b36a', .1)); poly([m([30, 11], [42, 0]), m([-30, 11], [-22, -3]), m([-30, 22], [-40, 8]), m([30, 22], [42, 0])], '#fff'); g.restore();
    }
    function draw() {
      const { W, H, U } = e; e.paint('#fbbd17', INK); g.fillStyle = '#fbbd17'; g.fillRect(0, 0, W, H); g.fillStyle = '#ffd75e'; g.beginPath(); g.arc(W * (e.phone ? .28 : .24), H * .34, Math.min(H * .17, W * .24), 0, TAU); g.fill();
      // A plane that comes out of a folder is behind its front and before its back. Up there it is before everybody.
      const inside = new Set(); for (const f of all) { folder(f, 0); for (const p of planes) { const out = p.a === f && p.at < 110 * U, back = p.b === f && p.sum.at(-1) - p.at < 95 * U; if (out || back) { plane(p); inside.add(p); } } folder(f, 1); }
      for (const p of planes) if (!inside.has(p)) plane(p); for (const b of bits) { g.save(); g.translate(b.x, b.y); g.rotate(b.a); g.fillStyle = b.c; const s = 9 * U * (1 - b.t / .8); g.fillRect(-s / 2, -s / 2, s, s * .7); g.restore(); }
    }
    return { begin, tick, draw, moment: 2.6, /** Touch a folder, and something flies out of it. */ hold(on, x, y) { if (on && planes.length < 14) next(near(x ?? e.W / 2, y ?? e.H * .8)); } };
  });
}
