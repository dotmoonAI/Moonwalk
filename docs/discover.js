/* Discover. The apps stand on one ring that you turn with your hand. The ring is made of small pieces, and they become
   whatever the app in front is about: dots for Moonwalk, a voice for Pallow, folders for Manilla.
   The next app brings its world with it: it floods out from where it stands, and every piece it reaches changes. */
const Discover = (() => {
const still = matchMedia('(prefers-reduced-motion: reduce)').matches, TAU = Math.PI * 2, STEP = TAU / 4, EACH = 14;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), soft = k => { k = clamp(k); return k * k * (3 - 2 * k); }, mix = (a, b, k) => a + (b - a) * k, blend = (a, b, k) => a.map((v, i) => mix(v, b[i], k)), css = (c, o = 1) => `rgb(${c.map(Math.round).join(' ')} / ${o})`, short = a => a - TAU * Math.round(a / TAU);
/** A color by lightness, strength and angle, as the red, green and blue a canvas wants. */
function lch(l, c, h) {
  const a = c * Math.cos(h * Math.PI / 180), b = c * Math.sin(h * Math.PI / 180), L = (l + .3963377774 * a + .2158037573 * b) ** 3, M = (l - .1055613458 * a - .0638541728 * b) ** 3, S = (l - .0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * L - 3.3077115913 * M + .2309699292 * S, -1.2684380046 * L + 2.6097574011 * M - .3413193965 * S, -.0041960863 * L - .7034186147 * M + 1.707614701 * S].map(v => 255 * clamp(v <= .0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - .055));
}
const WHITE = [255, 255, 255], BLACK = [0, 0, 0], HUES = Array.from({ length: EACH * 4 }, (_, i) => (84 + i * 360 / (EACH * 4) * 3) % 360), FOLDER = HUES.map(h => lch(h > 50 && h < 120 ? .84 : .74, .165, h)), ROOM = HUES.map(h => lch(h > 50 && h < 120 ? .82 : .7, .16, h));

// Each world: its color, the color of its words, and what a piece of the ring is in it (width, height, roundness, color, folder or not).
const WORLDS = [
  { key: 'moonwalk', ground: BLACK, ink: WHITE, piece: (i, t, near) => { const s = 5 + 9 * (.5 + .5 * Math.sin(i * .56 - t * .9)) + 16 * near; return [s, s, .5, WHITE, 0]; } },
  { key: 'pallow', ground: WHITE, ink: BLACK, piece: (i, t, near, turned) => { const v = Math.abs(Math.sin(t * 2.1 + i * .7) * Math.sin(t * 1.3 - i * .31)) * (.55 + .45 * Math.sin(t * .8 + i * .12)); return [10, (14 + 62 * v + 74 * near) * (.4 + .6 * turned), .5, BLACK, 0]; } },
  { key: 'next', ground: [22, 22, 24], ink: WHITE, piece: (i, t, near) => [17 + 14 * near, 17 + 14 * near, .28, [92 + 90 * near, 92 + 90 * near, 98 + 90 * near], 0] },
  { key: 'manilla', ground: ROOM[0], ink: [38, 25, 0], piece: (i, t, near) => [62, 50 + 4 * near, .14, FOLDER[i], 1] },
];
const SHAPES = {
  pallow: '<svg viewBox="0 0 100 100"><rect class="a" x="24" y="8" width="21" height="92" rx="10.5"/><rect class="b" x="57" y="48" width="21" height="52" rx="10.5"/></svg>',
  next: '<svg viewBox="0 0 100 100"><g class="hammer"><rect x="43.500" y="30" width="13" height="70" rx="6.500"/><rect x="16" y="6" width="68" height="37" rx="11"/></g></svg>',
};

return function (el, L, orb, M) {
  const back = el.querySelector('.back').getContext('2d'), front = el.querySelector('.front').getContext('2d'), title = el.querySelector('h2'); title.textContent = L.discover;
  const about = { moonwalk: L.about, pallow: L.pallow, manilla: L.manilla, next: L.more }, called = { moonwalk: 'Moonwalk', pallow: 'Pallow', manilla: 'Manilla', next: L.next };
  const ways = { moonwalk: `<a class="way" href="moonwalk.html"><svg><use href="#m"/></svg><span></span></a><small></small>`, pallow: `<a class="way" href="/pallow"><i></i><span></span></a><small></small>`, manilla: `<span class="way"><span></span></span>`, next: '' };
  const make = (tag, name, html = '') => { const e = document.createElement(tag); e.className = name; e.innerHTML = html; el.append(e); return e; };
  const apps = WORLDS.map((world, i) => {
    const { key } = world, thing = make('button', 'thing', key === 'moonwalk' ? '<canvas></canvas>' : key === 'manilla' ? `<svg viewBox="${M.box}"><path d="${M.path}"/></svg>` : SHAPES[key]); thing.type = 'button'; thing.ariaLabel = called[key]; thing.onclick = () => { if (!moved) press(i); };
    const name = make('div', 'name', key === 'pallow' ? 'Pa<b></b><b></b>ow' : ''); if (key !== 'pallow') name.textContent = called[key]; name.ariaHidden = 'true'; name.translate = key === 'next';
    const words = make('div', 'words', `<p></p><div>${ways[key]}</div>`); words.dataset.app = key; words.querySelector('p').textContent = about[key];
    const way = words.querySelector('.way>span'), small = words.querySelector('small'); if (way) way.textContent = key === 'moonwalk' ? L.meet : key === 'pallow' ? L.meet.replace('Moonwalk', 'Pallow') : L.soon; if (small) small.textContent = key === 'moonwalk' ? L.free : L.soon;
    return { ...world, i, thing, name, words, tap: 0 };
  });
  const moon = orb(apps[0].thing.querySelector('canvas'));
  const pieces = Array.from({ length: EACH * 4 }, (_, i) => ({ i, at: Math.floor(i / EACH) * STEP + mix(.37, STEP - .37, i % EACH / (EACH - 1)), up: 0, v: 0 }));

  let W = 0, H = 0, R = 0, cx = 0, cy = 0, tilt = 0, far = 0, big = 0, unit = 1, sizes = [];
  let a = 0, speed = 0, target = 0, home = 0, opened = still ? 1 : 0, held = false, moved = false, awake = 1, turn = 0, wind = 0, room = WORLDS[3].ground, wanted = room, hue = 0, on = 0, seen = false, last = 0, clock = 0, pointer = null, hit = -9;

  function measure() {
    W = el.clientWidth; H = el.clientHeight; const phone = W <= 760, d = Math.min(devicePixelRatio || 1, 2);
    for (const g of [back, front]) { g.canvas.width = Math.round(W * d); g.canvas.height = Math.round(H * d); g.setTransform(d, 0, 0, d, 0, 0); }
    R = phone ? W * .36 : Math.min(W * .325, H * .68); tilt = phone ? .62 : .36; far = 1.95; cx = W / 2; cy = phone ? H * .42 : H * .435; unit = phone ? .62 : clamp(R / 460, .7, 1.25);
    big = phone ? Math.min(W * .43, H * .25) : Math.min(H * .33, W * .24);
    // The names are as big as the room between the apps at the sides allows.
    const pen = measure.pen ??= document.createElement('canvas').getContext('2d'); pen.font = `600 100px ${getComputedStyle(el).fontFamily}`;
    sizes = apps.map(app => { const wide = pen.measureText(app.key === 'pallow' ? 'Pallow' : app.name.textContent).width / 100 - .05 * called[app.key].length; return Math.min(phone ? W * .8 / wide : (2 * R - big * .62) * .95 / wide, phone ? 92 : H * .25); });
    apps.forEach((app, i) => { app.thing.style.width = app.thing.style.height = big + 'px'; app.name.style.fontSize = sizes[i] + 'px'; });
  }
  /** Where a spot on the ring is on the screen, and how big things are there. */
  function spot(angle, out = 1) { const z = Math.cos(angle), k = 1 / (1 - z * Math.sqrt(1 - tilt * tilt) / far), r = R * out; return { x: cx + Math.sin(angle) * r * k, y: cy + z * tilt * r * k, k, z }; }
  const FRONT = () => 1 / (1 - Math.sqrt(1 - tilt * tilt) / far), index = n => ((n % 4) + 4) % 4;

  function press(i) {
    if (i === index(home) && Math.abs(-a / STEP - home) < .3) { apps[i].tap = 1; if (i === 3) { hue = (hue + 5) % FOLDER.length; wanted = ROOM[hue]; } if (i === 2) strike(); wake(); return; }
    go(i);
  }
  /** The shorter way round. */
  function go(i) { const now = -a / STEP; let to = i + 4 * Math.round((now - i) / 4); target = -to * STEP; if (still) a = target; wake(); }
  function strike() { hit = clock; }

  function step(t) {
    const dt = clamp((t - last) / 1000, 0, .034); last = t; clock += dt;
    if (!held) { for (let n = 0; n < 4; n++) { speed += ((target - a) * 46 - speed * 11.2) * dt / 4; a += speed * dt / 4; } if (Math.abs(target - a) < .0004 && Math.abs(speed) < .002) { a = target; speed = 0; } }
    if (seen) opened = Math.min(1, opened + dt / 1.5);
    wind += (clamp(speed * .1, -.5, .5) - wind) * (1 - Math.exp(-dt * 9)); turn += (.05 + speed * .5) * dt * -1;
    room = blend(room, wanted, 1 - Math.exp(-dt * 7)); draw(dt); on = seen ? requestAnimationFrame(step) : 0;
  }
  function wake() { if (still) return draw(0); if (!on && seen) { last = performance.now(); on = requestAnimationFrame(step); } }

  function draw(dt) {
    const u = -a / STEP; if (Math.abs(u - home) >= 1) home = u > home ? Math.floor(u) : Math.ceil(u); if (Math.abs(u - home) > .999) home = Math.round(u);
    const side = u >= home ? 1 : -1, p = Math.abs(u - home), now = apps[index(home)], next = apps[index(home + side)], ground = w => w.key === 'manilla' ? room : w.ground;
    // The flood starts where the next app stands, and has reached every corner when it gets to the front.
    const from = spot(next.i * STEP + a), mid = { x: from.x, y: from.y - big * from.k / FRONT() * .5 }, reach = Math.max(Math.hypot(mid.x, mid.y), Math.hypot(W - mid.x, mid.y), Math.hypot(mid.x, H - mid.y), Math.hypot(W - mid.x, H - mid.y)), flood = p < .002 ? 0 : reach * 1.04 * clamp((p - .04) / .78) ** 1.5, wet = (x, y, edge = 70) => flood ? soft((flood - Math.hypot(x - mid.x, y - mid.y)) / edge + .5) : 0;
    back.clearRect(0, 0, W, H); front.clearRect(0, 0, W, H); back.fillStyle = css(ground(now)); back.fillRect(0, 0, W, H);
    glow(now, 1 - soft(p * 1.6)); if (flood) { back.fillStyle = css(ground(next)); back.beginPath(); back.arc(mid.x, mid.y, flood, 0, TAU); back.fill(); if (next.key === 'moonwalk') { back.save(); back.clip(); glow(next, soft(p * 1.6 - .6)); back.restore(); } }

    const arrive = 1 - (1 - opened) ** 3, lead = still ? 0 : (1 - arrive) * -3.9;
    const things = pieces.map(one => { const angle = one.at + a + lead, s = spot(angle); return { one, angle, s }; }).sort((m, n) => m.s.z - n.s.z);
    let touched = null, best = 1e9;
    if (pointer && !held) for (const { one, s } of things) { if (s.z < -.35) continue; const d = Math.hypot((pointer.x - s.x) / 1.1, (pointer.y - s.y + 26 * s.k * unit) * .75); if (d < best) { best = d; touched = one; } }
    if (best > 78 * unit) touched = null;
    if (index(home) === 3 && p < .02 && touched && best < 60 * unit) { hue = touched.i; wanted = ROOM[hue]; }
    for (const { one, angle, s } of things) {
      const gap = touched ? Math.abs(one.i - touched.i) : 99, to = touched ? Math.exp(-gap * gap / 5) * clamp(1.4 - best / (78 * unit)) : 0; one.v += ((to - one.up) * 240 - one.v * 17) * dt; one.up += one.v * dt;
      const k = wet(s.x, s.y), turned = Math.abs(Math.cos(angle)), A = now.piece(one.i, clock, one.up, turned), B = k ? next.piece(one.i, clock, one.up, turned) : A, grow = clamp(opened * 2.6 - 1.5 * (.5 - .5 * Math.cos(one.at)) - .1), pop = still ? 1 : grow >= 1 ? 1 : 1 + 2.7 * (grow - 1) ** 3 + 1.7 * (grow - 1) ** 2, size = s.k * unit * pop; if (pop <= .01) continue;
      // The hammer's blow runs around the ring.
      const late = clock - hit - Math.abs(short(one.at - 2 * STEP)) * .28, jump = late > 0 && late < .5 ? Math.sin(late / .5 * Math.PI) * 34 : 0;
      const w = mix(A[0], B[0], k), folder = mix(A[4], B[4], k), h = mix(A[1], B[1], k), face = mix(1, .42 + .58 * Math.abs(Math.cos(angle)), folder), color = blend(A[3], B[3], k), under = blend(ground(now), ground(next), k), dim = clamp(.5 + .5 * (s.z + .75)), g = s.z < -.02 ? back : front;
      paint(g, s.x, s.y - (jump + one.up * mix(7, 30, folder)) * s.k * unit, w * face * size, h * size, mix(A[2], B[2], k) * Math.min(w * face, h) * size, blend(under, color, dim), folder, wind * (folder ? .5 : .25));
    }

    for (const app of apps) {
      const angle = app.i * STEP + a + lead, s = spot(angle), k = s.k / FRONT(), size = big * k, k2 = wet(s.x, s.y - size / 2, 40), ink = blend(now.key === 'manilla' ? WHITE : now.ink, next.key === 'manilla' ? WHITE : next.ink, k2), here = clamp(1 - Math.abs(short(angle)) / STEP), show = clamp(opened * 2 - .3), st = app.thing.style;
      app.tap = Math.max(0, app.tap - dt * 2.4); const bump = 1 + .07 * Math.sin(app.tap * Math.PI * 3) * app.tap;
      st.transform = `translate(${s.x - big / 2}px,${s.y - big}px) rotate(${wind * -9 * (.4 + .6 * here)}deg) scale(${k * bump * soft(show)})`; st.opacity = mix(.62, 1, clamp(s.z + 1)); app.thing.classList.toggle('near', s.z > -.02); app.thing.classList.toggle('here', here > .9);
      live(app, here, ink, k2, dt);
      const d = app === now ? -side * p : app === next ? side * (1 - p) : 2, o = Math.abs(d) >= 1 ? 0 : soft(1 - Math.abs(d) * 2.1) * soft(opened * 2.4 - 1.2), phone = W <= 760, y = phone ? H * .125 : cy - sizes[app.i] * .93;
      app.name.style.visibility = app.words.style.visibility = o > .005 ? 'visible' : 'hidden'; if (o > .005) { app.name.style.opacity = app.words.style.opacity = o; app.name.style.color = app.words.style.color = css(app.ink); app.name.style.transform = `translate(${d * R * .9}px,${y}px) perspective(900px) rotateY(${d * 62}deg)`; app.words.style.transform = `translateY(${Math.abs(d) * 26}px)`; }
      app.words.classList.toggle('on', o > .8); app.words.inert = o <= .8;
    }
    title.style.color = css(wet(90, 50) > .5 ? next.ink : now.ink);
    return true;
  }
  /** Moonlight on the ground, only where the moon is in front. */
  function glow(app, k) { if (app.key !== 'moonwalk' || k <= 0) return; const s = spot(0), g = back.createRadialGradient(s.x, s.y - big * .5, big * .3, s.x, s.y - big * .5, big * 2.6); g.addColorStop(0, `rgb(120 122 130 / ${.36 * k * opened})`); g.addColorStop(.45, `rgb(80 82 90 / ${.13 * k * opened})`); g.addColorStop(1, 'rgb(60 60 70 / 0)'); back.fillStyle = g; back.fillRect(0, 0, W, H); }
  function paint(g, x, y, w, h, r, color, folder, lean) {
    g.save(); g.translate(x, y); g.transform(1, 0, -lean, 1, 0, 0);
    if (folder > .02) { const up = h * .2 * folder; g.fillStyle = css(blend(color, BLACK, .2)); g.beginPath(); g.roundRect(-w / 2, -h - up, w * .46, h * .6, r); g.roundRect(-w / 2, -h - up * .35, w, h * .7, r); g.fill(); g.fillStyle = css(WHITE, folder); g.beginPath(); g.roundRect(-w * .43, -h * 1.02, w * .86, h * .5, r * .6); g.fill(); }
    g.fillStyle = css(color); g.beginPath(); g.roundRect(-w / 2, -h * mix(1, .88, folder), w, h * mix(1, .88, folder), Math.min(r, w / 2, h / 2)); g.fill();
    if (folder > .02) { g.strokeStyle = css(blend(color, WHITE, .35), folder); g.lineWidth = Math.max(1, h * .02); g.beginPath(); g.moveTo(-w / 2 + r, -h * .88 + .5); g.lineTo(w / 2 - r, -h * .88 + .5); g.stroke(); }
    g.restore();
  }
  /** What makes each one alive. */
  function live(app, here, ink, k, dt) {
    const t = clock, busy = soft(here * 2 - 1);
    if (app.key === 'moonwalk') { awake += (soft(here * 2.4 - 1.2) - awake) * (still ? 1 : 1 - Math.exp(-dt * 7)); moon.draw(0, big * .5, awake, turn * 4, 0); app.thing.style.filter = ink[0] < 250 ? `invert(${(1 - ink[0] / 255) * (1 - awake)})` : ''; }
    if (app.key === 'pallow') { const say = (n, o) => .5 + .5 * Math.sin(t * n + o) * Math.sin(t * n * .37 + o * 2), tall = [92 - 44 * busy * say(5.2, 0), 52 + 40 * busy * say(6.1, 2)], bars = app.thing.querySelectorAll('rect'); bars.forEach((b, i) => { b.setAttribute('y', 100 - tall[i]); b.setAttribute('height', tall[i]); b.setAttribute('fill', css(ink)); }); app.name.querySelectorAll('b').forEach((b, i) => { b.style.transform = `scaleY(${1 + (i ? .22 : -.2) * busy * say(i ? 6.1 : 5.2, i * 2)})`; }); }
    if (app.key === 'next') { const since = t - hit, swing = since < .5 ? Math.sin(since / .5 * Math.PI) * -34 : Math.sin(t * 1.5) * 4; if (busy > .95 && since > 2.6 && seen) strike(); app.thing.firstChild.setAttribute('fill', css(ink)); app.thing.querySelector('.hammer').setAttribute('transform', `rotate(${swing * busy} 50 100)`); }
    // Away from its own room, Manilla's M wears a color, and another one with every turn of the ring.
    if (app.key === 'manilla') app.thing.querySelector('path').setAttribute('fill', css(blend(FOLDER[((Math.round(a / STEP) * 5 + 14) % 56 + 56) % 56], WHITE, soft(here * 2.2 - 1.1))));
  }

  // Your hand turns the ring. Let go, and the nearest app comes to the front.
  let grip = null, trail = [];
  el.addEventListener('pointerdown', e => { if (e.button || e.target.closest('a')) return; grip = { x: e.clientX, a, id: e.pointerId }; moved = false; trail = [[e.timeStamp, e.clientX]]; });
  addEventListener('pointermove', e => {
    if (!grip || e.pointerId !== grip.id) return; const far = e.clientX - grip.x;
    if (!moved && Math.abs(far) > 5) { moved = held = true; grip.x = e.clientX; grip.a = a; el.classList.add('held'); try { el.setPointerCapture(e.pointerId); } catch { /* It still turns. */ } }
    if (held) { a = grip.a + (e.clientX - grip.x) / (R * 1.15); trail.push([e.timeStamp, e.clientX]); trail = trail.filter(p => e.timeStamp - p[0] < 90); speed = trail.length > 1 ? (trail.at(-1)[1] - trail[0][1]) / Math.max(8, trail.at(-1)[0] - trail[0][0]) * 1000 / (R * 1.15) : 0; wake(); if (still) draw(0); }
  });
  const drop = () => { if (!grip) return; grip = null; if (held) { held = false; el.classList.remove('held'); const now = a / STEP; target = Math.round(clamp((a + speed * .22) / STEP, now - 2, now + 2)) * STEP; if (still) { a = target; draw(0); } setTimeout(() => { moved = false; }, 0); } };
  addEventListener('pointerup', drop); addEventListener('pointercancel', drop);
  el.addEventListener('pointermove', e => { if (e.pointerType === 'touch') return; const b = el.getBoundingClientRect(); pointer = { x: e.clientX - b.left, y: e.clientY - b.top }; }); el.addEventListener('pointerleave', () => { pointer = null; });
  let rest; el.addEventListener('wheel', e => { if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return; e.preventDefault(); held = true; const way = Math.sign(e.deltaX); a -= e.deltaX / (R * 1.1); speed = 0; clearTimeout(rest); rest = setTimeout(() => { held = false; target = Math.round(a / STEP - way * .3) * STEP; if (still) { a = target; draw(0); } }, 130); wake(); }, { passive: false });
  el.addEventListener('keydown', e => { const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!by) return; e.preventDefault(); go(index(Math.round(-target / STEP) + by)); apps[index(Math.round(-target / STEP))].thing.focus({ preventScroll: true }); });

  measure(); draw(0); new ResizeObserver(() => { measure(); draw(0); }).observe(el); document.fonts.ready.then(() => { measure(); draw(0); });
  // Without motion nothing draws again by itself, so it waits for the moon's picture once.
  if (still) { const come = setInterval(() => { if (moon.ready || !moon.gl) { clearInterval(come); draw(0); } }, 120); }
  new IntersectionObserver(([e]) => { seen = e.intersectionRatio > .3 || seen && e.isIntersecting; if (seen) wake(); }, { threshold: [0, .3] }).observe(el);
};
})();
