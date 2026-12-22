// The box with its words, for when Live Speaking is off. A little moon you can drag anywhere; it opens while there is something to read.
const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const $ = s => document.querySelector(s);
const box = $('#box'), said = $('#said'), moon = $('#moon');
const REST = 48;
let shown = '', closing = 0;

/** Its size follows the words, and clicks beside it reach the app underneath. */
function fit() {
  const open = box.classList.contains('open');
  const w = open ? REST + said.offsetWidth : REST, h = open ? Math.max(REST, said.offsetHeight) : REST;
  box.style.width = `${w}px`; box.style.height = `${h}px`;
  const x = innerWidth / 2, y = innerHeight / 2, half = REST / 2;
  const left = box.classList.contains('left') ? x + half - w : x - half, top = box.classList.contains('up') ? y + half - h : y - half;
  invoke('solid', { rects: [[left, top, left + w, top + h]] });
}
/** New words come in one by one. When it only goes on, the ones before stay where they are. */
function write(text) {
  if (text === shown) return;
  const more = shown && text.startsWith(shown);
  const words = (more ? text.slice(shown.length) : text).split(/(?<=\s)/).map((w, i) => { const s = document.createElement('span'); s.textContent = w; s.style.animationDelay = `${Math.min(i, 12) * 22}ms`; return s; });
  more ? said.append(...words) : said.replaceChildren(...words);
  shown = text;
  said.scrollTop = said.scrollHeight;
}
function close() {
  // Still reading? It waits until the mouse leaves.
  if (box.matches(':hover') && shown) { closing = setTimeout(close, 700); return; }
  box.classList.remove('open');
  shown = '';
  fit();
}
listen('words', ({ payload: { text, over } }) => {
  clearTimeout(closing);
  if (text) { write(text); box.classList.add('open'); fit(); }
  if (over) closing = setTimeout(close, text ? 1600 + text.length * 50 : 0);
});

function face({ left, up }) { box.classList.toggle('left', left); box.classList.toggle('up', up); fit(); }
let from = null;
moon.onpointerdown = async e => {
  if (e.button) return;
  moon.setPointerCapture(e.pointerId);
  const me = from = { x: e.screenX, y: e.screenY, at: null, moved: false };
  box.classList.add('held');
  const at = await invoke('spot', { keep: false });
  me.at = at;
};
// One move at a time: the window follows as fast as the screen draws.
let moving = false, next = null;
async function follow(to) {
  next = to;
  if (moving) return;
  moving = true;
  while (next) { const go = next; next = null; await invoke('spot', { to: go, keep: false }).catch(() => {}); }
  moving = false;
}
const where = e => [Math.round(from.at.x + (e.screenX - from.x) * devicePixelRatio), Math.round(from.at.y + (e.screenY - from.y) * devicePixelRatio)];
moon.onpointermove = e => {
  if (!from?.at) return;
  if (!from.moved && Math.hypot(e.screenX - from.x, e.screenY - from.y) < 4) return;
  from.moved = true;
  follow(where(e));
};
moon.onpointerup = moon.onpointercancel = async e => {
  if (!from) return;
  const { moved } = from, to = from.at && where(e);
  from = null;
  box.classList.remove('held');
  if (moved) { next = null; face(await invoke('spot', { to, keep: true })); }
  else if (e.type === 'pointerup') invoke('call');
};

face(await invoke('spot', { keep: false }));
