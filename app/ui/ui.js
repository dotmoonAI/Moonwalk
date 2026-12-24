import { CARD, FullMoon } from './full.js';
import { draw, loadMoon, resize, setBehind, lighter, readyCharge } from './glass.js';
import { gift, LEAVES, LENGTH, TIED } from './gift.js';
import { attend, converse, hearing, hush, level, load, microphones, play, pour, poured, recordings, stopListening, talking, tryMicrophone, useMicrophone, waitForName } from './sound.js';
import { choose, LINES, portuguese, t, translated } from './words.js';

const { invoke } = window.__TAURI__.core;
const { listen: on } = window.__TAURI__.event;
const $ = s => document.querySelector(s);
const wait = ms => new Promise(r => setTimeout(r, ms));
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Only in the Android app: how a phone does things differently. It is in android/app/src/main/assets/phone.js. */
const phone = window.PHONE;
const main = $('#main'), drop = $('#drop'), bar = $('#bar'), text = $('#text');

// ---------- liquid: every edge is its own spring, and the leading edge is quicker ----------

const spring = (v = 0) => ({ v, to: v, speed: 0, k: 300, c: 27 });
const shape = () => ({ e: [spring(), spring(), spring(), spring()], r: spring() });
const A = shape(), B = shape();
const edge = spring(0), dark = spring(.6);
// The listening moon. `lift` is how far it sits above the bar; when it is `free` it goes where x and y say.
const orb = { x: spring(), y: spring(), R: spring(), lift: spring(-20), awake: spring(), free: false, spin: 0 };
// The charge around it while a new version arrives, in hundredths.
const ring = { part: spring(), on: spring(), gulp: spring(), funnel: spring() };
let charging = null;
const springs = [...A.e, A.r, ...B.e, B.r, edge, dark, orb.x, orb.y, orb.R, orb.lift, orb.awake, ...Object.values(ring)];

function aim(s, value, k = 300, c = 27) { s.to = value; s.k = k; s.c = c; if (calm) { s.v = value; s.speed = 0; } wake(); }
function snap(s, value) { s.v = s.to = value; s.speed = 0; }

// It lives on one edge of the screen: top, left, right or bottom.
let side = 'top';
const sideways = () => side === 'left' || side === 'right';
const anchor = () => ({ top: [innerWidth / 2, 0], bottom: [innerWidth / 2, innerHeight], left: [0, innerHeight / 2], right: [innerWidth, innerHeight / 2] })[side];
const wall = () => ({ top: [0, 1, 0], bottom: [0, -1, innerHeight], left: [1, 0, 0], right: [-1, 0, innerWidth] })[side];

// When the window changes size the shapes move with that edge, exactly once,
// whether a new move or the resize event notices first.
let pinned = anchor(), told = '';
function recentre() {
  const now = anchor(), by = [now[0] - pinned[0], now[1] - pinned[1]];
  if (!by[0] && !by[1]) return;
  pinned = now;
  for (const s of [A, B]) s.e.forEach((e, i) => { e.v += by[i % 2]; e.to += by[i % 2]; });
  [orb.x, orb.y].forEach((s, i) => { s.v += by[i]; s.to += by[i]; });
  told = '';
}
function liveOn(where) { side = bar.dataset.side = where; pinned = anchor(); }

const around = (x, y, w, h) => [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
const middle = (w, h) => around(innerWidth / 2, innerHeight / 2, w, h);
/** A place on its edge of the screen. Without a gap it hangs from beyond the edge, so those corners never show. */
function dock(w, h, gap) {
  const [x, y] = anchor(), hung = gap === undefined, near = hung ? -24 : gap, far = hung ? 0 : gap;
  if (side === 'top') return [x - w / 2, near, x + w / 2, far + h];
  if (side === 'bottom') return [x - w / 2, y - far - h, x + w / 2, y - near];
  if (side === 'left') return [near, y - h / 2, far + w, y + h / 2];
  return [x - far - w, y - h / 2, x - near, y + h / 2];
}

/** Pours a shape into a new place. */
function flow(target, next, r, pace = 1) {
  recentre();
  const mid = i => (target.e[i].v + target.e[i + 2].v) / 2;
  const going = [(next[0] + next[2]) / 2 - mid(0), (next[1] + next[3]) / 2 - mid(1)];
  target.e.forEach((s, i) => {
    const leads = Math.abs(going[i % 2]) > 4 && (going[i % 2] > 0) === (i > 1);
    aim(s, next[i], (leads ? 400 : 235) * pace, (leads ? 32 : 26) * Math.sqrt(pace));
  });
  aim(target.r, r, 260 * pace, 30 * Math.sqrt(pace));
  report();
}

// How long a picture takes here. Too long, and it draws less, so there's time left to hear you.
let running = false, before = 0, took = 16, light = 0;
const onward = () => light > 1 ? setTimeout(() => requestAnimationFrame(frame), Math.min(50, took * .7)) : requestAnimationFrame(frame);
function wake() { if (!running) { running = true; before = performance.now(); requestAnimationFrame(frame); } }

function frame(now) {
  let left = Math.min(light ? .2 : .05, (now - before) / 1000); // fewer pictures, but never slower
  if (now - before < 1000) took += (Math.min(120, now - before) - took) * .05;
  if (took > 42 && light < 2) { if (++light === 1) lighter(); took = 16; }
  before = now;
  while (left > 0) {
    const t = Math.min(left, 1 / 240);
    for (const s of springs) { s.speed += ((s.to - s.v) * s.k - s.speed * s.c) * t; s.v += s.speed * t; }
    left -= t;
  }
  let moving = false;
  for (const s of springs) {
    if (Math.abs(s.to - s.v) < .04 && Math.abs(s.speed) < .4) { s.v = s.to; s.speed = 0; } else moving = true;
  }
  const sounding = waves();
  paint();
  if (moving || sounding) onward();
  else running = false;
}

function paint() {
  const a = A.e.map(s => s.v), b = B.e.map(s => s.v);
  if (!orb.free) { snap(orb.x, (a[0] + a[2]) / 2); snap(orb.y, a[1] - orb.lift.v); }
  const loud = calm ? 0 : level.now.you, R = Math.max(0, orb.R.v) * (1 + loud * (charging ? .07 : .16));
  draw({
    a, b, ra: Math.max(0, A.r.v), rb: Math.max(0, B.r.v), melt: 26, edge: Math.max(0, edge.v), wall: wall(), dark: dark.v,
    orb: [orb.x.v, orb.y.v, R, Math.min(1, Math.max(0, orb.awake.v))], sound: [calm ? 0 : performance.now() / 1000, loud, orb.spin, orb.free && !(charging && mode === 'listening') ? 0 : 1],
    ring: [ring.part.v, ring.on.v, ring.gulp.v, ring.funnel.v].map(v => Math.max(0, v / 100)), mouth: wall().slice(0, 2).map(v => -v),
  });
  $('#orb').style.cssText = R > 16 ? `visibility:visible;transform:translate(${orb.x.v - R}px,${orb.y.v - R}px);width:${2 * R}px;height:${2 * R}px` : 'visibility:hidden';
  for (const [el, e, r] of [[main, a, A.r.v], [drop, b, B.r.v]]) {
    const [w, h] = [e[2] - e[0], e[3] - e[1]];
    const s = el.style;
    s.visibility = w > 2 && h > 2 ? 'visible' : 'hidden';
    s.transform = `translate(${e[0]}px,${e[1]}px)`;
    s.width = `${Math.max(0, w)}px`; s.height = `${Math.max(0, h)}px`; s.borderRadius = `${Math.max(0, r)}px`;
  }
}

/** Tells Rust where the glass is going, so clicks elsewhere reach the app underneath. */
function report() {
  const rects = [A, B].map(s => s.e.map(e => Math.round(e.to))).filter(r => r[2] - r[0] > 2);
  const R = Math.round(orb.R.to + (charging && orb.R.to ? RING - 34 : 0));
  if (R > 2) {
    const [x, y] = orb.free ? [orb.x.to, orb.y.to] : [(A.e[0].to + A.e[2].to) / 2, A.e[1].to - orb.lift.to];
    rects.push(around(x, y, 2 * R, 2 * R).map(Math.round));
  }
  // On a phone an open island catches every touch, so one beside it can close it.
  const modal = !!phone && (!!dropped || mode === 'island' || mode === 'listening');
  const key = JSON.stringify([rects, modal]);
  if (key !== told) { told = key; invoke('solid', phone ? { rects, modal } : { rects }); }
}

// ---------- the listening moon ----------

/** It rises from behind the bar, and wakes from the logo's crescent into a full moon. */
function rise() {
  if (charging) return seat();
  if (orb.free) orb.free = false;
  if (orb.R.to < 1) { snap(orb.lift, -20); snap(orb.awake, 0); }
  aim(orb.lift, 16, 190, 17); aim(orb.R, 33, 190, 17); aim(orb.awake, 1, 26, 10);
  report();
}
function sink() {
  if (charging) return seat();
  if (orb.free) { aim(orb.R, 0, 260, 32); } else { aim(orb.lift, -24, 260, 30); aim(orb.R, 0, 320, 34); }
  aim(orb.awake, 0, 120, 22);
  report();
}

// ---------- a new version: the moon charges up, and the bar is drawn into its ring ----------

const RING = 50; // from the moon's middle to outside its ring
/** The moon's place while it charges: over the bar while you talk, beside it while there's something to read, and alone at the edge once the bar is gone. */
function seat() {
  const [nx, ny] = wall(), [x, y] = anchor(), [l, top, r, low] = A.e.map(e => e.to), over = mode === 'listening';
  const deep = charging.empty ? 0 : { top: low, bottom: innerHeight - top, left: r, right: innerWidth - l }[side];
  const to = over ? [(l + r) / 2, top - 22] : [x + nx * (deep + 14 + RING), y + ny * (deep + 14 + RING)];
  aim(orb.x, to[0], 130, 15); aim(orb.y, to[1], 130, 15); aim(orb.R, over ? 24 : 34, 170, 17); aim(orb.awake, 1, 30, 11);
  $('#orb').ariaLabel = t(over ? 'Stop listening' : 'Updating…');
  report();
  return to;
}
/** Where the bar goes in: the point of the ring that faces it. */
const mouth = ([x, y]) => { const [nx, ny] = wall(); return [x - nx * (RING - 4), y - ny * (RING - 4)]; };

/** The bar is drawn into the ring: its near end first, narrowing, then all of it. The ring swallows, and settles where the bar was. */
async function drawIn() {
  if (charging.empty) return seat();
  const mine = ++charging.turn, gone = () => charging?.turn !== mine, [nx, ny] = wall(), i = ny ? 1 : 0, first = nx + ny > 0 ? i + 2 : i, last = (first + 2) % 4;
  const at = mouth(seat());
  aim(dark, .55, 90, 19);
  show(main, ''); // it looks the way it did until it's gone
  if (!calm) await wait(ring.on.v < 50 ? 620 : 240);
  if (gone()) return;
  aim(edge, 0, 200, 26);
  aim(ring.funnel, 100, 130, 20);
  aim(A.e[first], at[i], 260, 27);
  if (!calm) await wait(200);
  if (gone()) return;
  aim(A.e[last], at[i], 78, 14);
  for (const e of [1 - i, 3 - i]) aim(A.e[e], at[1 - i] + (e > 1 ? 7 : -7), 66, 15);
  if (!calm) await wait(330);
  if (gone()) return;
  if (!calm) { snap(ring.gulp, 0); aim(ring.gulp, 100, 14, 7.4); [orb.x, orb.y][i].speed += (nx + ny) * 190; }
  if (!calm) await wait(120);
  if (gone()) return;
  charging.empty = true;
  bar.dataset.mode = 'idle';
  $('#words').textContent = '';
  bar.classList.remove('reply', 'thinking');
  const rest = mouth(seat());
  around(...rest, 0, 0).forEach((v, e) => snap(A.e[e], v));
  snap(A.r, 0);
  report();
}

/** News of the download, from 0 to 1. The first of it starts the charge. */
function charge(part) {
  if (!charging) startCharging();
  charging.part = part;
  if (charging.ready) aim(ring.part, part * 100, 26, 11);
}
async function startCharging() {
  const mine = charging = { part: 0, turn: 0, empty: false, ready: false }, from = moonAt();
  document.body.classList.add('charging');
  readyCharge();
  if (mode === 'listening') orb.free = true;
  else { orb.free = true; snap(orb.x, from[0]); snap(orb.y, from[1]); snap(orb.R, 8.5); snap(orb.awake, 0); }
  for (const s of Object.values(ring)) snap(s, 0);
  closeDrop();
  lookBehind();
  if (mode === 'idle' || mode === 'island' && !text.value) be('idle', ''); else seat();
  if (!calm) await wait(330);
  if (charging !== mine) return;
  aim(ring.on, 100, 130, 14);
  if (!calm) await wait(620);
  if (charging !== mine) return;
  mine.ready = true;
  charge(mine.part);
}
/** It arrived. Once you're done with whatever you're doing, the ring closes into the moon, and the moon goes to make room for the new one. */
async function charged() {
  charge(1);
  for (let idle = 0; ring.part.v < 99.5 || !charging.empty || mode !== 'idle' || working || talking(); idle++) {
    if (mode !== 'island' || text.value) idle = 0;
    if (idle > 25) closeIsland();
    await wait(250);
  }
  living = false;
  const [nx, ny] = wall();
  if (!calm) { snap(ring.gulp, 0); aim(ring.gulp, 100, 14, 7.4); }
  await wait(calm ? 300 : 620);
  aim(ring.on, 0, 170, 20);
  await wait(130);
  orb.R.speed += calm ? 0 : 230; wake();
  await wait(520);
  aim(orb.awake, 0, 60, 16);
  await wait(560);
  aim(orb.R, 0, 90, 18);
  aim(orb.x, orb.x.to - nx * 150, 70, 12); aim(orb.y, orb.y.to - ny * 150, 70, 12);
  await wait(420);
}
/** It didn't work out: the ring lets the bar go again. */
function uncharge() {
  charging = null;
  living = true;
  document.body.classList.remove('charging');
  $('#orb').ariaLabel = t('Stop listening');
  aim(ring.on, 0, 150, 22); aim(ring.funnel, 0, 90, 18); aim(ring.part, 0, 120, 22);
  show(main, 'bar');
  be(mode);
}

// ---------- the waves: Moonwalk on the left, you on the right ----------

const past = { moon: Array(40).fill(0), you: Array(40).fill(0) };
let beat = 0;
level.now = { moon: 0, you: 0 };
function waves() {
  const now = level.now = level();
  const live = talking() || hearing();
  if (!calm) orb.spin += (charging ? .014 : .003) + now.you * .012;
  if (++beat % 2 === 0) for (const who of ['moon', 'you']) { past[who].unshift(now[who]); past[who].pop(); }
  const calmYet = !live && past.moon.every(v => v < .02) && past.you.every(v => v < .02);
  const pen = $('#wave').getContext('2d');
  pen.font = '600 17px "Hanken Grotesk"';
  const words = Math.max(96, pen.measureText(text.placeholder).width);
  if (calmYet) for (const who of ['moon', 'you']) past[who].fill(0);
  for (const c of document.querySelectorAll('#wave, #meter, .s2 #said canvas')) {
    const tall = c.clientHeight > c.clientWidth, d = Math.min(devicePixelRatio, 2);
    const w = Math.max(c.clientWidth, c.clientHeight), h = Math.min(c.clientWidth, c.clientHeight);
    if (!w) continue;
    if (c.width !== c.clientWidth * d || c.height !== c.clientHeight * d) { c.width = c.clientWidth * d; c.height = c.clientHeight * d; }
    const g = c.getContext('2d');
    tall ? g.setTransform(0, d, d, 0, 0, 0) : g.setTransform(d, 0, 0, d, 0, 0);
    g.clearRect(0, 0, w, h);
    // While it listens, your voice runs along the island both ways, from the moon outwards.
    const both = mode === 'listening' && c.id === 'wave', hole = both ? words / 2 + 14 : 0;
    const gap = 6, n = Math.min(past.you.length, Math.floor((w / 2 - hole) / gap));
    for (let i = 0; i < n; i++) {
      for (const [who, side, ink] of [[both ? 'you' : 'moon', -1, both ? '#9fb8ff' : '#fff'], ['you', 1, '#9fb8ff']]) {
        const v = past[who][i], high = 3 + v * (h - 3) * (1 - i / n * .45), x = w / 2 + side * (hole + (i + .5) * gap);
        g.fillStyle = v > .02 ? ink : '#ffffff80';
        g.beginPath();
        g.roundRect(x - 1.5, (h - high) / 2, 3, high, 1.5);
        g.fill();
      }
    }
  }
  return !calmYet || live || orb.R.v > 1;
}

// ---------- views ----------

const show = (root, id) => root.querySelectorAll(':scope > .view').forEach(v => { const is = v.id === id; v.classList.toggle('on', is); v.inert = !is; });

async function lookBehind() {
  try { setBehind(await invoke('behind')); } catch { setBehind(null); }
  wake();
}

// Sizes of the bar. With a gap it floats free of the screen's edge. While it listens there is room above for the moon.
const MODES = {
  idle: { w: 216, row: 36, r: 18 },
  status: { w: 340, row: 40, r: 20 },
  words: { w: 440, row: 40, r: 26 },
  ask: { w: 440, row: 40, r: 28 },
  island: { w: 560, row: 62, r: 31, gap: 14 },
  listening: { w: 560, row: 62, r: 31, gap: 14, above: 48 },
};
let mode = 'idle', size = MODES.idle;
function be(next, words, pace = 1) {
  mode = next;
  const m = size = phone ? phone.mode(next) : MODES[next];
  if (charging && next === 'idle') { needsYou(false); attend(false); return drawIn(); }
  if (words !== undefined) { $('#words').textContent = words; bar.classList.toggle('reply', !!words); }
  bar.dataset.mode = next;
  bar.style.setProperty('--row', `${m.row}px`);
  if (next !== 'ask' && next !== 'words') needsYou(false);
  if (charging) { charging.turn++; charging.empty = false; show(main, 'bar'); aim(ring.funnel, 0, 80, 17); }
  const said = $('#words'), extras = $('#yesno');
  // Measure at the final width, whatever width the glass has right now.
  bar.style.width = `${m.w}px`;
  const h = m.row + said.offsetHeight + extras.offsetHeight;
  bar.style.width = '';
  const floating = m.gap !== undefined;
  const place = phone ? phone.place(m, h) : next === 'idle' && sideways() ? dock(40, 190) : dock(m.w, h, floating ? m.gap + (side === 'top' ? m.above || 0 : 0) : undefined);
  flow(A, place, floating && h > m.row ? 30 : m.r, pace);
  main.classList.toggle('hung', !floating && !phone);
  if (phone && next !== 'island' && next !== 'listening') invoke('unfocus');
  attend(next === 'listening');
  next === 'listening' ? rise() : sink();
  aim(edge, floating || phone ? 0 : 1, 260, 32);
  aim(dark, next === 'idle' || next === 'status' ? .93 : .5, 90, 19);
}

/** The moon on the bar turns into a "!". If you haven't noticed after a while, it nudges. */
let nudging = 0;
function needsYou(yes) {
  clearInterval(nudging);
  bar.classList.toggle('needs', yes);
  if (!yes || calm) return;
  nudging = setInterval(() => {
    const [x, y] = wall(), i = x ? 0 : 1, by = (x || y) * 260;
    A.e[i].speed += by; A.e[i + 2].speed += by;
    $('#mark path').animate([{ transform: 'none' }, { transform: 'scale(1.12,.8)', offset: .2 }, { transform: 'translateY(-5px) scale(.94,1.06)', offset: .5 }, { transform: 'scale(1.08,.9)', offset: .8 }, { transform: 'none' }], { duration: 620, easing: 'ease-in-out' });
    wake();
  }, 4000);
}

// ---------- opening ----------

let state;
async function opening() {
  resize();
  await document.fonts.ready;
  pinned = anchor();
  middle(0, 0).forEach((v, i) => snap(A.e[i], v));
  snap(dark, .93);
  await lookBehind();
  // A gift edition opens with the gift, once. Nothing shows Moonwalk's moon before that.
  const lang = localStorage.getItem('gift opened') ? null : await invoke('gift').catch(() => null);
  if (lang) useLanguage(lang === 'pt');
  else { show(main, 'splash'); flow(A, middle(184, 184), 92, .55); }
  const progress = v => $('#splash').style.setProperty('--load', `${v}%`);
  progress(18);
  const jobs = [invoke('start').then(s => { state = s; }), loadMoon(), ...['intro-1', 'intro-2', 'intro-3', 'intro-4', 'intro-5', 'hello-1', 'done', 'stopped', 'confirm', 'offline'].map(load)];
  let done = 0;
  jobs.forEach(j => j.catch(() => {}).then(() => progress(18 + 82 * ++done / jobs.length)));
  const loaded = Promise.all([Promise.allSettled(jobs), lang ? 0 : wait(1300)]);
  if (lang) await unwrap(loaded); else { await loaded; await wait(350); }
  state ||= { settings: { voice: true, met: false }, providers: [], error: 'offline' };
  useLanguage(state.portuguese);
  liveOn(state.settings.side || 'top');
  useMicrophone(state.settings.mic || '');
  if (!state.user) { grow('door'); await door(); }
  rehearse();
  if (phone && !phone.allowed.screen) await phone.ask();
  if (state.settings.met && !phone?.intro) return home();
  grow('intro');
  await intro();
}

/** The gift: tied up until you open it. Goes on once the moon is out and everything has loaded; the moon then flies to its place by itself. */
function unwrap(loaded) {
  const view = $('#gift'), canvas = $('#gift canvas');
  const draw = gift(canvas, $('#dotmoon'), $('#m'));
  show(main, 'gift');
  grow('gift');
  aim(dark, .93, 60, 16);
  if (phone) { const [, top, , low] = phone.card('gift'); view.style.height = `${low - top}px`; }
  return new Promise(go => {
    // Its own clock, which slows down with the glass on a slow device, so the two stay together.
    let time = -.45, opened = null, ready = false, left = false, last = performance.now();
    loaded.then(() => { ready = true; });
    const open = () => {
      if (opened !== null || time < TIED && !calm) return;
      opened = calm ? LEAVES : 0;
      localStorage.setItem('gift opened', 'yes');
      view.classList.add('open');
    };
    const key = e => { if (e.key === 'Enter' || e.key === ' ') open(); };
    $('#unwrap').onclick = canvas.onclick = open;
    addEventListener('keydown', key);
    requestAnimationFrame(function step(now) {
      const by = Math.min(.05, (now - last) / 1000);
      last = now;
      time += by;
      if (time > .55) view.classList.add('here');
      if (time > TIED || calm) view.classList.add('tied');
      if (opened !== null) opened = ready ? opened + by : Math.min(LEAVES, opened + by);
      if (opened >= LEAVES && ready && !left) {
        left = true;
        removeEventListener('keydown', key);
        if (!state?.user) main.classList.add('landing');
        go();
      }
      const landing = main.classList.contains('landing');
      if (opened >= LENGTH || left && !landing) { main.classList.remove('landing'); view.classList.remove('here', 'tied'); return; }
      const box = view.getBoundingClientRect(), to = $('#door .moon').getBoundingClientRect();
      draw(calm ? 3 : Math.max(0, time), opened, landing ? [to.x + to.width / 2 - box.x, to.y + to.height / 2 - box.y, to.width] : [box.width / 2, box.height * .36, 200]);
      requestAnimationFrame(step);
    });
  });
}

function grow(view) {
  aim(dark, .52, 60, 16);
  sink();
  phone ? flow(A, phone.card(view), 36, .5) : flow(A, middle(880, 560), 44, .5);
}

/** On a phone the island is a window of its own, which starts at rest around the camera. */
async function arrive() {
  resize();
  await document.fonts.ready;
  pinned = anchor();
  around(...phone.rest(), 0, 0).forEach((v, i) => snap(A.e[i], v));
  snap(dark, .93);
  state = await invoke('start');
  useLanguage(state.portuguese);
  await loadMoon().catch(() => {});
  show(main, 'bar');
  be('idle', '', .7);
  living = true;
  if (portuguese) rehearse(); else for (const clip of ['hello-1', 'done', 'confirm', 'offline']) load(clip).catch(() => {});
  await invoke('stage', { size: 'home' });
}

const PLAIN = { offline: 'I can’t reach the moon. Check your internet.' };
const plain = e => portuguese ? translated(String(e)) : PLAIN[e] || String(e);

// ---------- English or Portuguese ----------

let refill = () => {}; // writes the sign-in screen's own words again
/** Portuguese has no recordings, so Moonwalk says each line once, in its own voice, and keeps it here. */
async function record(name) {
  const key = `voice ${LINES[name]}`, kept = localStorage.getItem(key);
  if (kept) return Uint8Array.from(atob(kept), c => c.charCodeAt(0)).buffer;
  const sound = await invoke('speak', { text: LINES[name] });
  try { localStorage.setItem(key, btoa(Array.from(new Uint8Array(sound), b => String.fromCharCode(b)).join(''))); } catch {}
  return sound;
}
function useLanguage(yes) {
  if (!!yes === portuguese) return;
  choose(yes);
  hush();
  recordings(portuguese ? record : null);
  document.querySelectorAll('[data-lang]').forEach(b => { b.ariaChecked = String((b.dataset.lang === 'pt') === portuguese); });
}
/** Gets the lines ready, the ones it needs first in front. */
async function rehearse() {
  if (!portuguese || !state.user || !state.settings.voice) return;
  for (const name of Object.keys(LINES)) {
    if (state.settings.met && name.startsWith('intro') || phone && ['intro-4', 'intro-5', 'stopped'].includes(name)) continue;
    if (!portuguese || !await load(name).then(() => true, () => false)) return;
  }
}
document.querySelectorAll('[data-lang]').forEach(b => b.onclick = async () => {
  const yes = b.dataset.lang === 'pt';
  if (yes === portuguese) return;
  try { await invoke('set', { name: 'lang', value: b.dataset.lang }); } catch { return; }
  useLanguage(yes);
  refill();
  switches();
  guard();
  rehearse();
});

function door() {
  show(main, 'door');
  return new Promise(enter => {
    const fill = () => {
      const ways = state.providers || [];
      document.querySelectorAll('[data-provider]').forEach(b => { b.hidden = !ways.includes(b.dataset.provider); });
      $('#retry').hidden = ways.length > 0;
      $('#note').textContent = state.error ? plain(state.error) : t(ways.length ? 'Sign in to wake it up.' : 'No sign-in is switched on yet.');
      if (phone) grow('door');
    };
    refill = fill;
    fill();
    $('#retry').onclick = async () => { state = await invoke('start'); state.user ? enter() : fill(); };
    let asked = 0;
    const back = async note => {
      stopWaiting();
      await lookBehind();
      $('#note').textContent = note;
      grow('door');
      show(main, 'door');
    };
    document.querySelectorAll('[data-provider]').forEach(b => b.onclick = async () => {
      const mine = ++asked;
      if (phone) $('#note').textContent = t('Finish in your browser.');
      else waitOutside(() => back(t('Still signing in? Finish in your browser, or start again.')));
      try {
        state.user = await invoke('sign_in', { provider: b.dataset.provider });
        stopWaiting();
        if (outside) await landed();
        enter();
      } catch (e) {
        if (mine === asked && e !== 'replaced') back(plain(e));
      }
    });
    $('#leave').onclick = goodbye;
  });
}

// ---------- out of the way: a little moon that waits in the corner while you sign in ----------

let outside = false, hops = 0;
const corner = () => [innerWidth - 92, innerHeight - 92];
function free([x, y], R) {
  if (!orb.free) { snap(orb.x, x); snap(orb.y, y); }
  orb.free = true;
  aim(orb.R, R, 170, 17);
}
function waitOutside(back) {
  const [x, y] = [(A.e[0].v + A.e[2].v) / 2, (A.e[1].v + A.e[3].v) / 2];
  outside = true;
  show(main, '');
  free([x, y], 30);
  aim(orb.awake, 1, 30, 11);
  const to = corner();
  flow(A, around(...to, 0, 0), 0, .55);
  aim(orb.x, to[0], 70, 15); aim(orb.y, to[1], 70, 15);
  report();
  clearInterval(hops);
  if (!calm) hops = setInterval(() => { orb.y.k = 210; orb.y.c = 11; orb.y.speed = -640; wake(); }, 2600);
  $('#orb').classList.add('waiting');
  $('#orb').ariaLabel = t('Back to signing in');
  $('#orb').onclick = back;
}
function stopWaiting() { clearInterval(hops); $('#orb').classList.remove('waiting'); $('#orb').onclick = null; }
/** You're in: one happy jump before it moves on. */
async function landed() {
  outside = false;
  orb.y.k = 120; orb.y.c = 11; orb.y.speed = -1500;
  wake();
  await wait(620);
}

/** Pulls itself off the screen's edge, looks at you once, wanes, and is gone. */
async function goodbye() {
  living = false;
  turn++;
  hush(); closeEars(); stopWaiting(); waitForName(null);
  closeDrop();
  show(main, '');
  const from = [(A.e[0].to + A.e[2].to) / 2, (A.e[1].to + A.e[3].to) / 2], [nx, ny] = wall();
  const big = A.e[2].to - A.e[0].to > 600; // leaving from the sign-in window
  const to = big ? from : [from[0] + nx * 86, from[1] + ny * 86];
  free(from, 32);
  aim(orb.awake, 1, 60, 15);
  flow(A, around(...from, 0, 0), 0, big ? .8 : .6);
  aim(edge, 0, 200, 28);
  aim(orb.x, to[0], 120, 13); aim(orb.y, to[1], 120, 13);
  await wait(950);
  aim(orb.awake, 0, 60, 16);
  await wait(620);
  aim(orb.R, 0, 90, 18);
  if (!big) { aim(orb.x, from[0] - nx * 90, 70, 12); aim(orb.y, from[1] - ny * 90, 70, 12); }
  await wait(480);
  invoke('quit');
}

// ---------- Moonwalk's cursor ----------

// The logo is a disc with a round bite and rounded horns. As `point` grows from 1, its back is drawn
// out into a tip and it becomes an arrow. The tip is at 0,0. Same shape as cursor.rs and the website.
const LOGO = { bite: [.3693441604, -.3875789224], rb: .8278899767, horn: .1023407383 };
function cursorPath(point, r, turn) {
  const h = LOGO.horn, rb = LOGO.rb, L = Math.hypot(...LOGO.bite), Rk = 1 - h, rk = rb + h, a = (Rk * Rk - rk * rk + L * L) / (2 * L), b = Math.sqrt(Rk * Rk - a * a);
  const t = Math.max(point, 1.0001), ct = t * (1 - h), al = Math.acos(1 / t), cs = Math.cos(turn), sn = Math.sin(turn), top = ct + h;
  const f = (x, y) => { x += top; return ((x * cs - y * sn) * r).toFixed(2) + ' ' + ((x * sn + y * cs) * r).toFixed(2); };
  const arc = (q, sweep, x, y) => `A${(q * r).toFixed(2)} ${(q * r).toFixed(2)} 0 0 ${sweep} ${f(x, y)}`;
  const c = -Math.cos(al), s = Math.sin(al), hx = a / Rk, hy = b / Rk, bx = L + (a - L) / rk * rb, by = b / rk * rb;
  return `M${f(-ct + h * c, -h * s)}L${f(c, -s)}${arc(1, 1, hx, -hy)}${arc(h, 1, bx, -by)}${arc(rb, 0, L - rb, 0)}${arc(rb, 0, bx, by)}${arc(h, 1, hx, hy)}${arc(1, 1, c, s)}L${f(-ct + h * c, h * s)}${arc(h, 1, -ct - h, 0)}${arc(h, 1, -ct + h * c, -h * s)}Z`;
}
const cursorIn = svg => ({
  point: 0, run: 0,
  draw() {
    const p = this.point, rest = Math.atan2(LOGO.bite[1], LOGO.bite[0]), lean = rest + (1.02 - rest) * p, r = 16 * (1.15 - .15 * p), off = (p - 1) * r;
    const path = svg.querySelector('path');
    path.setAttribute('d', cursorPath(1 + 1.02 * p, r, lean));
    path.setAttribute('transform', `translate(${Math.cos(lean) * off} ${Math.sin(lean) * off})`);
  },
  over(ms, frame) {
    const run = ++this.run, start = performance.now();
    const tick = now => { if (run !== this.run) return; const t = Math.min(1, Math.max(0, (now - start) / ms)); frame(t); if (t < 1) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  },
  /** 1 grows the point, 0 turns it back into the moon. */
  aim(to, ms = 600) {
    const from = this.point;
    this.over(ms, t => { this.point = from + (to - from) * t * t * t * (t * (t * 6 - 15) + 10); this.draw(); });
  },
  tap() {
    svg.querySelector('circle').animate([{ r: '5px', opacity: .8 }, { r: '35px', opacity: 0 }], { duration: 550, easing: 'cubic-bezier(.2,.7,.3,1)' });
  },
});
const ownCursor = cursorIn($('#own'));

// ---------- the intro ----------

async function intro() {
  const stage = $('#intro'), line = $('#line'), own = $('#own'), yours = $('#yours'), week = $('#week');
  let skipped = false, skip;
  const skipping = new Promise(r => { skip = () => { skipped = true; hush(); r(); }; });
  $('#skip').onclick = skip;
  const esc = e => { if (e.key === 'Escape') skip(); };
  addEventListener('keydown', esc);
  const pause = ms => Promise.race([wait(ms), skipping]);
  // The recorded lines talk about a mouse and a keyboard, so a phone says its own.
  const own4 = t('Touch the screen, and I let go.'), own5 = t('I live up here. Tap me when you need me.');
  const fresh = new Map(phone && state.settings.voice ? [own4, own5].map(words => [words, invoke('speak', { text: words }).catch(() => null)]) : []);
  const aloud = async words => { const sound = await Promise.race([fresh.get(words), wait(2500)]); sound ? await play(sound) : await wait(2400); };
  // A Portuguese line may still be on its way the first time. The scene goes on without it.
  const recorded = async name => { if (!portuguese || await Promise.race([load(name).then(() => true, () => false), wait(2500)])) await play(name); else await wait(2400); };
  const scene = async (n, words, act, quiet) => {
    if (skipped) return;
    stage.className = `view on s${n}`;
    line.className = '';
    line.replaceChildren(...words.split(' ').map((w, i) => Object.assign(document.createElement('span'), { textContent: w + ' ', style: `transition-delay:${i * 95}ms` })));
    line.offsetWidth;
    line.className = 'in';
    const voice = fresh.has(words) ? aloud(words).catch(() => {}) : state.settings.voice && !quiet ? recorded(`intro-${n}`).catch(() => {}) : wait(2400);
    wake();
    await Promise.race([Promise.all([voice, act?.()]), skipping]);
    await pause(380);
  };
  const place = (el, x, y) => { el.style.translate = `${x}px ${y}px`; };
  // Where the calendar sits inside the window
  const left = 880 - 52 - 600, col = (600 - 24 + 7) / 5;
  const spot = c => phone ? phone.cell(c) : [left + 12 + col * c + 60, 50 + 12 + 28 + 7 + 74 + 30];
  const you = phone ? [[innerWidth, 420], [spot(3)[0], spot(3)[1] + 96], [spot(3)[0] + 14, spot(3)[1] + 70]] : [[900, 600], [560, 250], [640, 180]];
  own.style.transition = yours.style.transition = 'opacity .4s,translate .75s cubic-bezier(.3,.7,.2,1),scale .4s';

  $('#said span').textContent = '';
  stage.classList.remove('gone'); week.className = '';
  ownCursor.run++; ownCursor.point = 0; ownCursor.draw();
  place(own, ...(phone ? [44, 140] : [94, 182])); place(yours, ...you[0]);
  show(main, 'intro');
  await pause(500);
  await scene(1, t('Hey. I’m Moonwalk.'));
  await scene(2, t('Say what you want done. Out loud, or typed.'), async () => {
    for (const c of t('Move my dentist to Friday')) { if (skipped) return; $('#said span').textContent += c; await pause(62); }
  });
  await scene(3, t('I do it on your screen, with a cursor of my own.'), async () => {
    await pause(250); ownCursor.aim(1); place(own, ...spot(3)); await pause(850);
    ownCursor.tap();
    week.classList.add('held'); await pause(200);
    place(own, ...spot(4)); week.classList.add('moved'); await pause(900);
    week.classList.remove('held'); ownCursor.tap(); await pause(250); ownCursor.aim(0); place(own, spot(4)[0] + 16, spot(4)[1] + 16);
  });
  await scene(4, phone ? own4 : t('Grab the mouse, and I let go.'), async () => {
    ownCursor.aim(1); place(own, spot(2)[0], spot(2)[1] + 60); place(yours, ...you[1]); await pause(750);
    stage.classList.add('gone'); place(yours, ...you[2]);
  }, !!phone);
  if (!skipped) {
    // The last line plays while the whole window pours itself into the top of the screen.
    await scene(5, phone ? own5 : t(side === 'top' ? 'I live up here.' : 'I live over here.'), async () => {
      await pause(1150);
      for (const key of document.querySelectorAll('kbd')) { key.classList.add('down'); await pause(430); }
      await pause(250);
    }, !!phone || side !== 'top');
  }
  removeEventListener('keydown', esc);
  document.querySelectorAll('kbd').forEach(k => k.classList.remove('down'));
  if (!state.settings.met) { state.settings.met = true; invoke('set', { name: 'met', value: true }).catch(() => {}); }
  await home();
}

/** The window melts into the notch, and the app stops covering the screen. */
let living = false;
async function home() {
  show(main, 'bar');
  be('idle', '', .4);
  await wait(1250);
  await invoke('stage', { size: 'home' });
  if (phone) return; // from here on the island is its own window
  living = true;
  outside = false;
  if (!state.settings.voice) box('', true);
  if (typeof state.settings.free !== 'boolean') await askToListen();
  guard();
  if (!window.shortcutWorks) return caption(t('Another app is using Ctrl + Shift + Space, so tap me instead.'), 4500);
  if (state.settings.voice) { play('hello-1').catch(() => {}); wake(); }
  await openIsland(state.user?.name ? t('Hey, {}. What are we doing?', state.user.name) : t('Hey. What are we doing?'), false);
}
addEventListener('resize', () => { recentre(); resize(); if (phone && living) again(); report(); paint(); wake(); });
/** Settles where it belongs now, such as after the phone was turned. */
function again() { if (dropped) closeDrop(); be(mode); }

// ---------- talking to it ----------

let turn = 0; // whichever request or recording is newest wins
let working = false;
let byHand = false; // whether you typed the last request or said it

function goButton() { $('#go').dataset.is = text.value.trim() ? 'send' : mode === 'listening' ? 'halt' : 'mic'; $('#go').ariaLabel = t({ send: 'Send', halt: 'Stop listening', mic: 'Talk' }[$('#go').dataset.is]); }

async function openIsland(hint = t('What do you want done?'), hear = true) {
  closeDrop();
  await lookBehind();
  text.value = '';
  if (hear) hearYou();
  else { text.placeholder = hint; be('island', ''); goButton(); }
  await invoke('focus').catch(() => {});
  if (!phone) text.focus(); // on a phone that would bring up the keyboard
}

let request = 0; // the one being worked on
let asked = Promise.resolve(); // it, until its very end
/** Drops whatever is going on. */
function letGo() {
  turn++;
  if (!working) return;
  working = false;
  invoke('more', { id: request, text: '', done: true });
  invoke('stop');
}

/** A few words in the middle of the island while it listens: the end of what it heard, or what it is doing. */
function murmur(words, tail) {
  const all = words.split(/\s+/);
  let short = words;
  while (tail && short.length > 30 && all.length > 1) { all.shift(); short = `…${all.join(' ')}`; }
  text.placeholder = short;
  wake();
}

/** The time where you are, in words. A phone adds this by itself, with its battery and the weather. */
const clock = () => phone ? {} : { time: new Date().toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }) };
/** Opens the line to its live voice early, so it is there by the time you are done. */
const warm = () => invoke('warm', clock()).catch(() => {});

// ---------- one long conversation ----------

/** Hears you without being called. A phone only does while you two are talking. */
const always = () => !phone && living && state.settings.free === true;
let ears = null, joining = null;
let passing = Promise.resolve(), deaf = 0;
/** Voices that turned out to be about something else, one after the other. After a few it stops passing them on for a while. */
let ignored = 0, resting = 0;
const rests = () => always() && performance.now() < resting && mode !== 'listening';

/** What you say goes to whatever it is working on, and starts something new when there is nothing. All in order. */
const pass = more => { passing = passing.then(() => give(more)).catch(() => {}); };
async function give({ bytes, ...more }) {
  if (bytes) more.bytes64 = btoa(String.fromCharCode(...bytes));
  if (working && request !== deaf) {
    if (await invoke('talk', { id: request, ...more })) return;
    // It was just finishing. If it goes on without a live line instead, it can't listen as well.
    const id = request;
    await Promise.race([asked, wait(1200)]);
    if (working && request === id) deaf = id;
  }
  if (working || !more.speech) return;
  byHand = false;
  begin(Date.now(), '');
  await invoke('talk', { id: request, ...more });
}
const hears = {
  start() {
    hears.off = rests();
    if (hears.off) return;
    if (talking()) hush(); // you have the word
    clearTimeout(closing);
    if (!working) warm();
    wake();
  },
  sound(bytes, speech) { if (!hears.off) pass({ bytes, speech }); },
  breath() { if (!hears.off) pass({ breath: true }); },
  still() {
    if (hears.off) return;
    pass({ end: true });
    if (mode === 'listening') { aim(orb.awake, 0, 40, 13); passing.then(() => { if (mode === 'listening') working ? thinking() : be('idle', ''); }); }
    letEars();
  },
};
async function openEars() {
  if (ears) return;
  joining ||= converse(hears, phone ? null : bytes => invoke('voice', bytes)).then(e => { ears = e; });
  try { await joining; } finally { joining = null; }
}
function closeEars() { clearTimeout(closing); ears = null; stopListening(); }
let closing = 0;
/** You can just go on talking for a while. After that it only keeps listening if you want it to. */
function letEars() {
  clearTimeout(closing);
  if (!always()) closing = setTimeout(() => { working || mode !== 'idle' ? letEars() : closeEars(); }, 8000);
}

/** Your turn to talk. A question it just asked stays in sight. */
async function hearYou(question = '') {
  const mine = ++turn;
  hush();
  const type = hint => { text.placeholder = question ? t('Your answer') : hint; be('island', question); goButton(); if (question) giveUp(mine); };
  if (phone && !phone.allowed.mic) { type(t('What do you want done?')); return phone.typing(); }
  text.placeholder = t('Listening');
  be('listening', question);
  ignored = resting = 0;
  if (!phone) text.focus(); // typing always works, even now
  try { await openEars(); } catch {
    if (mine === turn) { type(t('No microphone. Type to me instead.')); phone?.typing(); }
    return;
  }
  if (mine !== turn) return;
  goButton();
  await wait(9000);
  if (mine === turn && mode === 'listening' && !ears?.going) type(t('What do you want done?'));
}

function thinking() {
  $('#status').textContent = t('Thinking');
  bar.classList.add('thinking');
  be('status', '');
}

/** Something you typed. While it is at work that joins in, and otherwise it starts something. */
async function send(words) {
  hush();
  text.value = '';
  text.blur();
  const id = request;
  thinking();
  if (working && request !== deaf && await invoke('talk', { id, text: words }).catch(() => false)) return;
  if (id !== request) return;
  letGo();
  begin(Date.now(), words);
}

/** Works on something until it is done and you are quiet. Without words it is what you are saying, and the rest of it follows. */
async function begin(id, words) {
  const mine = ++turn, before = asked;
  request = id;
  working = true;
  live = 0;
  let answer, failed;
  asked = before.then(() => invoke('ask', { id, text: words, ...clock() })).then(a => { answer = a; }, e => { failed = String(e); });
  await asked;
  if (request !== id || !working) return;
  working = false;
  bar.classList.remove('thinking');
  letEars();
  const showing = mode === 'listening' || mode === 'island';
  // That was about something else, so it stays out of it.
  if (answer?.silent || failed === 'unheard' && !showing) {
    if (failed !== 'unheard' && ++ignored > 3) resting = performance.now() + Math.min(180, 20 * 3 ** (ignored - 4)) * 1000;
    if (!showing && mode !== 'idle') be('idle', '');
    return;
  }
  ignored = 0;
  if (mine !== turn && showing) return; // you opened it again for something new
  if (failed === 'stopped' || failed === 'declined') { hush(); return be('idle', ''); }
  if (failed === 'unheard') { be('island', ''); text.placeholder = t('Sorry, say that again?'); return goButton(); }
  if (failed === 'grabbed' && phone) return caption(t('You’ve got it. I’ve stopped.'), 1800);
  if (failed === 'grabbed') { clip('stopped'); return caption(t('You’ve got the mouse. I’ve stopped.'), 2600); }
  // Nobody called it, so it says this once and not after every word somebody says.
  if (failed && !byHand && always()) resting = performance.now() + 600_000;
  if (failed === 'offline') clip('offline');
  if (failed) return caption(plain(failed), 6000, true);
  let { said } = answer;
  const aloud = !!live; // you heard it already
  if (aloud) saying = poured();
  if (!said) { clip('done'); said = t('Done.'); }
  // A question waits for your answer instead of closing on you.
  const asks = /\?[^\p{L}\p{N}]*$/u.test(said);
  if (!boxed()) return caption(said, asks ? 900 : aloud ? 2200 : 1400 + said.length * 45, false, asks);
  box(said, !asks);
  if (asks) await yourTurn(''); else if (mode !== 'idle') be('idle', '');
}

/** With Live Speaking off, its words go to a little box you can put anywhere. */
const boxed = () => !phone && !state.settings.voice;
const box = (words, over = false) => invoke('words', { text: words, over }).catch(() => {});

/** Your turn, the way you talked to it last: by voice or by hand. */
async function yourTurn(question) {
  if (!byHand) return hearYou(question);
  const mine = ++turn;
  text.value = '';
  text.placeholder = t('Your answer');
  be('island', question);
  goButton();
  if (phone) return phone.typing();
  await invoke('focus').catch(() => {});
  if (mine === turn) text.focus();
}
/** No answer is fine too. */
async function giveUp(mine) {
  await wait(12000);
  if (mine === turn && mode === 'island' && !text.value) closeIsland();
}

const clip = name => { if (state.settings.voice) { play(name).catch(() => {}); wake(); } };

let saying = Promise.resolve(); // the newest spoken line
function speak(words) {
  if (!state.settings.voice) return;
  const mine = turn;
  saying = invoke('speak', { text: words }).then(b => { if (mine === turn) { wake(); return play(b); } }).catch(() => {});
}

let live = 0; // whether you heard its own voice in this one
/** Its words, growing while it says them. */
async function sayingNow(words) {
  if (boxed()) return box(words);
  const mine = turn;
  bar.classList.remove('thinking');
  if (mode !== 'words') {
    if (sayingNow.busy) { sayingNow.next = words; return; }
    sayingNow.busy = true;
    sayingNow.next = words;
    await lookBehind();
    sayingNow.busy = false;
    words = sayingNow.next;
    if (mine !== turn || !working) return;
    $('#status').textContent = '';
  }
  be('words', words);
}

/** Shows words under the bar, then tidies itself away. */
async function caption(words, least, needs = false, asks = false) {
  const mine = turn;
  if (mode !== 'words') await lookBehind();
  $('#status').textContent = '';
  be('words', words);
  needsYou(needs);
  await Promise.all([wait(least), Promise.race([saying, wait(30000)])]);
  await wait(asks ? 150 : 500);
  if (asks) { if (mine === turn && mode === 'words') await yourTurn(words); return; }
  // Still reading? It waits until the mouse leaves. A mouse that never moves may not be there any more: the bar can shrink away from under it.
  if (mine === turn && mode === 'words' && !phone && main.matches(':hover')) await Promise.race([new Promise(r => main.addEventListener('mouseleave', r, { once: true })), wait(8000 + words.length * 60)]);
  if (mine === turn && mode === 'words') be('idle', '');
}

function closeIsland() { letGo(); text.blur(); if (!always()) closeEars(); be('idle', ''); if (boxed()) box('', true); }

function summon() {
  if (!living) return;
  if (working) return invoke('stop');
  mode === 'island' || mode === 'listening' ? closeIsland() : openIsland();
}

on('moon', ({ payload: p }) => {
  if (phone?.heard(p)) return;
  if (p.kind === 'summon') return summon();
  if (p.kind === 'named') { if (living && mode !== 'listening') working ? invoke('stop') : openIsland(); return; }
  if (p.kind === 'charge') return charge(p.part);
  if (p.kind === 'news') { news.push(translated(p.text)); return tellNews(); }
  if (!working) return;
  if (p.kind === 'heard') { if (mode === 'listening') murmur(p.text, true); return; }
  if (p.kind === 'sound') { if (state.settings.voice) { live = 1; pour(Uint8Array.from(atob(p.bytes64), c => c.charCodeAt(0))); wake(); } return; }
  if (p.kind === 'saying') return p.held && !boxed() ? undefined : sayingNow(p.text);
  // Still listening: it only says what it is up to.
  if (mode === 'listening') { if (p.kind === 'doing') murmur(translated(p.text)); return; }
  if (p.kind === 'thinking') bar.classList.add('thinking');
  // While it talks, its words stay, with what it is doing above them.
  if (p.kind === 'doing') { closeDrop(); bar.classList.remove('thinking'); $('#status').textContent = translated(p.text); if (mode !== 'status' && !(mode === 'words' && talking())) be('status', ''); }
  if (p.kind === 'say') { speak(p.text); boxed() ? box(p.text) : $('#status').textContent = p.text; }
  if (p.kind === 'ask') { bar.classList.remove('thinking'); $('#status').textContent = t('Your call'); clip('confirm'); lookBehind().then(() => { be('ask', translated(p.text)); needsYou(true); if (!phone) { invoke('focus'); $('#no').focus(); } }); }
});

const news = [];
/** Something you asked to be told about has happened. It waits until you are done talking to it. */
async function tellNews() {
  if (tellNews.busy) return;
  tellNews.busy = true;
  while (news.length) {
    if (!living || mode !== 'idle' || working || dropped) { await wait(700); continue; }
    const words = news.shift();
    speak(words);
    if (boxed()) { box(words, true); await wait(1500); } else await caption(words, 15000);
  }
  tellNews.busy = false;
}

/** A question of its own, before there is any work. */
let asking = null;
async function askToListen() {
  await lookBehind();
  $('#status').textContent = t('Your call');
  be('ask', t('Want to just talk, without calling me first? Whenever somebody speaks, I’d send what they say and what’s on your screen to the AI, to see if it’s for me.'));
  needsYou(true);
  const yes = await new Promise(done => { asking = done; });
  asking = null;
  state.settings.free = yes;
  await invoke('set', { name: 'free', value: yes }).catch(() => {});
}

const answer = yes => { if (asking) return asking(yes); invoke('answer', { yes }); $('#status').textContent = t(yes ? 'On it' : 'Leaving it'); be('status', ''); };
$('#yes').onclick = () => answer(true);
$('#no').onclick = () => answer(false);
$('#open').onclick = summon;
$('#row').onsubmit = e => {
  e.preventDefault();
  if (mode !== 'island' && mode !== 'listening') return;
  if (text.value.trim()) { byHand = true; send(text.value.trim()); }
  else if (mode === 'listening' && ears?.going) ears.still();
  else if (mode === 'listening') { text.placeholder = t('What do you want done?'); be('island', ''); goButton(); }
  else hearYou();
};
// Start typing and it makes room.
text.oninput = () => {
  if (text.value.length === 1) warm();
  if (mode === 'listening') { turn++; text.placeholder = t('What do you want done?'); be('island'); }
  hush();
  goButton();
};
$('#orb').addEventListener('click', () => { if (!living) return; if (mode === 'listening') closeIsland(); else if (charging && mode === 'idle') summon(); });
addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !living) return;
  if (dropped) return closeDrop();
  if (mode === 'ask') return answer(false);
  if (['island', 'listening', 'words'].includes(mode)) closeIsland();
});

// ---------- the drop: options and usage ----------

let dropped = null;
const PANEL = { options: 566, usage: 300, mic: 0, memory: 0 };
/** The middle of the moon on the bar. */
function moonAt() {
  const [l, t, r, b] = A.e.map(e => e.to), row = size.row / 2;
  if (sideways()) return [side === 'left' ? 20 : r - 44 + (r > innerWidth ? 0 : 24), t + 25];
  return [l + (mode === 'island' ? 28 : 25), side === 'bottom' ? innerHeight - (b > innerHeight ? 0 : 14) - row : (t < 0 ? 0 : t) + row];
}
/** How tall something next to the bar can be before the screen ends. */
function room() {
  const [, t, , b] = A.e.map(e => e.to), end = phone ? 28 : 10;
  return side === 'top' ? innerHeight - b - 12 - end : side === 'bottom' ? t - 12 - end : innerHeight - 2 * end;
}
/** Next to the bar, on the side that faces the screen. `along` is how far from its middle. */
function beside(w, h, along = 0) {
  const [l, t, r, b] = A.e.map(e => e.to), [x, y] = anchor();
  h = Math.min(h, room());
  if (side === 'top') return [x + along - w / 2, b + 12, x + along + w / 2, b + 12 + h];
  if (side === 'bottom') return [x + along - w / 2, t - 12 - h, x + along + w / 2, t - 12];
  if (side === 'left') return [r + 12, y + along - h / 2, r + 12 + w, y + along + h / 2];
  return [l - 12 - w, y + along - h / 2, l - 12, y + along + h / 2];
}

async function closeDrop() {
  if (!dropped) return;
  dropped = null;
  const shone = full;
  full = null;
  if (shone?.canvas.isConnected && $('#full').classList.contains('on')) {
    // The moon goes back up into the bar it lives in.
    $('#full').classList.remove('lit');
    const [x, y] = moonAt(), [l, t] = B.e.map(e => e.v);
    await shone.leave([x - l, y - t, 6], 620);
  }
  shone?.free();
  if (dropped || full) return;
  tryMicrophone(false);
  $('#moon').ariaExpanded = 'false';
  show(drop, '');
  // Poured back into the bar
  flow(B, around(...moonAt(), 0, 0), 0, 1.6);
  if (phone && (mode === 'idle' || mode === 'status')) aim(dark, .93, 90, 19);
}

$('#moon').onclick = async () => {
  if (charging) return;
  if (dropped) return closeDrop();
  if (mode === 'island') letGo();
  dropped = 'pill';
  if (sideways() && mode !== 'idle') be('idle', '');
  await lookBehind();
  $('#moon').ariaExpanded = 'true';
  const at = moonAt(), [x, y] = anchor();
  around(...at, 18, 18).forEach((v, i) => snap(B.e[i], v));
  snap(B.r, 9);
  show(drop, 'options');
  aim(dark, .5, 90, 19);
  flow(B, beside(118, 42, sideways() ? at[1] - y : at[0] + 34 - x), 21);
};
// ---------- Full Moon ----------

let full = null;
/** Made ready with the options, so that it comes in the moment you tap it. */
function dawn() {
  full?.free();
  const canvas = document.createElement('canvas');
  canvas.ariaHidden = 'true';
  $('#full canvas').replaceWith(canvas);
  full = new FullMoon(canvas);
}
/** The little moon in the options, seen from the card. */
function littleMoon() {
  const r = $('#full-row i').getBoundingClientRect(), d = drop.getBoundingClientRect();
  return [r.x - d.x + r.width / 2, r.y - d.y + r.height / 2, r.width / 2];
}
$('#full h2').append(...[...'Full Moon'].map((c, i) => { const s = Object.assign(document.createElement('span'), { textContent: c }); s.style.setProperty('--i', i); return s; }));
$('#full-row').onclick = async () => {
  if (dropped !== 'panel') return;
  if (!full) dawn();
  const mine = full, from = littleMoon();
  await mine.ready;
  if (full !== mine || dropped !== 'panel') return;
  dropped = 'full';
  drop.classList.add('away');
  show(drop, 'full');
  aim(dark, .97, 60, 17);
  flow(B, beside(phone ? phone.wide(CARD[0]) : CARD[0], CARD[1]), 40, .8);
  mine.enter(from);
  // The words arrive with the light.
  await wait(calm ? 0 : 1500);
  if (full === mine && dropped === 'full') $('#full').classList.add('lit');
};
$('#full-back').onclick = async () => {
  if (dropped !== 'full' || full.leaving) return;
  const mine = full;
  $('#full').classList.remove('lit');
  wait(calm ? 0 : 260).then(() => { if (dropped === 'full') { aim(dark, .5, 60, 17); flow(B, beside(phone ? phone.wide(340) : 340, PANEL.options), 34, .8); } });
  await mine.leave(littleMoon(), 760);
  if (full !== mine || dropped !== 'full') return;
  dropped = 'panel';
  drop.classList.remove('away');
  show(drop, 'panel');
  tab('options');
  dawn();
};
$('#full-moon').onclick = $('#full-soon').onclick = () => full?.poke();
$('#full').onpointermove = e => { if (full && e.pointerType === 'mouse') { const r = $('#full').getBoundingClientRect(); full.aim = [(e.clientX - r.x) / r.width * 2 - 1, (e.clientY - r.y) / r.height * 2 - 1]; } };
$('#full').onpointerleave = () => { if (full) full.aim = [0, 0]; };

// ---------- the other apps ----------

$('#family-row').onclick = () => {
  if (dropped !== 'panel') return;
  dropped = 'family';
  show(drop, 'family');
  flow(B, beside(phone ? phone.wide(340) : 340, 486), 34, .8);
};
$('#family-back').onclick = () => {
  if (dropped !== 'family') return;
  dropped = 'panel';
  show(drop, 'panel');
  tab('options');
};
document.querySelectorAll('#family [data-app]').forEach(b => { b.onclick = () => { invoke('visit', { name: b.dataset.app }).catch(() => {}); closeDrop(); }; });

$('#options').onclick = async () => {
  dropped = 'panel';
  drop.classList.remove('away');
  dawn();
  show(drop, 'panel');
  await showWatching();
  if (dropped === 'panel') tab('options');
};
/** What it is keeping an eye on, while there is something. A tap makes it stop. */
async function showWatching() {
  const all = await invoke('watching').catch(() => []);
  $('#watching').hidden = !all.length;
  $('#watching small').textContent = $('#watching').title = all.join(', ');
}
$('#watching').onclick = async () => { await invoke('look_away').catch(() => {}); await showWatching(); if (dropped === 'panel') tab('options'); };

async function tab(name) {
  for (const t of ['options', 'usage']) $(`#t-${t}`).ariaSelected = String(t === name || (t === 'options' && ['mic', 'memory'].includes(name)));
  for (const t of ['options', 'usage', 'mic', 'memory']) $(`#p-${t}`).inert = t !== name;
  // On a small screen the options scroll.
  drop.style.setProperty('--tall', `${room() - 82}px`);
  if (name === 'options') { PANEL.options = 82 + $('#p-options').scrollHeight; moreBelow(); }
  flow(B, beside(phone ? phone.wide(340) : 340, PANEL[name]), 34);
  if (name !== 'mic') tryMicrophone(false);
  if (name === 'options') return switches();
  if (name === 'mic' || name === 'memory') return;
  $('#left').textContent = '';
  $('#spent').textContent = '…';
  try {
    const u = await invoke('usage');
    const part = Math.min(1, u.used / u.limit);
    phase(part);
    $('#spent').textContent = part >= 1 ? t('All used up') : t('{}% used', part > 0 ? Math.max(1, Math.round(part * 100)) : 0);
    $('#left').textContent = t('Starts fresh {}.', new Date(u.resets).toLocaleDateString(portuguese ? 'pt-BR' : 'en', { weekday: 'long' }));
  } catch (e) { phase(0); $('#spent').textContent = t('Can’t tell yet'); $('#left').textContent = plain(e); }
}
const moreBelow = () => { const p = $('#p-options'); p.classList.toggle('below', p.scrollTop + p.clientHeight < p.scrollHeight - 4); };
$('#p-options').onscroll = moreBelow;
$('#t-options').onclick = () => tab('options');
$('#t-usage').onclick = () => tab('usage');

/** Usage as a moon phase: new when the week starts, full when it is all used. */
function phase(part) {
  const bulge = 50 * Math.cos(Math.PI * part);
  $('#phase path').setAttribute('d', part <= 0 ? '' : `M0-50A50 50 0 0 1 0 50A${Math.abs(bulge)} 50 0 0 ${bulge > 0 ? 0 : 1} 0-50`);
}

function switches() {
  document.querySelectorAll('[role=switch]').forEach(s => { s.ariaChecked = String(s.dataset.set === 'autostart' ? state.autostart : state.settings[s.dataset.set]); });
  $('#who').textContent = state.user?.email || '';
  showVersion(); lookForNewest();
  $('#memory-now').textContent = t(state.settings.memory ? 'On' : 'Off');
  $('#mic-name').textContent = state.settings.mic || t('Same as the computer');
  document.querySelectorAll('[data-side]:not(#bar)').forEach(b => { b.ariaChecked = String(b.dataset.side === side); });
  phone?.switches();
}
document.querySelectorAll('[role=switch]').forEach(s => s.onclick = async () => {
  const name = s.dataset.set, value = s.ariaChecked !== 'true';
  s.ariaChecked = String(value);
  try { await invoke('set', { name, value }); } catch { return switches(); }
  name === 'autostart' ? state.autostart = value : state.settings[name] = value;
  if (name === 'voice') { hush(); if (value) rehearse(); }
  if (name === 'wake' || name === 'free') await guard();
  switches();
});

/** Listens for any voice, or only for "Hey Moonwalk", if you asked it to. */
async function guard() {
  const all = always(), name = living && state.settings.wake;
  $('#wake-note').textContent = $('#free-note').textContent = '';
  if (!all) closeEars();
  try { if (all) await openEars(); } catch { $('#free-note').textContent = t('No microphone'); }
  // While it passes everything on it doesn't need its name.
  try { await waitForName(name ? sound => invoke('hear', sound).catch(() => {}) : null, () => ears && !rests()); }
  catch { $('#wake-note').textContent = t('No microphone'); }
}
// Plugged in a microphone? Then it can listen after all.
navigator.mediaDevices?.addEventListener('devicechange', () => { if (always() && !ears) guard(); });

$('#mic-row').onclick = async () => {
  // The system only tells their names once a microphone has been opened.
  let problem = '';
  const opening = tryMicrophone(true).catch(() => { problem = t('I can’t hear that one. Is it plugged in?'); });
  await Promise.race([opening, wait(1500)]);
  wake();
  if (dropped !== 'panel') return tryMicrophone(false);
  const names = await microphones().catch(() => []);
  const list = $('#mics');
  const draw = () => {
    list.replaceChildren(...['', ...names].map(name => {
      const b = Object.assign(document.createElement('button'), { textContent: name || t('Same as the computer'), role: 'radio', ariaChecked: String(name === (state.settings.mic || '')) });
      b.onclick = async () => {
        try { await invoke('set', { name: 'mic', value: name }); } catch { return; }
        state.settings.mic = name;
        useMicrophone(name);
        draw();
      };
      return b;
    }));
    $('#mic-note').textContent = problem || (t(names.length ? 'Say something.' : 'I can’t find a microphone.'));
  };
  draw();
  PANEL.mic = 158 + Math.min(5, names.length + 1) * 46;
  tab('mic');
};

$('#memory-row').onclick = async () => {
  const notes = await invoke('notes').catch(() => ({ soul: [], memory: [] }));
  if (dropped !== 'panel') return;
  const lines = [...notes.memory, ...notes.soul], routines = notes.routines || [];
  $('#taught').hidden = !routines.length;
  $('#routines').replaceChildren(...routines.map(routine));
  $('#notes').replaceChildren(...lines.map(l => Object.assign(document.createElement('p'), { textContent: l })));
  $('#notes').classList.toggle('empty', !lines.length);
  if (!lines.length) $('#notes').textContent = t('Nothing yet. We just met.');
  unsure();
  $('#erase').disabled = !lines.length && !routines.length;
  $('#p-memory').inert = false;
  PANEL.memory = 82 + $('#p-memory').offsetHeight;
  tab('memory');
};
/** A job you taught it. Tap it and it does it. */
function routine(line) {
  const at = line.indexOf(':'), name = line.slice(0, at).trim();
  const row = Object.assign(document.createElement('div'), { className: 'routine' });
  const go = Object.assign(document.createElement('button'), { title: line.slice(at + 1).trim() });
  go.append(Object.assign(document.createElement('b'), { textContent: name }), Object.assign(document.createElement('small'), { textContent: line.slice(at + 1).trim() }));
  go.onclick = async () => { closeDrop(); await lookBehind(); byHand = true; send(name); };
  const away = Object.assign(document.createElement('button'), { className: 'away', textContent: '×', ariaLabel: t('Forget {}', name) });
  away.onclick = async () => {
    if (!away.classList.contains('sure')) { away.classList.add('sure'); away.textContent = t('Forget?'); return; }
    await invoke('forget', { name }).catch(() => {});
    $('#memory-row').onclick();
  };
  away.onblur = () => { away.classList.remove('sure'); away.textContent = '×'; };
  row.append(go, away);
  return row;
}
$('#see').onclick = () => invoke('open_notes').catch(() => {});
// Erasing takes two taps, because it can't be undone.
const unsure = () => { $('#erase').classList.remove('sure'); $('#erase').textContent = t('Erase it all'); };
$('#erase').onclick = async () => {
  if (!$('#erase').classList.contains('sure')) { $('#erase').classList.add('sure'); $('#erase').textContent = t('Sure? No undo'); return; }
  try { await invoke('erase'); } catch (e) { $('#erase').classList.remove('sure'); $('#erase').textContent = plain(e); return; }
  $('#memory-row').onclick();
};
$('#erase').onblur = unsure;

/** Lets go of one edge of the screen and pours itself onto another. */
async function moveTo(where) {
  if (where === side || !living) return;
  living = false;
  closeDrop();
  if (mode !== 'idle') closeIsland();
  await wait(320);
  await invoke('stage', { size: 'full' });
  await wait(140);
  await lookBehind();
  // off the old edge first
  aim(edge, 0, 420, 40);
  flow(A, dock(84, 84, 40), 42, .9);
  show(main, '');
  await wait(300);
  await invoke('set', { name: 'side', value: where }).catch(() => {});
  state.settings.side = where;
  liveOn(where);
  be('idle', '', .5);
  await wait(420);
  show(main, 'bar');
  await wait(900);
  await invoke('stage', { size: 'home' });
  living = true;
  guard();
  if (where === 'bottom') caption(t('The bottom? Bold.'), 1700);
}
document.querySelectorAll('button[data-side]').forEach(b => { b.onclick = () => moveTo(b.dataset.side); });

async function backToStage() {
  closeDrop();
  living = false;
  letGo();
  hush(); guard();
  be('idle', '');
  await wait(450);
  await invoke('stage', { size: 'full' });
  await wait(120);
  await lookBehind();
  aim(edge, 0, 200, 30);
  grow('intro');
}
$('#replay').onclick = async () => {
  if (phone) { await invoke('setup', { intro: true }); return goodbye(); }
  await backToStage(); await intro();
};
$('#out').onclick = async () => {
  await invoke('sign_out');
  if (phone) { await invoke('setup'); return goodbye(); }
  await backToStage();
  state = await invoke('start');
  if (!state.user) await door();
  await home();
};
$('#quit').onclick = goodbye;

// ---------- updates ----------

let newest, looked = 0;
/** Looks for a newer Moonwalk, at most once an hour unless you ask. */
async function lookForNewest(now) {
  if (!now && Date.now() - looked < 3600e3) return;
  looked = Date.now();
  try { newest = await invoke('newest'); } catch (e) { looked = 0; if (now) throw e; }
  showVersion();
}
const showVersion = () => {
  $('#options').classList.toggle('newer', !!newest);
  $('#version').textContent = newest ? t('{} is here', newest) : state?.version || '';
};
$('#update').onclick = async () => {
  const note = $('#version');
  if ($('#update').disabled) return;
  $('#update').disabled = true;
  try {
    note.textContent = t('Checking…');
    await lookForNewest(true);
    if (!newest) { note.textContent = t('Already the newest'); await wait(2400); return showVersion(); }
    note.textContent = t('Updating…');
    // On Windows the new one is in place now. Elsewhere it is on its way as a download.
    if (await invoke('update')) { await charged(); await invoke('reopen'); }
    else note.textContent = t('Open the download');
  } catch (e) {
    note.textContent = String(e) === 'offline' ? t('No internet') : plain(e);
    if (charging) { uncharge(); if (mode === 'idle') caption(note.textContent, 4500); }
  }
  finally { $('#update').disabled = false; }
};

if (phone) phone.join({
  A, flow, show, invoke, cursorIn, again, closeIsland, mode: () => mode,
  away() { if (!living) return; if (dropped) closeDrop(); if (mode === 'island' || mode === 'listening') closeIsland(); },
  back() { if (dropped) closeDrop(); else if (mode === 'ask') answer(false); else if (mode !== 'idle') closeIsland(); },
  hello() {
    if (state.settings.voice) { play('hello-1').catch(() => {}); wake(); }
    openIsland(state.user?.name ? t('Hey, {}. What now?', state.user.name) : t('Hey. What are we doing?'), false);
  },
});
phone && !phone.setup ? arrive() : opening();
