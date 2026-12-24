/* The app of the day: the same one for everybody whose clock says the same date, and every app gets its turn before one comes back. */
// Only the ones whose world is finished.
const APPS = { moonwalk: { name: 'Moonwalk', weight: 600, needs: [] }, pallow: { name: 'Pallow', weight: 800 }, manilla: { name: 'Manilla', weight: 700 }, something: { name: 'Something', weight: 650 }, snapsack: { name: 'Snapsack', weight: 700 }, twelve: { name: 'Twelve', weight: 700, needs: ['/day/cheetah.js'], soon: true } };
const keys = Object.keys(APPS), today = new Date(), day = Math.floor(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) / 864e5);
function deal(round) { let s = round * 7919 + 192; const luck = () => (s = Math.imul(s, 48271) % 2147483647, Math.abs(s) / 2147483647), l = [...keys]; for (let i = 0; i < 5; i++) luck(); for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(luck() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; }
function ofTheDay() { const n = keys.length, round = Math.floor(day / n), l = deal(round); if (n > 1 && l[0] === deal(round - 1)[n - 1]) [l[0], l[1]] = [l[1], l[0]]; return l[day % n]; }
const wish = new URLSearchParams(location.search).get('app'), key = keys.includes(wish) ? wish : ofTheDay(), app = APPS[key], title = L.daily;
document.title = `${app.name} · ${title} · DotMoon`; put('h1', app.name); put('#when span', title); put('#when time', new Intl.DateTimeFormat(root.lang, innerWidth < 600 ? { day: 'numeric', month: 'long' } : { weekday: 'long', day: 'numeric', month: 'long' }).format(today)); put('#what span', L[key === 'moonwalk' ? 'moonwalkday' : key]);
const more = document.createElement(app.soon ? 'span' : 'a'); if (app.soon) more.textContent = L.soon; else { more.href = '/' + key; more.textContent = L.meet.replace('Moonwalk', app.name); } $('#what').append(more);
const load = src => new Promise((yes, no) => { const s = document.createElement('script'); s.src = src; s.onload = yes; s.onerror = no; document.head.append(s); });
(async () => {
  for (const s of [...app.needs ?? ['/day/stage.js'], `/day/${key}.js`]) await load(s); await document.fonts.load(`${app.weight} 80px "Hanken Grotesk"`, app.name).catch(() => { });
  let was = ''; const world = globalThis.world = await World($('#land'), { still, paint(sky, text) { if (sky + text === was) return; was = sky + text; root.style.setProperty('--sky', sky); root.style.setProperty('--text', text); $('meta[name=theme-color]').content = sky; } });
  // Every world answers when you touch it, in its own way.
  const hold = (on, x, y) => world.hold?.(on, x, y); addEventListener('pointerdown', e => { if (!e.target.closest('a')) hold(true, e.clientX, e.clientY); }); for (const n of ['pointerup', 'pointercancel', 'blur']) addEventListener(n, () => hold(false)); addEventListener('contextmenu', e => { if (e.target.closest('canvas,main') && !e.target.closest('a')) e.preventDefault(); }); addEventListener('keydown', e => { if (e.key === ' ') { e.preventDefault(); if (!e.repeat) hold(true); } }); addEventListener('keyup', e => { if (e.key === ' ') hold(false); }); world.start(); root.dataset.ready = '';
})();
// Midnight brings the next one.
if (!wish) { const next = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1); document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() > next) location.reload(); }); setTimeout(() => location.reload(), next - Date.now() + 1500); }
