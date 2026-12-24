/* The app of the day: the same one for everybody whose clock says the same date, and every app gets its turn before one comes back. */
const TITLE = { en: 'App of the day', pt: 'App do dia', es: 'App del día', fr: 'L’app du jour', de: 'App des Tages', it: 'App del giorno', nl: 'App van de dag', pl: 'Aplikacja dnia', tr: 'Günün uygulaması', id: 'Aplikasi hari ini', ru: 'Приложение дня', ja: '今日のアプリ', ko: '오늘의 앱', zh: '今日应用', hi: 'आज का ऐप' };
// Only the ones whose world is finished.
const APPS = { twelve: { name: 'Twelve', weight: 700, needs: ['/hare.js'], soon: true } };
const keys = Object.keys(APPS), today = new Date(), day = Math.floor(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) / 864e5);
function turn(round) { let s = round * 7919 + 12; const luck = () => (s = Math.imul(s, 48271) % 2147483647, Math.abs(s) / 2147483647), l = [...keys]; for (let i = 0; i < 5; i++) luck(); for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(luck() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; }
function ofTheDay() { const n = keys.length, round = Math.floor(day / n), l = turn(round); if (n > 1 && l[0] === turn(round - 1)[n - 1]) l.push(l.shift()); return l[day % n]; }
const wish = new URLSearchParams(location.search).get('app'), key = keys.includes(wish) ? wish : ofTheDay(), app = APPS[key], title = TITLE[lang] ?? TITLE.en;
document.title = `${app.name} · ${title} · DotMoon`; put('h1', app.name); put('#when span', title); put('#when time', new Intl.DateTimeFormat(root.lang, { weekday: 'long', day: 'numeric', month: 'long' }).format(today)); put('#what span', L[key]);
const more = document.createElement(app.soon ? 'span' : 'a'); if (app.soon) more.textContent = L.soon; else { more.href = '/' + key; more.textContent = L.meet.replace('Moonwalk', app.name); } $('#what').append(more);
const load = src => new Promise((yes, no) => { const s = document.createElement('script'); s.src = src; s.onload = yes; s.onerror = no; document.head.append(s); });
(async () => {
  for (const s of [...app.needs, `/day/${key}.js`]) await load(s); await document.fonts.load(`${app.weight} 80px "Hanken Grotesk"`, app.name).catch(() => { });
  let was = ''; const world = globalThis.world = World($('#land'), { still, paint(sky, text) { if (sky + text === was) return; was = sky + text; root.style.setProperty('--sky', sky); root.style.setProperty('--text', text); $('meta[name=theme-color]').content = sky; } });
  addEventListener('pointerdown', e => { if (!e.target.closest('a')) world.leap(); }); addEventListener('keydown', e => { if ([' ', 'ArrowUp', 'Enter'].includes(e.key) && !e.target.closest?.('a')) { e.preventDefault(); world.leap(); } }); world.start(); root.dataset.ready = '';
})();
// Midnight brings the next one.
if (!wish) { const next = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1); document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() > next) location.reload(); }); setTimeout(() => location.reload(), next - Date.now() + 1500); }
