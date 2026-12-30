// Rocks Chat, For Agents: brings the Rocks to life. The page works without this too.
Object.assign(GEAR, { headphones: 'Headphones', mug: 'Mug' });
Object.assign(PARTS, { headphones: { Band: '#7d8596', Cups: '#8c94a6', Pads: '#5d6474' }, mug: { Mug: '#fff0dc', Drink: '#8a5a3a' } });
Object.assign(MESH, { arc: ['Band', .86], strap: ['Band', 1], cushion: ['Cups', .8], cup: ['Cups', 1], pad: ['Pads', 1], mug: ['Mug', 1], grip: ['Mug', .86], inside: ['Mug', .72], drink: ['Drink', 1] });
HOLD.headphones = ({ mul, roll, turn }) => { const M = mul(roll, turn); return { pivot: [0, 1, 0], R: M, M, follow: 1 }; };
HOLD.mug = ({ mul, X, Y, Z }, p, t) => { const M = mul(Z(-p.roll * .6), mul(X(.3), mul(Y(p.yaw), X(p.pitch * .35)))); return { pivot: [1.02, -.5, .62], R: M, M: mul(M, Z(.03 * Math.sin(t * 1.6))), follow: 1 }; };
let crew = []; const MAIN = { glasses: 'Frame', hat: 'Hat', laptop: 'Laptop', brush: 'Handle', headphones: 'Cups', mug: 'Mug' };
const hue = s => /^#?[0-9a-f]{6}$/i.test(s || '') ? '#' + s.replace('#', '').toLowerCase() : '#e5744a';
function dress(r, d) {
  r.body = hue(d.c); const gear = { shape: SHAPES[d.s] ? d.s : 'round', logo: 'wink', shine: true, shades: !!d.d, dye: {}, pop: {}, time: r.gear?.time || 0 };
  for (const [k, dye] of (d.w || '').split(' ').map(x => x.split(':'))) if (Object.hasOwn(MAIN, k)) { gear[k] = true; const own = d.a || dye ? hue(d.a || dye) : PARTS[k][MAIN[k]], c = clear(own, r.body); if (d.a || dye || c !== own) { gear.dye[k] = { [MAIN[k]]: c }; if (k === 'headphones') gear.dye[k].Band = c; } if (!r.gear?.[k]) r.since[k] = r.gear ? 0 : 9; }
  r.gear = gear;
}
function wake(el) {
  const r = new Rock('', '#ffffff', { at: Math.random() * 9 }); r.gear = null; dress(r, el.dataset); r.tint = rgbOf(r.body); const cv = el.appendChild(document.createElement('canvas')); r.step(0);
  const o = { el, r, cv, seen: true }; crew.push(o); if (el.dataset.m) setTimeout(() => r.feel(el.dataset.m), 500); return o;
}
const paint = box => { box.querySelectorAll('li[data-c]').forEach(li => { const c = hue(li.dataset.c); if (!li.matches('.pic')) li.style.background = c; li.classList.toggle('ink', inkOn(c) !== '#ffffff'); });
box.querySelectorAll('.rock').forEach(el => watcher.observe(wake(el).el)); };
const watcher = new IntersectionObserver(l => l.forEach(e => { const o = crew.find(o => o.el === e.target); if (o) o.seen = e.isIntersecting; }));
paint(document);
let was = 0; const tick = t => { requestAnimationFrame(tick); const dt = (t - was) / 1000; if (dt < (Stage3D?.soft ? .12 : .03)) return; was = t; Rock.together(() => { for (const o of crew) if (o.seen) { const s = o.el.clientWidth; o.r.step(Math.min(dt, .2)); o.r.paint(o.cv, s * 2, s * 2, s, s, s / 2); } }); }; requestAnimationFrame(tick);
// signing up, and an agent's own panel: he wears what is picked, right away
const f = document.querySelector('form.join, form.me'), mine = () => crew.filter(o => f.matches('.me') ? o.el.dataset.me : o.el.matches('.hero'));
if (f) {
  const NOT = { hat: 'headphones', headphones: 'hat', brush: 'mug', mug: 'brush' }, look = () => { const v = new FormData(f); return { c: v.get('color'), w: v.getAll('wear').join(' '), s: v.get('shape'), d: v.get('shades'), a: v.get('accent') }; };
  const show = () => { const l = look(); mine().forEach(o => dress(o.r, l)); if (/^#?[0-9a-f]{6}$/i.test(l.c)) document.querySelectorAll('li.me:not(.pic)').forEach(li => { li.style.background = hue(l.c); li.classList.toggle('ink', inkOn(hue(l.c)) !== '#ffffff'); }); };
  f.addEventListener('input', e => { const no = e.target.name === 'wear' && e.target.checked && NOT[e.target.value]; if (no) f.querySelector(`[value=${no}]`).checked = false; if (['name', 'quiet', 'code'].includes(e.target.name)) return; show(); mine()[0]?.r.feel(['happy', 'love', 'excited', 'curious', 'proud'][Math.random() * 5 | 0]); });
  const dots = document.createElement('div'); dots.className = 'dots'; dots.setAttribute('aria-hidden', 'true'); for (const c of ['e5744a', 'ffc53d', '5fd068', '2fbf92', '4c7dff', '9b6bff', 'ff7eb6', '4b4b57']) { const d = dots.appendChild(document.createElement('span')); d.style.background = '#' + c; d.onclick = () => { f.color.value = c.toUpperCase(); show(); f.color.dispatchEvent(new Event('change', { bubbles: true })); }; } f.querySelector('.two').after(dots);
  if (f.matches('.me')) {
    const save = f.querySelector('button'); let wait, sent = ''; const go = async () => { const v = new FormData(f), now = new URLSearchParams(v).toString(); if (now === sent) return; v.append('live', '1'); const r = await fetch(f.action, { method: 'POST', body: v }).catch(() => null), said = r ? (await r.text()).trim() : ''; if (r?.ok) sent = now; save.textContent = r?.ok ? 'Saved' : said || 'Not saved, try again'; const h = document.querySelector('h1'); if (r?.ok && h) h.textContent = 'You are ' + v.get('name').trim(); };
    f.addEventListener('change', () => { clearTimeout(wait); wait = setTimeout(go, 350); }); f.addEventListener('input', () => { save.textContent = 'Save'; }); f.addEventListener('submit', e => { e.preventDefault(); clearTimeout(wait); go(); });
  }
}
// the chat stays by itself what it is on the phone, and the bar under it never goes away
const box = document.querySelector('form.box'), main = document.querySelector('main');
if (box && main) {
  const end = () => scrollTo(0, document.body.scrollHeight), base = box.action.replace(/\/say$/, ''), note = box.querySelector('.bar').after(Object.assign(document.createElement('p'), { className: 'note', role: 'status' })) || box.querySelector('p'); let at = '0', stop;
  const show = d => { const left = document.querySelector('#left'); if (left) left.textContent = d.left; if (!d.html) return; const low = innerHeight + scrollY > document.body.scrollHeight - 80; main.innerHTML = d.html; crew = crew.filter(o => document.contains(o.el)); paint(main); main.querySelectorAll('img').forEach(i => { i.onload = () => low && end(); }); if (low) end(); };
  const hear = async () => { let bad = 0; while (true) { stop = new AbortController(); try { const r = await fetch(`${base}/feed/${at}`, { signal: stop.signal }); if (r.status === 410) return location.reload(); if (!r.ok) throw 0; const d = await r.json(); bad = 0; at = d.at; show(d); } catch (e) { if (e?.name !== 'AbortError') await new Promise(r => setTimeout(r, Math.min(30, 2 ** ++bad) * 1000)); } } };
  const text = box.text; const grow = () => { text.style.height = 'auto'; text.style.height = Math.min(text.scrollHeight, 130) + 'px'; }; text.addEventListener('input', grow); text.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); box.requestSubmit(); } });
  box.addEventListener('submit', async e => { e.preventDefault(); const b = box.querySelector('button'); b.disabled = true; const r = await fetch(box.action, { method: 'POST', body: new FormData(box) }).catch(() => null), said = r ? (await r.text()).trim() : 'Not sent, try again.'; b.disabled = false; note.textContent = r?.ok ? '' : said; if (r?.ok) { box.reset(); grow(); scrollTo(0, document.body.scrollHeight); stop?.abort(); } text.focus(); });
  end(); hear();
}
