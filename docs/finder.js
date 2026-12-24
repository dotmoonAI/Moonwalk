/* /discover. The logos stand on the horizon as plain shapes. You type, and what does not fit goes under. You press one, and you go through it into its world. */
(() => {
const TAU = Math.PI * 2, clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a, b, k) => a + (b - a) * k, soft = k => { k = clamp(k); return k * k * (3 - 2 * k); }, ease = k => { k = clamp(k); return k < .5 ? 8 * k ** 4 : 1 - (2 - 2 * k) ** 4 / 2; };
const $ = s => document.querySelector(s), root = document.documentElement, canvas = $('#map'), g = canvas.getContext('2d'), finder = $('#finder'), field = $('#ask input'), out = $('#out'), hall = $('#discover'), phoneLike = matchMedia('(pointer:coarse)').matches; let open = null, k = 0;

const worlds = Discover(hall, L, { turned(key) { open = apps.find(a => a.key === key); tint(); clear(); history.replaceState({ in: true }, '', '#' + key); } });
/* Each logo, 100 high or a bit less, standing on zero, the middle at zero. */
const moon = new Path2D(), moonPath = document.querySelector('#m path').getAttribute('d'), spots = moonPath.match(/-?[\d.]+,-?[\d.]+/g).map(p => p.split(',').map(Number)), side = i => [Math.min(...spots.map(p => p[i])), Math.max(...spots.map(p => p[i]))], [mx, my] = [side(0), side(1)], ms = 100 / (my[1] - my[0]);
moon.addPath(new Path2D(moonPath), new DOMMatrix().scale(ms).translate(-(mx[0] + mx[1]) / 2, -my[1]));
const folder = new Path2D(); folder.addPath(new Path2D('M14 31A11 11 0 0 1 25 20L28.48 20A6.500 6.500 0 0 1 34.300 23.590L46.240 47.490A4.200 4.200 0 0 0 53.760 47.490L62.700 29.590A6.500 6.500 0 0 1 68.520 26L75 26A11 11 0 0 1 86 37L86 69A11 11 0 0 1 75 80L25 80A11 11 0 0 1 14 69Z'), new DOMMatrix().scale(1.4).translate(-50, -80));
const me = new Path2D('M14 81C19 60 26 35 39 35C52 35 42 81 54 81C66 81 68 35 81 35C94 35 81 81 98 81C122 81 158 60 158 34C158 20 149 13 139 13C122 13 113 35 113 55C113 71 124 81 139 81C155 81 166 73 174 59'), INKS = ['#ffb42e', '#ff7f50', '#ff4d8d', '#b18aff', '#2ebfff', '#35dd7f'], HUES = ['#ffb42e', '#ff6b57', '#ff4d8d', '#b18aff', '#5d8bff', '#2ebfff', '#35dd7f'];
/** v is how alive it is right now, t is the time. With `ink` null it is drawn in its own colors. */
const LOGOS = {
  moonwalk: { wide: 100, tags: 'ai computer assistant talk voice agent moon ia computador assistente ordenador ayudante', draw(g, t, v) { g.save(); g.translate(0, -50); g.rotate(Math.sin(t * 4.2) * .34 * v); g.translate(0, 50); g.fill(moon); g.restore(); } },
  pallow: { wide: 66, tags: 'voice typing dictation write speech microphone voz ditado escrever falar microfone dictado', draw(g, t, v) { for (const [x, h, n] of [[-20.600, 100, 0], [20.600, 58, 2]]) { const live = h + v * ((.5 + .5 * Math.sin(t * 9 + n)) * 44 - 26 + n * 6); g.beginPath(); g.roundRect(x - 12, -live, 24, live, 12); g.fill(); } } },
  manilla: { wide: 101, color: t => HUES[Math.floor(t * 2.4) % HUES.length], tags: 'files folders explorer manager colors arquivos pastas cores archivos carpetas', draw(g, t, v) { g.save(); g.scale(1 + .05 * v * Math.sin(t * 8), 1 - .09 * v * Math.sin(t * 8)); g.fill(folder); g.restore(); } },
  something: { wide: 128, tags: 'notes me remember writing gif notas lembrar escrever recordar apuntes', draw(g, t, v, own) { g.save(); g.scale(.72, .72); g.translate(-94, -89.700); g.lineWidth = 17.500; g.lineCap = g.lineJoin = 'round'; if (own) { const f = g.createLinearGradient(-60 + 40 * Math.sin(t), 0, 200, 60); INKS.forEach((c, i) => f.addColorStop(i / 5, c)); g.strokeStyle = f; } else g.strokeStyle = g.fillStyle; if (v > .02) { g.lineDashOffset = 0; const n = 520, p = (t * .62) % 1.35; g.setLineDash(p < 1 ? [n * mix(1, ease(p), clamp(v * 1.4)), n] : []); } g.stroke(me); g.restore(); } },
  next: { wide: 56, tags: 'new novo nuevo', draw(g, t, v) { g.save(); g.translate(0, -Math.abs(Math.sin(t * 5)) * 16 * v); g.rotate(Math.sin(t * 5) * .12 * v); g.font = '700 134px "Hanken Grotesk",system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillText('?', 0, 0); g.restore(); } },
};
const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const apps = worlds.keys.map((key, i) => { const logo = LOGOS[key], name = worlds.names[key], button = document.createElement('button'); button.ariaLabel = name; $('nav').append(button); button.onclick = () => enter(apps[i]); button.onpointerenter = e => { if (e.pointerType !== 'touch') over = apps[i]; }; button.onpointerleave = () => { if (over === apps[i]) over = null; }; button.onfocus = () => { if (button.matches(':focus-visible')) over = apps[i]; }; button.onblur = () => { if (over === apps[i]) over = null; };
  return { key, logo, name, button, says: worlds.says[key], hay: plain([name, key, worlds.says[key], logo.tags].join(' ')), a: 0, r: 0, z: 0, there: 0, live: 0, up: 0, v: {}, on: true, since: 0 }; });
let over = null, pick = 0, W = 0, H = 0, R = 0, x0 = 0, y0 = 0, phone = false, clock = 0, last = 0, loop = 0, born = 0, found = apps, act = null;

function measure() {
  const w = innerWidth, h = innerHeight; if (w === W && h === H) return; W = w; H = h; phone = W <= 760; const d = Math.min(devicePixelRatio || 1, 2); canvas.width = Math.round(W * d); canvas.height = Math.round(H * d); g.setTransform(d, 0, 0, d, 0, 0);
  const horizon = H * (phone ? .5 : .66); R = Math.max(W * (phone ? 1.05 : .95), H * .9); x0 = W / 2; y0 = horizon + R; words();
}
/** Where everybody stands. A phone has a second row, and that one is inside the ground. */
function stand() {
  const row = phone ? 3 : Math.max(5, Math.floor(W / 200)), n = found.length, few = clamp((row - n) / row); apps.forEach(app => {
    const i = found.indexOf(app); app.on = i >= 0; if (!app.on) return; const line = Math.floor(i / row), inside = Math.min(row, n - line * row), place = i % row - (inside - 1) / 2, base = Math.min(W * (phone ? .2 : .1), H * (phone ? .13 : .19)) * (1 + few * (phone ? .5 : .45));
    app.to = { z: base / 100, r: R - line * base * 2.150 - (line ? base * .35 : 0), a: 0 }; app.to.a = place * Math.min(W * (phone ? .315 : .19), base * 2.500) / app.to.r; app.line = line;
  });
}
const spring = (o, key, to, dt, hard = 190, calm = 21) => { const v = o.v[key] = (o.v[key] ?? 0) + ((to - o[key]) * hard - (o.v[key] ?? 0) * calm) * dt; o[key] += v * dt; };

function step(now) {
  const dt = clamp((now - last) / 1000, 0, .034); last = now; clock += dt; born = Math.min(1, born + dt / .9);
  k = clamp(k + (open && !leaving ? dt : -dt) / 1.350); if (open) { worlds.rise(soft((k - .46) / .54)); tint(); if (leaving && k <= 0) done(); }
  // Now and then one of them does its little thing, also when nobody is pointing.
  if (!act && clock > 2.4 + (act === null ? 0 : 1)) { const seen = found.filter(a => a !== over); act = { app: seen[Math.floor(Math.random() * seen.length)], end: clock + 1.700 }; } if (act && clock > act.end + 1.200) act = null;
  draw(dt); loop = still ? 0 : k < 1 || !open ? requestAnimationFrame(step) : 0;
}
function wake() { if (still) { born = 1; k = open && !leaving ? 1 : 0; if (open) { worlds.rise(k); if (!k) done(); } for (let i = 0; i < 200; i++) draw(.03); return; } if (!loop) { last = performance.now(); loop = requestAnimationFrame(step); } }

function draw(dt) {
  g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.clearRect(0, 0, W, H); if (k >= 1) { canvas.style.visibility = 'hidden'; return; } canvas.style.visibility = ''; g.save();
  const come = 1 - (1 - born) ** 4, low = (1 - come) * (H - (y0 - R)) * 1.05, zoom = ease(k / .62), hole = ease((k - .5) / .5), at = open && spot(open), full = Math.hypot(W, H) / 2;
  if (at) { const Z = Math.max(1, full * 1.06 / at.clear) ** zoom, px = mix(at.x, W / 2, zoom), py = mix(at.y, H / 2, zoom); g.translate(px, py); g.scale(Z, Z); g.translate(-at.x, -at.y); }
  const big = at ? 1e5 : 0; g.fillStyle = '#fff'; g.fillRect(-big, -big, W + 2 * big, H + 2 * big); g.save(); g.translate(x0, y0 + low); g.fillStyle = '#000'; g.beginPath(); g.arc(0, 0, R, 0, TAU); g.fill();
  const chosen = over ?? (field.value.trim() ? found[pick] : null);
  apps.forEach((app, i) => {
    const wait = born * .9 > .28 + i * .07, to = app.on && wait ? 1 : 0; if (app.there < .02 && to) { app.a = app.to.a; app.r = app.to.r; app.z = app.to.z; app.v = {}; }
    if (app.on) { spring(app, 'a', app.to.a, dt); spring(app, 'r', app.to.r, dt); spring(app, 'z', app.to.z, dt); } spring(app, 'there', to, dt, to ? 210 : 260, to ? 17 : 32); spring(app, 'up', app === chosen ? 1 : 0, dt, 230, 15); app.live += ((app === chosen || act?.app === app && clock < act.end ? 1 : 0) - app.live) * (1 - Math.exp(-dt * 9)); if (app.live < .02) app.since = clock;
    const { button } = app; button.disabled = !app.on; button.tabIndex = app.on && !open ? 0 : -1; if (app.there < .01) return;
    // What goes under goes behind the ground; what is in the ground gets small instead.
    const S = app.z * 100, under = app.line ? 0 : (1 - app.there) * -1.250, size = app.z * (app.line ? Math.max(0, app.there) : mix(.8, 1, clamp(app.there))), foot = app.r + S * (.1 + under + .07 * app.up), t = clock - app.since;
    const shape = (ink, own) => { g.save(); g.rotate(app.a); g.translate(0, -foot); g.scale(size, size); g.fillStyle = ink; app.logo.draw(g, t, app.live, own); g.restore(); };
    const sky = () => { g.beginPath(); g.rect(-3 * R, -3 * R, 6 * R, 6 * R); g.arc(0, 0, R, 0, TAU); g.clip('evenodd'); }, ground = () => { g.beginPath(); g.arc(0, 0, R, 0, TAU); g.clip(); };
    const whole = open === app && k > 0; if (whole) shape(app.line ? '#fff' : '#000'); else { g.save(); sky(); shape('#000'); g.restore(); if (app.line) { g.save(); ground(); shape('#fff'); g.restore(); }
      if (app.live > .02 && (app.logo.color || app.key === 'something')) { g.save(); if (!app.line) sky(); g.globalAlpha = soft(app.live); shape(app.logo.color?.(t) ?? '#000', app.key === 'something'); g.restore(); } }
    // The name, under its feet.
    const word = clamp(phone ? S * .19 : S * .17, 14, 26) * (found.length === 1 ? 1.25 : 1), r = app.r - word * 1.750; g.save(); g.rotate(app.a); g.textAlign = 'center'; g.fillStyle = '#fff'; g.globalAlpha = clamp(app.there) * (1 - soft(k * 5)); g.font = `600 ${word}px "Hanken Grotesk",system-ui,sans-serif`; g.letterSpacing = '-.02em'; g.fillText(app.name, 0, -r);
    app.alone = mix(app.alone ?? 0, found.length === 1 && app.on ? 1 : 0, 1 - Math.exp(-dt * 8)); if (app.alone > .02) { g.globalAlpha *= app.alone * .7; g.font = `500 ${word * .78}px "Hanken Grotesk",system-ui,sans-serif`; wrap(app.says, W * (phone ? .66 : .8)).forEach((line, i) => g.fillText(line, 0, -r + word * (1.500 + i * 1.050))); } g.letterSpacing = '0px'; g.restore();
    // The real button lies over it.
    const x = x0 + Math.sin(app.a) * (app.r + S * .35), y = y0 - Math.cos(app.a) * (app.r + S * .35), bw = Math.max(S * 1.250, 74), bh = S * 1.900; if (!open) { button.style.width = bw + 'px'; button.style.height = bh + 'px'; button.style.transform = `translate(${x - bw / 2}px,${y - bh / 2}px) rotate(${app.a}rad)`; }
  });
  g.restore(); g.restore();
  // Inside the logo it is black for a moment, and then the world opens in it.
  if (hole > 0) { g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(W / 2, H / 2, hole * full * 1.020, 0, TAU); g.fill(); g.globalCompositeOperation = 'source-over'; }
}
function wrap(text, wide) { const lines = ['']; for (const word of text.split(' ')) { const next = lines.at(-1) ? lines.at(-1) + ' ' + word : word; if (lines.at(-1) && g.measureText(next).width > wide) lines.push(word); else lines[lines.length - 1] = next; } return lines; }

/** The place in a logo with the most ink around it: that is where you go through. */
function spot(app) {
  if (!app.deep) {
    const n = 150, c = Object.assign(document.createElement('canvas'), { width: n, height: n }), p = c.getContext('2d', { willReadFrequently: true }); p.translate(n / 2, n - 12); p.fillStyle = '#000'; app.logo.draw(p, 0, 0); const px = p.getImageData(0, 0, n, n).data, ink = [], none = [], is = (x, y) => px[(y * n + x) * 4 + 3] > 200;
    for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) if (is(x, y)) ink.push([x, y]); else if (is(x - 1, y) || is(x + 1, y) || is(x, y - 1) || is(x, y + 1)) none.push([x, y]);
    let best = [0, 0, 0]; for (const [x, y] of ink) { let m = 1e9; for (const [a, b] of none) { const d = (a - x) ** 2 + (b - y) ** 2; if (d < m) { m = d; if (m <= best[2]) break; } } if (m > best[2]) best = [x, y, m]; } app.deep = { x: best[0] + .5 - n / 2, y: best[1] + .5 - (n - 12), clear: Math.sqrt(best[2]) - 1.600 };
  }
  const { x, y, clear } = app.deep, size = app.z, foot = app.r + app.z * 100 * (.1 + .07 * app.up), c = Math.cos(app.a), s = Math.sin(app.a), X = x * size, Y = -foot + y * size; return { x: x0 + X * c - Y * s, y: y0 + X * s + Y * c, clear: clear * size };
}

/** The arrow is seen on everything while things move, and then takes the ink of the world it is in. */
function tint() { const calm = k > .97; out.style.mixBlendMode = calm ? 'normal' : ''; out.style.color = calm ? worlds.inks[open.key] : ''; }

/* In, and out again. */
let leaving = false;
function enter(app, quick) { if (!app || open && !leaving) return; if (open && open !== app) return; over = null; act = null; leaving = false; field.blur(); if (!open) { open = app; app.live = 0; worlds.show(app.key); hall.classList.add('on'); if (!quick) history.pushState({ in: true }, '', '#' + app.key); } finder.classList.add('open'); finder.inert = true; hall.inert = false; out.hidden = false; requestAnimationFrame(() => out.classList.remove('gone')); if (quick) k = 1, worlds.rise(1), draw(0), tint(); wake(); }
function leave() { if (!open || leaving) return; leaving = true; out.classList.add('gone'); hall.inert = true; wake(); }
function done() { hall.classList.remove('on'); worlds.hide(); open = null; leaving = false; k = 0; finder.classList.remove('open'); finder.inert = false; out.hidden = true; if (!phoneLike) field.focus({ preventScroll: true }); }
const back = () => history.state?.in ? history.back() : (history.replaceState(null, '', location.pathname + location.search), leave());
addEventListener('popstate', () => { const app = apps.find(a => a.key === location.hash.slice(1)); if (!app) leave(); else if (!open) enter(app, true); else worlds.seek(app.key); });
out.onclick = back; out.ariaLabel = L.discover; out.classList.add('gone');

/* The sky is the search. */
function words() { root.style.setProperty('--sky', (phone ? 24 : 25) + '%'); const text = field.value || L.discover, pen = words.pen ??= document.createElement('canvas').getContext('2d'); pen.font = '600 100px "Hanken Grotesk",system-ui,sans-serif'; const ghost = $('#ask i').textContent; const wide = pen.measureText(text + (field.value ? ghost : '')).width * .95 / 100; root.style.setProperty('--big', Math.min(phone ? 84 : 150, H * (phone ? .11 : .17), W * .86 / wide) + 'px'); }
function find() {
  const asked = plain(field.value), score = app => { const name = plain(app.name); return !asked ? 1 : name.startsWith(asked) ? 4 : name.includes(asked) ? 3 : app.hay.split(/[\s,.]+/).some(w => w.startsWith(asked)) ? 2 : asked.split(/\s+/).every(p => app.hay.includes(p)) ? 1 : 0; };
  found = apps.map(app => [score(app), app]).filter(([s]) => s).sort((a, b) => asked ? b[0] - a[0] : 0).map(([, app]) => app); const none = !found.length; if (none) found = [apps.at(-1)]; pick = 0; show(); stand(); wake();
}
function show() {
  const text = field.value, at = document.activeElement === field ? field.selectionStart ?? text.length : text.length, app = found[pick], [a, b] = document.querySelectorAll('#ask span'); a.textContent = text.slice(0, at); b.textContent = text.slice(at); $('#ask i').textContent = !text ? L.discover : app && at === text.length && app.name.toLowerCase().startsWith(text.toLowerCase()) ? app.name.slice(text.length) : ''; root.style.setProperty('--ink', INKS[text.length % INKS.length]); words();
}
function clear() { if (!field.value) return; field.value = ''; find(); }
field.ariaLabel = L.discover; field.oninput = find; document.addEventListener('selectionchange', () => { if (document.activeElement === field) show(); }); field.onfocus = field.onblur = show;
addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (open) back(); else clear(); return; } if (open || e.isComposing) return;
  const last = field.selectionStart === field.value.length, turn = { ArrowDown: 1, ArrowUp: -1, ArrowRight: last && 1, ArrowLeft: !field.value && -1 }[e.key], ghost = $('#ask i').textContent;
  if (e.target === field && e.key === 'Enter') { const app = over ?? (field.value.trim() ? found[pick] : null); if (app) enter(app); }
  else if (e.target === field && field.value && ghost && (e.key === 'Tab' && !e.shiftKey || e.key === 'ArrowRight' && last)) { e.preventDefault(); field.value += ghost; find(); }
  else if (e.target === field && turn) { e.preventDefault(); const at = over ? found.indexOf(over) : field.value ? pick : turn > 0 ? -1 : 0; over = found[(at + turn + found.length) % found.length]; wake(); }
  else if (e.target !== field && e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) { over = null; field.focus(); }
});
addEventListener('pointermove', e => { if (e.pointerType === 'touch' || open) return; if (over && !e.target.closest('nav button')) over = null; });

document.title = `${L.discover} · DotMoon`; const start = () => { measure(); stand(); show(); }; start(); addEventListener('resize', () => { start(); wake(); }); document.fonts.ready.then(start); if (!phoneLike) field.focus();
const first = apps.find(a => a.key === location.hash.slice(1)); if (first) { born = 1; stand(); for (const a of apps) Object.assign(a, a.to, { there: 1 }); enter(first, true); } wake();
})();
