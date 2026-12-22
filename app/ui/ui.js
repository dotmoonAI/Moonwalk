import { draw, resize, setBehind } from './glass.js';
import { hush, level, listen, listening, load, play, stopListening, talking } from './sound.js';

const { invoke } = window.__TAURI__.core;
const { listen: on } = window.__TAURI__.event;
const $ = s => document.querySelector(s);
const wait = ms => new Promise(r => setTimeout(r, ms));
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const main = $('#main'), drop = $('#drop'), bar = $('#bar'), text = $('#text');

// ---------- liquid: every edge is its own spring, and the leading edge is quicker ----------

const spring = (v = 0) => ({ v, to: v, speed: 0, k: 300, c: 27 });
const shape = () => ({ e: [spring(), spring(), spring(), spring()], r: spring() });
const A = shape(), B = shape();
const edge = spring(0), dark = spring(.6);
const springs = [...A.e, A.r, ...B.e, B.r, edge, dark];
const cx = () => innerWidth / 2;

function aim(s, value, k = 300, c = 27) { s.to = value; s.k = k; s.c = c; if (calm) { s.v = value; s.speed = 0; } wake(); }
function snap(s, value) { s.v = s.to = value; s.speed = 0; }

// Shapes hang from the top middle. When the window changes size they move with it, exactly once,
// whether a new move or the resize event notices first.
let middle = cx(), told = '';
function recentre() {
  const by = cx() - middle;
  if (!by) return;
  middle += by;
  for (const s of [A, B]) for (const i of [0, 2]) { s.e[i].v += by; s.e[i].to += by; }
  told = '';
}

/** Moves a shape. `x` is measured from the middle of the screen, `y` from the top. */
function flow(target, { x = 0, y, w, h, r }, pace = 1) {
  recentre();
  const next = [cx() + x - w / 2, y, cx() + x + w / 2, y + h];
  const mid = i => (target.e[i].v + target.e[i + 2].v) / 2;
  const going = [(next[0] + next[2]) / 2 - mid(0), (next[1] + next[3]) / 2 - mid(1)];
  target.e.forEach((s, i) => {
    const leads = Math.abs(going[i % 2]) > 4 && (going[i % 2] > 0) === (i > 1);
    aim(s, next[i], (leads ? 400 : 235) * pace, (leads ? 32 : 26) * Math.sqrt(pace));
  });
  aim(target.r, r, 260 * pace, 30 * Math.sqrt(pace));
}

let running = false, before = 0;
function wake() { if (!running) { running = true; before = performance.now(); requestAnimationFrame(frame); } }

function frame(now) {
  let left = Math.min(.05, (now - before) / 1000);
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
  paint();
  const sounding = waves();
  if (moving || sounding) requestAnimationFrame(frame);
  else { running = false; report(); }
}

function paint() {
  const a = A.e.map(s => s.v), b = B.e.map(s => s.v);
  draw({ a, b, ra: Math.max(0, A.r.v), rb: Math.max(0, B.r.v), melt: 26, edge: edge.v, dark: dark.v });
  for (const [el, e, r] of [[main, a, A.r.v], [drop, b, B.r.v]]) {
    const [w, h] = [e[2] - e[0], e[3] - e[1]];
    const s = el.style;
    s.visibility = w > 2 && h > 2 ? 'visible' : 'hidden';
    s.transform = `translate(${e[0]}px,${e[1]}px)`;
    s.width = `${Math.max(0, w)}px`; s.height = `${Math.max(0, h)}px`; s.borderRadius = `${Math.max(0, r)}px`;
  }
}

/** Tells Rust where the glass is, so clicks elsewhere reach the app underneath. */
told = '';
function report() {
  const rects = [A, B].map(s => s.e.map(e => Math.round(e.to))).filter(r => r[2] - r[0] > 2);
  const key = JSON.stringify(rects);
  if (key !== told) { told = key; invoke('solid', { rects }); }
}

// ---------- the waves: Moonwalk on the left, you on the right ----------

const past = { moon: Array(40).fill(0), you: Array(40).fill(0) };
let beat = 0;
function waves() {
  const now = level();
  const live = talking() || listening();
  if (++beat % 2 === 0) for (const who of ['moon', 'you']) { past[who].unshift(now[who]); past[who].pop(); }
  const calmYet = !live && past.moon.every(v => v < .02) && past.you.every(v => v < .02);
  if (calmYet) for (const who of ['moon', 'you']) past[who].fill(0);
  for (const c of document.querySelectorAll('#wave, .s2 #said canvas')) {
    const w = c.clientWidth, h = c.clientHeight, d = Math.min(devicePixelRatio, 2);
    if (!w) continue;
    if (c.width !== w * d) { c.width = w * d; c.height = h * d; }
    const g = c.getContext('2d');
    g.setTransform(d, 0, 0, d, 0, 0);
    g.clearRect(0, 0, w, h);
    const gap = 6, n = Math.floor(w / gap / 2);
    for (let i = 0; i < n; i++) {
      for (const [who, side, ink] of [['moon', -1, '#fff'], ['you', 1, '#9fb8ff']]) {
        const v = past[who][i], tall = 3 + v * (h - 3) * (1 - i / n * .45), x = w / 2 + side * (i + .5) * gap;
        g.fillStyle = v > .02 ? ink : '#ffffff80';
        g.beginPath();
        g.roundRect(x - 1.5, (h - tall) / 2, 3, tall, 1.5);
        g.fill();
      }
    }
  }
  return !calmYet || live;
}

// ---------- views ----------

const show = (root, id) => root.querySelectorAll(':scope > .view').forEach(v => { const is = v.id === id; v.classList.toggle('on', is); v.inert = !is; });

async function lookBehind() {
  try { setBehind(await invoke('behind')); } catch { setBehind(null); }
  wake();
}

// Sizes of the bar. Only the island floats free of the screen's edge.
const MODES = {
  idle: { w: 216, row: 36, r: 18 },
  status: { w: 340, row: 40, r: 20 },
  words: { w: 440, row: 40, r: 26 },
  ask: { w: 440, row: 40, r: 28 },
  island: { w: 560, row: 62, r: 31, y: 14 },
};
let mode = 'idle';
function be(next, words, pace = 1) {
  mode = next;
  const m = MODES[next];
  if (words !== undefined) { $('#words').textContent = words; bar.classList.toggle('reply', !!words); }
  bar.dataset.mode = next;
  bar.style.setProperty('--row', `${m.row}px`);
  const said = $('#words'), extras = $('#yesno');
  // Measure at the final width, whatever width the glass has right now.
  bar.style.width = `${m.w}px`;
  const h = m.row + said.offsetHeight + extras.offsetHeight;
  bar.style.width = '';
  const floating = next === 'island';
  // The notch hangs from above the screen, so its top corners never show.
  flow(A, { y: floating ? m.y : -24, w: m.w, h: floating ? h : h + 24, r: floating && h > m.row ? 30 : m.r }, pace);
  main.classList.toggle('hung', !floating);
  aim(edge, floating ? 0 : 1, 260, 32);
  aim(dark, next === 'idle' || next === 'status' ? .93 : .5, 90, 19);
}

// ---------- opening ----------

let state;
async function opening() {
  resize();
  await document.fonts.ready;
  const mid = innerHeight / 2;
  for (const [i, v] of [cx(), mid, cx(), mid].entries()) snap(A.e[i], v);
  snap(dark, .93);
  await lookBehind();
  show(main, 'splash');
  flow(A, { y: mid - 92, w: 184, h: 184, r: 92 }, .55);
  const progress = v => $('#splash').style.setProperty('--load', `${v}%`);
  progress(18);
  const jobs = [invoke('start').then(s => { state = s; }), ...['intro-1', 'intro-2', 'intro-3', 'intro-4', 'intro-5', 'hello-1', 'done', 'stopped', 'confirm', 'offline'].map(load)];
  let done = 0;
  jobs.forEach(j => j.catch(() => {}).then(() => progress(18 + 82 * ++done / jobs.length)));
  await Promise.all([Promise.allSettled(jobs), wait(1300)]);
  await wait(350);
  state ||= { settings: { voice: true, met: false }, providers: [], error: 'offline' };
  if (!state.user) { grow(); await door(); }
  if (state.settings.met) return home();
  grow();
  await intro();
}

function grow() {
  aim(dark, .52, 60, 16);
  flow(A, { y: innerHeight / 2 - 280, w: 880, h: 560, r: 44 }, .5);
}

const PLAIN = { offline: 'I can’t reach the moon. Check your internet.' };
const plain = e => PLAIN[e] || String(e);

function door() {
  show(main, 'door');
  return new Promise(enter => {
    const fill = () => {
      const ways = state.providers || [];
      document.querySelectorAll('[data-provider]').forEach(b => { b.hidden = !ways.includes(b.dataset.provider); });
      $('#retry').hidden = ways.length > 0;
      $('#note').textContent = state.error ? plain(state.error) : ways.length ? 'Sign in to wake it up.' : 'No sign-in is switched on yet.';
    };
    fill();
    $('#retry').onclick = async () => { state = await invoke('start'); state.user ? enter() : fill(); };
    document.querySelectorAll('[data-provider]').forEach(b => b.onclick = async () => {
      $('#door').classList.add('waiting');
      $('#note').textContent = 'Finish signing in in your browser.';
      try {
        state.user = await invoke('sign_in', { provider: b.dataset.provider });
        enter();
      } catch (e) {
        if (e === 'replaced') return;
        $('#note').textContent = plain(e);
      }
      $('#door').classList.remove('waiting');
    });
  });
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
const ownCursor = {
  point: 0, run: 0,
  draw() {
    const p = this.point, rest = Math.atan2(LOGO.bite[1], LOGO.bite[0]), lean = rest + (1.02 - rest) * p, r = 16 * (1.15 - .15 * p), off = (p - 1) * r;
    const path = $('#own path');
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
    $('#own circle').animate([{ r: '5px', opacity: .8 }, { r: '35px', opacity: 0 }], { duration: 550, easing: 'cubic-bezier(.2,.7,.3,1)' });
  },
};

// ---------- the intro ----------

async function intro() {
  const stage = $('#intro'), line = $('#line'), own = $('#own'), yours = $('#yours'), week = $('#week');
  let skipped = false, skip;
  const skipping = new Promise(r => { skip = () => { skipped = true; hush(); r(); }; });
  $('#skip').onclick = skip;
  const esc = e => { if (e.key === 'Escape') skip(); };
  addEventListener('keydown', esc);
  const pause = ms => Promise.race([wait(ms), skipping]);
  const scene = async (n, words, act) => {
    if (skipped) return;
    stage.className = `view on s${n}`;
    line.className = '';
    line.replaceChildren(...words.split(' ').map((w, i) => Object.assign(document.createElement('span'), { textContent: w + ' ', style: `transition-delay:${i * 95}ms` })));
    line.offsetWidth;
    line.className = 'in';
    const voice = state.settings.voice ? play(`intro-${n}`).catch(() => {}) : wait(2400);
    wake();
    await Promise.race([Promise.all([voice, act?.()]), skipping]);
    await pause(380);
  };
  const place = (el, x, y) => { el.style.translate = `${x}px ${y}px`; };
  // Where the calendar sits inside the window
  const left = 880 - 52 - 600, col = (600 - 24 + 7) / 5;
  const spot = c => [left + 12 + col * c + 60, 50 + 12 + 28 + 7 + 74 + 30];
  own.style.transition = yours.style.transition = 'opacity .4s,translate .75s cubic-bezier(.3,.7,.2,1),scale .4s';

  $('#said span').textContent = '';
  stage.classList.remove('gone'); week.className = '';
  ownCursor.run++; ownCursor.point = 0; ownCursor.draw();
  place(own, 94, 182); place(yours, 900, 600);
  show(main, 'intro');
  await pause(500);
  await scene(1, 'Hey. I’m Moonwalk.');
  await scene(2, 'Say what you want done. Out loud, or typed.', async () => {
    for (const c of 'Move my dentist to Friday') { if (skipped) return; $('#said span').textContent += c; await pause(62); }
  });
  await scene(3, 'I do it on your screen, with a cursor of my own.', async () => {
    await pause(250); ownCursor.aim(1); place(own, ...spot(3)); await pause(850);
    ownCursor.tap();
    week.classList.add('held'); await pause(200);
    place(own, ...spot(4)); week.classList.add('moved'); await pause(900);
    week.classList.remove('held'); ownCursor.tap(); await pause(250); ownCursor.aim(0); place(own, spot(4)[0] + 16, spot(4)[1] + 16);
  });
  await scene(4, 'Grab the mouse, and I let go.', async () => {
    ownCursor.aim(1); place(own, spot(2)[0], spot(2)[1] + 60); place(yours, 560, 250); await pause(750);
    stage.classList.add('gone'); place(yours, 640, 180);
  });
  if (!skipped) {
    // The last line plays while the whole window pours itself into the top of the screen.
    await scene(5, 'I live up here.', async () => {
      await pause(1150);
      for (const key of document.querySelectorAll('kbd')) { key.classList.add('down'); await pause(430); }
      await pause(250);
    });
  }
  removeEventListener('keydown', esc);
  document.querySelectorAll('kbd').forEach(k => k.classList.remove('down'));
  if (!state.settings.met) { state.settings.met = true; invoke('set', { name: 'met', on: true }).catch(() => {}); }
  await home();
}

/** The window melts into the notch, and the app stops covering the screen. */
let living = false;
async function home() {
  show(main, 'bar');
  be('idle', '', .4);
  await wait(1250);
  await invoke('stage', { size: 'home' });
  living = true;
  if (!window.shortcutWorks) return caption('Another app is using Ctrl + Shift + Space, so tap me up here instead.', 4500);
  if (state.settings.voice) { play('hello-1').catch(() => {}); wake(); }
  await openIsland(state.user?.name ? `Hey, ${state.user.name}. What are we doing?` : 'Hey. What are we doing?', false);
}
addEventListener('resize', () => { recentre(); resize(); paint(); wake(); });

// ---------- talking to it ----------

let turn = 0; // whichever request or recording is newest wins
let working = false;

function goButton() { $('#go').dataset.is = text.value.trim() ? 'send' : listening() ? 'halt' : 'mic'; $('#go').ariaLabel = { send: 'Send', halt: 'Stop listening', mic: 'Talk' }[$('#go').dataset.is]; }

async function openIsland(hint = 'What do you want done?', hear = true) {
  closeDrop();
  await lookBehind();
  text.value = '';
  text.placeholder = hint;
  be('island', '');
  goButton();
  await invoke('focus').catch(() => {});
  text.focus();
  if (hear) hearYou();
}

async function hearYou() {
  const mine = ++turn;
  hush();
  text.placeholder = 'I’m listening…';
  let recording;
  try {
    const promise = listen();
    setTimeout(() => { goButton(); wake(); }, 120);
    recording = await promise;
  } catch {
    if (mine === turn) text.placeholder = 'No microphone. Type to me instead.';
    return goButton();
  }
  if (mine !== turn) return;
  goButton();
  if (!recording) { text.placeholder = 'What do you want done?'; return; }
  text.placeholder = 'Got it…';
  try {
    const heard = await invoke('listen', recording);
    if (mine !== turn || text.value) return;
    if (heard) return send(heard);
    text.placeholder = 'I didn’t catch that. Say it again?';
  } catch (e) { if (mine === turn) be('island', plain(e)); }
}

async function send(words) {
  const mine = ++turn;
  stopListening();
  hush();
  text.value = '';
  text.blur();
  working = true;
  $('#status').textContent = 'Thinking';
  bar.classList.add('thinking');
  be('status', '');
  let said, failed;
  try { said = await invoke('ask', { text: words }); } catch (e) { failed = String(e); }
  if (mine !== turn) return;
  working = false;
  bar.classList.remove('thinking');
  if (failed === 'stopped' || failed === 'declined') return be('idle', '');
  if (failed === 'grabbed') { clip('stopped'); return caption('You’ve got the mouse. I’ve stopped.', 2600); }
  if (failed === 'offline') clip('offline');
  if (failed) return caption(plain(failed), 6000);
  if (!said) { clip('done'); said = 'Done.'; }
  await caption(said, 1400 + said.length * 45);
}

const clip = name => { if (state.settings.voice) { play(name).catch(() => {}); wake(); } };

let saying = Promise.resolve(); // the newest spoken line
function speak(words) {
  if (!state.settings.voice) return;
  const mine = turn;
  saying = invoke('speak', { text: words }).then(b => { if (mine === turn) { wake(); return play(b); } }).catch(() => {});
}

/** Shows words under the bar, then tidies itself away. */
async function caption(words, least) {
  const mine = turn;
  await lookBehind();
  $('#status').textContent = '';
  be('words', words);
  await Promise.all([wait(least), Promise.race([saying, wait(30000)])]);
  await wait(500);
  // Still reading? It waits until the mouse leaves.
  if (mine === turn && mode === 'words' && main.matches(':hover')) await new Promise(r => main.addEventListener('mouseleave', r, { once: true }));
  if (mine === turn && mode === 'words') be('idle', '');
}

function closeIsland() { turn++; stopListening(); text.blur(); be('idle', ''); }

function summon() {
  if (!living) return;
  if (working) return invoke('stop');
  mode === 'island' ? closeIsland() : openIsland();
}

on('moon', ({ payload: p }) => {
  if (p.kind === 'summon') return summon();
  if (!working) return;
  if (p.kind === 'thinking') bar.classList.add('thinking');
  if (p.kind === 'doing') { bar.classList.remove('thinking'); $('#status').textContent = p.text; if (mode !== 'status') be('status', ''); }
  if (p.kind === 'say') { speak(p.text); $('#status').textContent = p.text; }
  if (p.kind === 'ask') { bar.classList.remove('thinking'); $('#status').textContent = 'Your call'; clip('confirm'); lookBehind().then(() => { be('ask', p.text); invoke('focus'); $('#no').focus(); }); }
});

const answer = yes => { invoke('answer', { yes }); $('#status').textContent = yes ? 'On it' : 'Leaving it'; be('status', ''); };
$('#yes').onclick = () => answer(true);
$('#no').onclick = () => answer(false);
$('#open').onclick = summon;
$('#row').onsubmit = e => {
  e.preventDefault();
  if (mode !== 'island') return;
  if (text.value.trim()) send(text.value.trim());
  else if (listening()) stopListening(true);
  else hearYou();
};
text.oninput = () => { if (listening()) { turn++; stopListening(); } hush(); goButton(); };
addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !living) return;
  if (dropped) return closeDrop();
  if (mode === 'ask') return answer(false);
  if (mode === 'island' || mode === 'words') closeIsland();
});

// ---------- the drop: options and usage ----------

let dropped = null;
const PANEL = { options: 330, usage: 300 };
const moonAt = () => A.e[0].to + (mode === 'island' ? 28 : 25) - cx();
const under = () => A.e[3].to + 12;

function closeDrop() {
  if (!dropped) return;
  dropped = null;
  $('#moon').ariaExpanded = 'false';
  show(drop, '');
  // Poured back up into the bar
  flow(B, { x: moonAt(), y: A.e[3].to - 18, w: 0, h: 0, r: 0 }, 1.6);
}

$('#moon').onclick = async () => {
  if (dropped) return closeDrop();
  if (mode === 'island') { turn++; stopListening(); }
  dropped = 'pill';
  await lookBehind();
  $('#moon').ariaExpanded = 'true';
  const [x, y] = [cx() + moonAt(), A.e[3].v - 20];
  for (const [i, v] of [x - 9, y, x + 9, y + 18].entries()) snap(B.e[i], v);
  snap(B.r, 9);
  show(drop, 'options');
  aim(dark, .5, 90, 19);
  flow(B, { x: moonAt() + 34, y: under(), w: 118, h: 42, r: 21 });
};
$('#options').onclick = () => { dropped = 'panel'; show(drop, 'panel'); tab('options'); };

async function tab(name) {
  for (const t of ['options', 'usage']) { $(`#t-${t}`).ariaSelected = String(t === name); $(`#p-${t}`).inert = t !== name; }
  flow(B, { x: 0, y: under(), w: 340, h: PANEL[name], r: 34 });
  if (name === 'options') return switches();
  $('#left').textContent = '';
  $('#spent').textContent = '…';
  try {
    const u = await invoke('usage');
    const part = Math.min(1, u.used / u.limit);
    phase(part);
    $('#spent').textContent = part >= 1 ? 'All used up' : `${part > 0 ? Math.max(1, Math.round(part * 100)) : 0}% used`;
    $('#left').textContent = `Starts fresh ${new Date(u.resets).toLocaleDateString('en', { weekday: 'long' })}.`;
  } catch (e) { phase(0); $('#spent').textContent = 'Can’t tell yet'; $('#left').textContent = plain(e); }
}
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
}
document.querySelectorAll('[role=switch]').forEach(s => s.onclick = async () => {
  const name = s.dataset.set, value = s.ariaChecked !== 'true';
  try { await invoke('set', { name, on: value }); } catch { return; }
  name === 'autostart' ? state.autostart = value : state.settings[name] = value;
  if (name === 'voice' && !value) hush();
  switches();
});

async function backToStage() {
  closeDrop();
  living = false;
  turn++;
  hush(); stopListening();
  be('idle', '');
  await wait(450);
  await invoke('stage', { size: 'full' });
  await wait(120);
  await lookBehind();
  aim(edge, 0, 200, 30);
  grow();
}
$('#replay').onclick = async () => { await backToStage(); await intro(); };
$('#out').onclick = async () => {
  await invoke('sign_out');
  await backToStage();
  state = await invoke('start');
  if (!state.user) await door();
  await home();
};
$('#quit').onclick = () => invoke('quit');

opening();
