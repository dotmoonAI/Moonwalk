/* Discover. Scroll, and a ring draws itself. Our apps stand around it, flat, side by side. Turn it with your hand, and the
   one that comes to the top floods the screen with its own world: another background, another ring, other letters. */
const Discover = (() => {
const still = matchMedia('(prefers-reduced-motion: reduce)').matches, TAU = Math.PI * 2, EACH = 11;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), soft = k => { k = clamp(k); return k * k * (3 - 2 * k); }, mix = (a, b, k) => a + (b - a) * k, blend = (a, b, k) => a.map((v, i) => mix(v, b[i], k)), css = (c, o = 1) => `rgb(${c.map(Math.round).join(' ')} / ${o})`, short = a => a - TAU * Math.round(a / TAU), pop = k => { k = clamp(k); return 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2; };
/** A color by lightness, strength and angle, as the red, green and blue a canvas wants. */
function lch(l, c, h) {
  const a = c * Math.cos(h * Math.PI / 180), b = c * Math.sin(h * Math.PI / 180), L = (l + .3963377774 * a + .2158037573 * b) ** 3, M = (l - .1055613458 * a - .0638541728 * b) ** 3, S = (l - .0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * L - 3.3077115913 * M + .2309699292 * S, -1.2684380046 * L + 2.6097574011 * M - .3413193965 * S, -.0041960863 * L - .7034186147 * M + 1.707614701 * S].map(v => 255 * clamp(v <= .0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - .055));
}
const WHITE = [255, 255, 255], BLACK = [0, 0, 0], COUNT = EACH * 4, HUES = Array.from({ length: COUNT }, (_, i) => (84 + i * 360 / COUNT) % 360), sunny = h => h > 50 && h < 120, FOLDER = HUES.map(h => lch(sunny(h) ? .86 : .76, .165, h)), ROOM = HUES.map(h => lch(sunny(h) ? .82 : .7, .165, h));
const voice = (x, t) => Math.abs(Math.sin(t * 2.1 + x * .7) * Math.sin(t * 1.3 - x * .31)) * (.6 + .4 * Math.sin(t * .8 + x * .12));

/* Each world: its color, the color of its things, how square its ring is, what is behind everything, and what a piece of the ring is (width, height, roundness, color, folder or not). */
const WORLDS = [
  { key: 'moonwalk', ink: WHITE, square: 2, ground: () => BLACK, piece: (i, t, near) => { const s = 5 + 9 * (.5 + .5 * Math.sin(i * TAU / COUNT * 4 - t * .9)) + 18 * near; return [s, s, .5, WHITE, 0]; },
    // The dots of our logo, as big as the room, and light goes over them.
    behind(g, s) { const d = Math.max(26, s.W / 46), n = Math.ceil(s.W / d / 2) + 1, m = Math.ceil(s.H / d / 2) + 1; g.fillStyle = '#fff'; for (let y = -m; y <= m; y++) for (let x = -n; x <= n; x++) { const px = s.x + (x + (y & 1) / 2) * d, py = s.y + y * d * .87, far = Math.hypot(px - s.x, py - s.y) / s.R, a = Math.atan2(py - s.y, px - s.x), light = Math.max(0, Math.cos(a - s.t * .35)) ** 2, near = s.hand ? Math.exp(-((px - s.hand.x) ** 2 + (py - s.hand.y) ** 2) / (d * d * 14)) : 0, k = clamp((far - 1.22) * 1.6) * (.12 + .88 * light) * clamp(1.25 - (far - 1.2) * .5, .25) + near * .8 * clamp((far - 1.15) * 5); if (k < .02) continue; g.globalAlpha = (.1 + .34 * k) * (s.phone ? soft((py - s.H * .8) / (s.H * .14)) : 1); g.beginPath(); g.arc(px, py, d * .3 * Math.min(1, k), 0, TAU); g.fill(); } g.globalAlpha = 1; } },
  { key: 'pallow', ink: BLACK, square: 2, ground: () => WHITE, piece: (i, t, near) => { const v = voice(i, t); return [9, 12 + 46 * v + 52 * near, .5, BLACK, 0]; }, wobble: (a, t) => 1 + .012 * Math.sin(a * 5 + t * 3.1),
    // A voice, from one side of the screen to the other.
    behind(g, s) { const d = Math.max(22, s.W / 44), n = Math.ceil(s.W / d / 2); g.fillStyle = '#ececee'; for (let x = -n; x <= n; x++) { const px = s.x + x * d, near = s.hand ? Math.exp(-((px - s.hand.x) ** 2) / (d * d * 9)) : 0, h = s.H * (.06 + .74 * voice(x * .6, s.t * .8) * (.35 + .65 * Math.abs(x / n)) + .3 * near) * (s.phone ? .2 : soft((Math.abs(px - s.x) / s.R - 1.12) / .6)), w = d * .5; if (h < 3) continue; g.beginPath(); g.roundRect(px - w / 2, (s.phone ? s.H * .915 : s.y) - h / 2, w, h, w / 2); g.fill(); } } },
  { key: 'next', ink: WHITE, square: 3.4, ground: () => [28, 30, 36], piece: (i, t, near) => [15 + 13 * near, 15 + 13 * near, .28, blend([120, 124, 136], WHITE, near), 0],
    // Paper to draw on, with the lines you draw first.
    behind(g, s) { const d = Math.max(34, s.W / 32); g.lineWidth = 1; for (let k = 0; k < 2; k++) { g.strokeStyle = k ? '#ffffff1f' : '#ffffff0d'; g.beginPath(); const e = k ? d * 4 : d; for (let x = s.x % e; x < s.W; x += e) { g.moveTo(Math.round(x) + .5, 0); g.lineTo(Math.round(x) + .5, s.H); } for (let y = s.y % e; y < s.H; y += e) { g.moveTo(0, Math.round(y) + .5); g.lineTo(s.W, Math.round(y) + .5); } g.stroke(); } g.strokeStyle = '#ffffff38'; g.setLineDash([7, 8]); g.lineDashOffset = -s.t * 14; const c = s.R * 1.3; g.beginPath(); g.roundRect(s.x - c, s.y - c, c * 2, c * 2, c * .45); g.arc(s.x, s.y, c, 0, TAU); g.moveTo(s.x - s.W, s.y - s.W); g.lineTo(s.x + s.W, s.y + s.W); g.moveTo(s.x + s.W, s.y - s.W); g.lineTo(s.x - s.W, s.y + s.W); g.stroke(); g.setLineDash([]); } },
  { key: 'manilla', ink: WHITE, square: 2, ground: s => s.room, piece: (i, t, near) => [23.5 + 6 * near, 25 + 9 * near, .16, FOLDER[i], 1],
    // Its drawer: big folders behind each other's tabs, all the way down.
    behind(g, s) { const n = 5, high = s.H * (s.phone ? .056 : .07); for (let i = 0; i < n; i++) { const h = HUES[(s.hue + 5 + i * 6) % COUNT], y = s.H - high * (n - i) + high * .55 * Math.sin(s.t * .7 + i * .8) * .16 + (1 - soft(s.k * 2.2 - i * .16)) * s.H * .7, tab = s.W * (s.phone ? .2 : .13), x = s.W * (.03 + .79 * ((i * .39 + .08) % 1)), up = high * .42, r = Math.min(22, high * .3), lift = s.hand && s.hand.y > y && s.hand.y < y + high ? high * .22 : 0; s.lift[i] = mix(s.lift[i] ?? 0, lift, .16); const Y = y - s.lift[i]; g.fillStyle = css(lch(sunny(h) ? .84 : .73, .165, h)); g.beginPath(); g.roundRect(x, Y - up, tab, up + r, [r, r, 0, 0]); g.roundRect(-r, Y, s.W + 2 * r, s.H, r); g.fill(); } } },
];
const SHAPES = {
  moonwalk: '<svg><use href="#m"/></svg>',
  pallow: '<svg viewBox="0 0 100 100"><rect x="24" width="21" rx="10.5"/><rect x="57" width="21" rx="10.5"/></svg>',
  next: '<svg viewBox="0 0 100 100"><g><rect x="43.500" y="36" width="13" height="58" rx="6.500"/><rect x="17" y="8" width="66" height="36" rx="11"/></g></svg>',
};

return function (el, L, M) {
  const hall = el.querySelector('.hall'), g = hall.querySelector('canvas').getContext('2d'), title = hall.querySelector('h2'); title.textContent = L.discover;
  const about = { moonwalk: L.about, pallow: L.pallow, manilla: L.manilla, next: L.more }, called = { moonwalk: 'Moonwalk', pallow: 'Pallow', manilla: 'Manilla', next: L.next };
  const ways = { moonwalk: `<a class="way" href="moonwalk.html"><svg><use href="#m"/></svg><span>${L.meet}</span></a><small>${L.free}</small>`, pallow: `<a class="way" href="/pallow"><i></i><span>${L.meet.replace('Moonwalk', 'Pallow')}</span></a><small>${L.soon}</small>`, manilla: `<span class="way">${L.soon}</span>`, next: '' };
  const make = (tag, name, html) => { const e = document.createElement(tag); e.className = name; e.innerHTML = html; hall.append(e); return e; };
  const apps = WORLDS.map((world, i) => {
    const { key } = world, say = make('div', 'say', `<div class="name" ${key === 'next' ? '' : 'translate="no"'}>${key === 'pallow' ? 'Pa<b></b><b></b>ow' : ''}</div><p></p>${ways[key]}`), name = say.querySelector('.name'), p = say.querySelector('p'); say.dataset.app = key; name.ariaHidden = 'true'; if (key !== 'pallow') name.textContent = called[key]; p.textContent = about[key];
    const thing = make('button', 'thing', key === 'manilla' ? `<svg viewBox="${M.box}"><path d="${M.path}"/></svg>` : SHAPES[key]); thing.type = 'button'; thing.ariaLabel = called[key]; thing.onclick = () => { if (!moved) press(i); };
    return { ...world, i, thing, say, name, p, tap: 0, since: 0 };
  }), STEP = TAU / apps.length;
  const pieces = Array.from({ length: COUNT }, (_, i) => ({ i, at: (Math.floor(i / EACH) + mix(.215, .785, i % EACH / (EACH - 1))) * STEP, up: 0, v: 0 }));

  let W = 0, H = 0, R = 0, x0 = 0, y0 = 0, big = 0, unit = 1, phone = false;
  let a = 0, speed = 0, target = 0, home = 0, held = false, moved = false, shown = still ? 1 : 0, room = ROOM[0], wanted = room, hue = 0, lift = [], loop = 0, seen = false, last = 0, clock = 0, pointer = null, hit = -9, wrote = -1;

  function measure() {
    W = hall.clientWidth; H = hall.clientHeight; phone = W <= 760; const d = Math.min(devicePixelRatio || 1, 2); g.canvas.width = Math.round(W * d); g.canvas.height = Math.round(H * d); g.setTransform(d, 0, 0, d, 0, 0);
    R = phone ? Math.min(W * .39, H * .25) : Math.min(H * .385, W * .3); x0 = W / 2; y0 = phone ? Math.max(R * 1.36, H * .345) : H / 2 + R * .035; big = R * (phone ? .47 : .4); unit = clamp(R / 330, .5, 1.5);
    const room = phone ? 2 * R - big * 1.2 : 2 * R - big * 1.15, pen = measure.pen ??= document.createElement('canvas').getContext('2d'); hall.style.setProperty('--in', (phone ? W : room) + 'px'); hall.style.setProperty('--mid', y0 + 'px'); hall.style.setProperty('--drop', R * 1.36 + 'px');
    for (const app of apps) { pen.font = `${app.key === 'pallow' ? 800 : app.key === 'manilla' ? 700 : 600} 100px ${getComputedStyle(hall).fontFamily}`; const text = called[app.key], wide = pen.measureText(text).width / 100 - (app.key === 'next' ? .02 : .05) * text.length; app.name.style.setProperty('--name', Math.min(room * (phone ? .98 : .9) / wide, R * .56) + 'px'); app.thing.style.width = app.thing.style.height = big + 'px'; }
  }
  /** A spot on the ring. 0 is the top. The ring is a circle, and gets squarer in some worlds. */
  function spot(angle, square = 2, out = 1) { const s = Math.sin(angle), c = -Math.cos(angle), r = R * out / (Math.abs(s) ** square + Math.abs(c) ** square) ** (1 / square) * (square > 2 ? .93 : 1); return { x: x0 + s * r, y: y0 + c * r }; }
  const index = n => ((n % apps.length) + apps.length) % apps.length;

  function press(i) {
    if (i === index(home) && Math.abs(-a / STEP - home) < .3) { apps[i].tap = 1; if (WORLDS[i].key === 'manilla') paintRoom((hue + 7) % COUNT); if (WORLDS[i].key === 'next') hit = clock; if (WORLDS[i].key === 'pallow') wrote = clock; return wake(); }
    go(i);
  }
  const paintRoom = n => { hue = n; wanted = ROOM[n]; };
  /** The shorter way round. */
  function go(i) { const now = -a / STEP, n = apps.length; target = -(i + n * Math.round((now - i) / n)) * STEP; if (still) a = target; wake(); }

  function step(t) {
    const dt = clamp((t - last) / 1000, 0, .034); last = t; clock += dt;
    if (!held) { for (let n = 0; n < 4; n++) { speed += ((target - a) * 52 - speed * 13.4) * dt / 4; a += speed * dt / 4; } if (Math.abs(target - a) < .0004 && Math.abs(speed) < .002) { a = target; speed = 0; } }
    // The ring follows the scroll, a little behind, so it never jerks.
    shown += (come() - shown) * (1 - Math.exp(-dt * 9)); room = blend(room, wanted, 1 - Math.exp(-dt * 7)); draw(dt); loop = seen ? requestAnimationFrame(step) : 0;
  }
  const come = () => still ? 1 : clamp(-el.getBoundingClientRect().top / Math.max(1, el.offsetHeight - H) / .86);
  function wake() { if (still) return draw(0); if (!loop && seen) { last = performance.now(); loop = requestAnimationFrame(step); } }

  function draw(dt) {
    const u = -a / STEP; if (Math.abs(u - home) >= 1) home = u > home ? Math.floor(u) : Math.ceil(u); if (Math.abs(u - home) > .999) home = Math.round(u);
    const side = u >= home ? 1 : -1, p = Math.abs(u - home), now = apps[index(home)], next = apps[index(home + side)], ring = soft(shown / .74), words = clamp((shown - .74) / .2), roll = (1 - ring) * -2.4;
    // The flood starts where the next app stands, and has reached every corner when that app gets to the top.
    const square = mix(now.square, next.square, soft(p)), mid = spot(next.i * STEP + a, square), reach = Math.hypot(Math.max(mid.x, W - mid.x), Math.max(mid.y, H - mid.y)), flood = p < .002 ? 0 : reach * 1.04 * clamp((p - .06) / .77) ** 1.45, wet = (x, y, edge = 60) => flood ? soft((flood - Math.hypot(x - mid.x, y - mid.y)) / edge + .5) : 0;
    const scene = { W, H, R, phone, x: x0, y: y0, t: clock, room, hue, lift, hand: held ? null : pointer }, ground = w => w.ground(scene), lay = (w, k) => { g.fillStyle = css(ground(w)); g.fillRect(0, 0, W, H); if (words) { g.save(); scene.k = k; w.behind(g, scene); g.restore(); if (words < 1) { g.fillStyle = css(ground(w), 1 - soft(words)); g.fillRect(0, 0, W, H); } } };
    lay(now, 1 - Math.max(0, p - .1) * .4); if (flood) { g.save(); g.beginPath(); g.arc(mid.x, mid.y, flood, 0, TAU); g.clip(); lay(next, p); g.restore(); }

    let touched = null, best = 1e9; if (pointer && !held && ring > .98) for (const one of pieces) { const s = spot(one.at + a, square), d = Math.hypot(pointer.x - s.x, pointer.y - s.y); if (d < best) { best = d; touched = one; } } if (best > 74 * unit) touched = null;
    if (now.key === 'manilla' && p < .02 && touched && best < 44 * unit && touched.i !== hue) paintRoom(touched.i);
    for (const one of pieces) {
      // It is drawn from the top around, both ways, as you scroll.
      const come = pop((ring * 1.35 - Math.abs(short(one.at)) / Math.PI) / .3), gap = touched ? Math.min(Math.abs(one.i - touched.i), COUNT - Math.abs(one.i - touched.i)) : 99, to = touched ? Math.exp(-gap * gap / 5) * clamp(1.5 - best / (74 * unit)) : 0; one.v += ((to - one.up) * 240 - one.v * 17) * dt; one.up += one.v * dt; if (come <= .01) continue;
      const angle = one.at + a + roll, flat = spot(angle, square), k = wet(flat.x, flat.y), wave = mix(now.wobble?.(angle, clock) ?? 1, next.wobble?.(angle, clock) ?? 1, k), late = clock - hit - Math.abs(short(one.at - 2 * STEP)) * .24, jump = late > 0 && late < .5 ? Math.sin(late / .5 * Math.PI) * .12 : 0, s = spot(angle, square, wave + jump), A = now.piece(one.i, clock, one.up), B = k ? next.piece(one.i, clock, one.up) : A, size = unit * come;
      piece(s.x, s.y, angle, mix(A[0], B[0], k) * size, mix(A[1], B[1], k) * size, mix(A[2], B[2], k), blend(A[3], B[3], k), mix(A[4], B[4], k));
    }

    title.style.opacity = 1 - soft((shown - .5) / .26); title.style.transform = `translateY(${(y0 - H / 2) * soft(shown / .5)}px) scale(${mix(1, phone ? .5 : .3, soft(shown / .7))})`; title.style.visibility = shown > .77 ? 'hidden' : 'visible';
    for (const app of apps) {
      const angle = app.i * STEP + a + roll, s = spot(angle, square), top = clamp(1 - Math.abs(short(app.i * STEP + a)) / STEP), k = wet(s.x, s.y), born = pop((ring * 1.35 - Math.abs(short(app.i * STEP)) / Math.PI) / .3), size = born * mix(.74, 1.12, soft(top)) * (1 + .1 * Math.sin(app.tap * Math.PI * 3) * app.tap); app.tap = Math.max(0, app.tap - dt * 2.4);
      app.thing.style.transform = `translate(${s.x - big / 2}px,${s.y - big / 2}px) scale(${Math.max(0, size)})`; app.thing.style.visibility = born > .01 ? 'visible' : 'hidden'; app.thing.classList.toggle('here', top > .9); live(app, top, blend(now.ink, next.ink, k), k);
      const d = app === now ? -side * p : app === next ? side * (1 - p) : 2, o = Math.abs(d) >= 1 ? 0 : soft(1 - Math.abs(d) * 2.3) * soft(words); app.since = o > .3 ? app.since + dt : 0;
      app.say.style.visibility = o > .005 ? 'visible' : 'hidden'; app.say.style.opacity = o; app.say.style.color = css(app.key === 'manilla' ? [38, 25, 0] : app.ink); app.say.style.transform = `translate(${d * R * .8}px,${phone ? 0 : y0 - H / 2 + (1 - soft(words)) * 30}px) scale(${1 - Math.abs(d) * .3})`; app.say.classList.toggle('on', o > .8); app.say.inert = o <= .8;
    }
    write(apps.find(app => app.key === 'pallow'));
  }
  /** One piece of the ring. It stands on the ring with its head outside. */
  function piece(x, y, angle, w, h, r, color, folder) {
    g.save(); g.translate(x, y); g.rotate(angle); r *= Math.min(w, h);
    if (folder > .02) { g.fillStyle = css(blend(color, BLACK, .22)); g.beginPath(); g.roundRect(-w / 2, -h * (.5 + .2 * folder), w * .5, h * .6, r); g.roundRect(-w / 2, -h * (.5 + .06 * folder), w, h * .7, r); g.fill(); g.fillStyle = css(WHITE, folder); g.beginPath(); g.roundRect(-w * .42, -h * .5, w * .84, h * .5, r * .6); g.fill(); }
    g.fillStyle = css(color); g.beginPath(); g.roundRect(-w / 2, -h * (.5 - .14 * folder), w, h * (1 - .14 * folder), r); g.fill(); g.restore();
  }
  /** What makes each one alive. */
  function live(app, top, ink, k) {
    const t = clock, busy = soft(top * 2 - 1), svg = app.thing.firstChild;
    if (app.key !== 'manilla') svg.setAttribute('fill', css(ink));
    if (app.key === 'moonwalk') svg.style.transform = `rotate(${Math.sin(t * 1.1) * 7 * busy}deg)`;
    if (app.key === 'pallow') { const say = (n, o) => .5 + .5 * Math.sin(t * n + o) * Math.sin(t * n * .37 + o * 2), tall = [84 - 40 * busy * say(5.2, 0), 48 + 36 * busy * say(6.1, 2)]; [...svg.children].forEach((b, i) => { b.setAttribute('y', 92 - tall[i]); b.setAttribute('height', tall[i]); }); app.name.querySelectorAll('b').forEach((b, i) => { b.style.transform = `scaleY(${1 + (i ? .22 : -.24) * busy * say(i ? 6.1 : 5.2, i * 2)})`; }); }
    if (app.key === 'next') { const since = t - hit, swing = since < .5 ? Math.sin(since / .5 * Math.PI) * -36 : Math.sin(t * 1.5) * 5; if (busy > .95 && since > 2.6 && shown > .95) hit = t; svg.firstChild.setAttribute('transform', `rotate(${swing * busy} 50 94)`); }
    // Away from its own room, Manilla's M wears a color, and another one with every turn of the ring.
    if (app.key === 'manilla') svg.firstChild.setAttribute('fill', css(blend(FOLDER[((Math.round(a / STEP) * 9 + 11) % COUNT + COUNT) % COUNT], WHITE, k && app !== apps[index(home)] ? k : app === apps[index(home)] ? 1 - k : 0)));
  }
  /** Pallow's sentence is written while you look, the way Pallow writes. */
  function write(app) {
    if (still) return; const text = [...about.pallow], n = app.since ? Math.min(text.length, Math.floor(Math.max(0, clock - Math.max(wrote, clock - app.since) - .25) * 26)) : 0; if (n === write.was) return; write.was = n;
    const rest = document.createElement('i'), mark = document.createElement('u'); rest.textContent = text.slice(n).join(''); app.p.replaceChildren(text.slice(0, n).join(''), mark, rest);
  }

  // Your hand turns the ring, around its middle. Let go, and the nearest app goes to the top.
  let grip = null, trail = []; const around = e => { const b = hall.getBoundingClientRect(); return Math.atan2(e.clientX - b.left - x0, -(e.clientY - b.top - y0)); };
  hall.addEventListener('pointerdown', e => { if (e.button || e.target.closest('a') || shown < .9) return; grip = { x: e.clientX, y: e.clientY, was: around(e), id: e.pointerId }; moved = false; trail = []; });
  addEventListener('pointermove', e => {
    if (!grip || e.pointerId !== grip.id) return; if (!moved && Math.hypot(e.clientX - grip.x, e.clientY - grip.y) > 6) { moved = held = true; hall.classList.add('held'); try { hall.setPointerCapture(e.pointerId); } catch { /* It still turns. */ } }
    if (!held) return; const at = around(e); a += short(at - grip.was); grip.was = at; trail.push([e.timeStamp, a]); trail = trail.filter(p => e.timeStamp - p[0] < 90); speed = trail.length > 1 ? clamp((trail.at(-1)[1] - trail[0][1]) / Math.max(8, trail.at(-1)[0] - trail[0][0]) * 1000, -14, 14) : 0; wake();
  });
  const settle = lean => { held = false; const now = a / STEP; target = Math.round(clamp(now + lean, now - 2, now + 2)) * STEP; if (still) { a = target; draw(0); } };
  const drop = () => { if (!grip) return; grip = null; if (held) { hall.classList.remove('held'); settle(speed * .16); setTimeout(() => { moved = false; }, 0); } };
  addEventListener('pointerup', drop); addEventListener('pointercancel', drop);
  hall.addEventListener('pointermove', e => { if (e.pointerType === 'touch') return; const b = hall.getBoundingClientRect(); pointer = { x: e.clientX - b.left, y: e.clientY - b.top }; }); hall.addEventListener('pointerleave', () => { pointer = null; });
  let rest; hall.addEventListener('wheel', e => { if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return; e.preventDefault(); const way = Math.sign(e.deltaX); held = true; a -= e.deltaX / 420; speed = 0; clearTimeout(rest); rest = setTimeout(() => settle(way * -.3), 130); wake(); }, { passive: false });
  hall.addEventListener('keydown', e => { const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!by) return; e.preventDefault(); const to = index(Math.round(-target / STEP) + by); go(to); apps[to].thing.focus({ preventScroll: true }); });

  measure(); draw(0); new ResizeObserver(() => { measure(); draw(0); }).observe(hall); document.fonts.ready.then(() => { measure(); draw(0); });
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) wake(); }).observe(el);
};
})();
