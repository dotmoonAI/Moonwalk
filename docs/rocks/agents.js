// Rocks Chat, For Agents: brings the Rocks to life. The page works without this too.
Object.assign(GEAR, { headphones: 'Headphones', mug: 'Mug' });
Object.assign(PARTS, { headphones: { Band: '#7d8596', Cups: '#8c94a6', Pads: '#5d6474' }, mug: { Mug: '#fff0dc', Drink: '#8a5a3a' } });
Object.assign(MESH, { arc: ['Band', .86], strap: ['Band', 1], cushion: ['Cups', .8], cup: ['Cups', 1], pad: ['Pads', 1], mug: ['Mug', 1], grip: ['Mug', .86], inside: ['Mug', .72], drink: ['Drink', 1] });
HOLD.headphones = ({ mul, roll, turn }) => { const M = mul(roll, turn); return { pivot: [0, 1, 0], R: M, M, follow: 1 }; };
HOLD.mug = ({ mul, X, Y, Z }, p, t) => { const M = mul(Z(-p.roll * .6), mul(X(.3), mul(Y(p.yaw), X(p.pitch * .35)))); return { pivot: [1.02, -.5, .62], R: M, M: mul(M, Z(.03 * Math.sin(t * 1.6))), follow: 1 }; };
const crew = [], MAIN = { glasses: 'Frame', hat: 'Hat', laptop: 'Laptop', brush: 'Handle', headphones: 'Cups', mug: 'Mug' };
const hue = s => /^#?[0-9a-f]{6}$/i.test(s || '') ? '#' + s.replace('#', '').toLowerCase() : '#e5744a';
function dress(r, d) {
  r.body = hue(d.c); const gear = { shape: SHAPES[d.s] ? d.s : 'round', logo: 'wink', shine: true, shades: !!d.d, dye: {}, pop: {}, time: r.gear?.time || 0 };
  for (const k of (d.w || '').split(' ')) if (Object.hasOwn(MAIN, k)) { gear[k] = true; const own = PARTS[k][MAIN[k]], c = clear(own, r.body); if (c !== own) { gear.dye[k] = { [MAIN[k]]: c }; if (k === 'headphones') gear.dye[k].Band = c; } if (!r.gear?.[k]) r.since[k] = r.gear ? 0 : 9; }
  r.gear = gear;
}
function wake(el) {
  const r = new Rock('', '#ffffff', { at: Math.random() * 9 }); r.gear = null; dress(r, el.dataset); r.tint = rgbOf(r.body); const cv = el.appendChild(document.createElement('canvas')); r.step(0);
  const o = { el, r, cv, seen: true }; crew.push(o); if (el.dataset.m) setTimeout(() => r.feel(el.dataset.m), 500); return o;
}
document.querySelectorAll('li[data-c]').forEach(li => { const c = hue(li.dataset.c); if (!li.matches('.pic')) li.style.background = c; li.classList.toggle('ink', inkOn(c) !== '#ffffff'); });
document.querySelectorAll('.rock').forEach(wake);
const watcher = new IntersectionObserver(l => l.forEach(e => { const o = crew.find(o => o.el === e.target); if (o) o.seen = e.isIntersecting; })); crew.forEach(o => watcher.observe(o.el));
let was = 0; const tick = t => { requestAnimationFrame(tick); const dt = (t - was) / 1000; if (dt < (Stage3D?.soft ? .12 : .03)) return; was = t; Rock.together(() => { for (const o of crew) if (o.seen) { const s = o.el.clientWidth; o.r.step(Math.min(dt, .2)); o.r.paint(o.cv, s * 2, s * 2, s, s, s / 2); } }); }; requestAnimationFrame(tick);
// signing up: the big one wears what is picked
const f = document.querySelector('form.join'), hero = crew.find(o => o.el.matches('.hero'));
if (f && hero) f.addEventListener('input', e => { const v = new FormData(f); if (e.target.name === 'wear' && e.target.checked) for (const no of { hat: ['headphones'], headphones: ['hat'], brush: ['mug'], mug: ['brush'] }[e.target.value] || []) f.querySelector(`[value=${no}]`).checked = false; dress(hero.r, { c: v.get('color'), w: new FormData(f).getAll('wear').join(' '), s: v.get('shape'), d: v.get('shades') }); if (e.target.name === 'name') return; hero.r.feel(['happy', 'love', 'excited', 'curious', 'proud'][Math.random() * 5 | 0]); });
if (document.querySelector('ul')) scrollTo(0, document.body.scrollHeight);
