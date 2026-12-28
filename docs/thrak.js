/* Thrak's page: the opening, the black hole under him, and everything about his training, live from his status file. */
(() => {
const $ = s => document.querySelector(s), still = matchMedia('(prefers-reduced-motion: reduce)').matches, clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const PT = /^pt/i.test(navigator.language || ''), LOCALE = PT ? 'pt-BR' : 'en-US', fmt = n => Number(n).toLocaleString(LOCALE);

// Portuguese, for whoever reads it.
const T = PT ? { discover: 'Descubra', lede: 'Ele está aprendendo a falar. Agora mesmo.', sub: 'O modelo de linguagem da própria DotMoon, treinado do zero: sem pesos pré-treinados, sem atalhos. Código aberto e pesos abertos, então dá pra fazer fork dele. Só credita a DotMoon.', live: 'Ao vivo, treinando', watch: 'Ouça o que ele diz', fork: 'Faz fork dele',
  k1: 'Ao vivo', h1live: 'Veja ele aprender.', live2: 'Treinando', lastLabel: 'A última coisa que ele disse', growth: 'Tokens que ele já leu, passo a passo', ago: 'atualizado há {}', tokens: 'Ver os tokens dele', tokensOff: 'Esconder os tokens', k2: 'Treinamento', h2: 'Ele nunca para.', step: 'Passos', loss: 'Loss', seen: 'Tokens vistos', k3: 'Como ele aprendeu a falar', h3: 'Do ruído às frases.', p3: 'Tudo o que ele diz vem do que ele aprendeu. Aqui está o que ele disse pelo caminho, desde o primeiro passo.',
  k4: 'Por dentro do Thrak', h4: 'Pequeno, e feito à mão.', params: 'Parâmetros', layers: 'Camadas', width: 'Largura', heads: 'Cabeças de atenção', ctx: 'Tokens de contexto', vocab: 'Vocabulário BPE', in: 'suas palavras entram', out: 'a próxima palavra sai',
  hand: '<b>Nenhuma biblioteca de machine learning.</b> O tokenizer, o modelo, o autograd e o otimizador dele foram escritos à mão. Ele treina em Node.js, com Rust fazendo a matemática pesada. Ele começou como um modelo de caracteres, e no passo 28.550 o cérebro dele foi movido para um corpo maior, que lê pedaços inteiros de palavras.',
  k5: 'O plano', h5: 'Três anos para criar ele.', p5: 'A DotMoon tem um plano de três anos para o Thrak. O treino começou em 26 de dezembro de 2026, e continua o caminho todo.', start: '26 dez 2026', end: '26 dez 2029', log: 'Registro do treino', day: 'Dia {} de {}',
  k6: 'Código aberto, pesos abertos', h6: 'Faz fork. Treina. Credita a DotMoon.', p6: 'O código e os pesos dele estão abertos. Baixa, continua treinando, faz o seu próprio ramo dele. Só diz de onde ele veio.', code: 'Ver o código', weights: 'Baixar os pesos', free: 'software grátis', skip: 'Pular',
  idle: 'Parado', updated: 'Atualizado', tokCount: '{} tokens', atStep: 'passo {}', next: 'Próximo: {} tokens', surgery: 'cirurgia: cérebro novo, mesmo Thrak', did: 'O THRAK FEZ ISSO', tokWord: 'TOKENS', stepWord: 'PASSOS', go: 'Bora' }
: { ago: 'updated {} ago', tokensOff: 'Hide his tokens', out: 'the next word out', day: 'Day {} of {}', idle: 'Idle', updated: 'Updated', tokCount: '{} tokens', atStep: 'step {}', next: 'Next: {} tokens', surgery: 'surgery: new brain, same Thrak', did: 'THRAK DID THAT', tokWord: 'TOKENS SEEN', stepWord: 'STEPS', skip: 'Skip', in: 'your words in', go: "Let's go" };
const say = (key, ...v) => { let s = T[key] ?? key; for (const x of v) s = s.replace('{}', x); return s; };
if (PT) { document.documentElement.lang = 'pt-BR'; document.querySelectorAll('[data-t]').forEach(e => { const v = T[e.dataset.t]; if (v) e.innerHTML = v; }); }
$('#skip').textContent = say('skip'); $('#milestoneOk').textContent = say('go');

/* ---------- His status, from his repository, every few seconds. ---------- */
const FROM = ['https://dotmoonai.github.io/Thrak/status.json', 'https://raw.githubusercontent.com/dotmoonAI/Thrak/main/status.json'];
let status = null; const heard = [];
async function load() {
  for (const url of FROM) { try { const r = await fetch(url + '?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) continue; const d = await r.json(); if (typeof d.step !== 'number') continue; status = d; heard.forEach(f => f(d)); return; } catch { /* the next one */ } }
}
const on = f => { heard.push(f); if (status) f(status); };
load(); setInterval(load, 5000);

/* ---------- The opening. A small clear glass button in the dark says "press". Pressing it starts the film, rendered ahead
   of time as video (every phone and laptop decodes it in hardware, so it never lags), with its boot sound, which the press is
   what lets a browser play. Wide screens get the wide shot, tall phones their own portrait shot. The film ends on his logo,
   and the page's own logo takes over in exactly that spot, then flies to the hero. ---------- */
const intro = $('#intro'), heroBox = $('#logo'), heroMark = new ThrakIntro.Intro(heroBox, { mode: 'mark', frame: .474 });
const hero = {}; let opened = false, started = false; heroBox.style.opacity = 0; heroMark.draw(0);
const shot = () => { const tall = innerWidth / innerHeight < .8, big = Math.max(innerWidth, innerHeight) * Math.min(devicePixelRatio || 1, 2) > 1500;
  return { tall, frame: tall ? .27 : .42, w: tall ? (big ? 1080 : 720) : (big ? 1920 : 1280), h: tall ? (big ? 1920 : 1280) : (big ? 1080 : 720), name: (tall ? 'P' : 'L') + (big ? '1080' : '720') }; };
const S = shot(), LEAD = 2.1, LOGO = 7.2;   // the film: 2.1 s of lead-in, then the intro; his logo is complete at 7.2 s
// His exact flat logo, drawn where the film's last frame has it (the video covers the screen, so it is scaled like the video).
const flat = document.createElement('canvas'); flat.className = 'flat'; intro.append(flat);
function drawFlat() {
  const W = innerWidth, H = innerHeight, d = Math.min(devicePixelRatio || 1, 2), k = Math.max(W / S.w, H / S.h), s = S.frame * S.h * k / 414, g = flat.getContext('2d');
  flat.width = Math.round(W * d); flat.height = Math.round(H * d); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H);
  g.translate(W / 2, H / 2); g.scale(s, s); g.translate(-800, -802);
  const path = P => { g.beginPath(); P.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); };
  path(ThrakLogo.BODY); g.fillStyle = '#f2f2f4'; g.fill(); path(ThrakLogo.OUT); g.fillStyle = '#e01b2b'; g.fill();
  return S.frame * S.h * k;   // the hexagon's height on screen
}
const video = document.createElement('video'); Object.assign(video, { playsInline: true, preload: 'auto', disablePictureInPicture: true });
video.setAttribute('playsinline', ''); video.src = `/thrak-intro/${S.name}.mp4`; intro.prepend(video);
/* If the film can't load or play, nobody is left on a black screen: before the press, a sharp file that fails falls back to the
   720p one; after the press, any error, or no picture within 2.5 s, goes straight to his logo and the page. */
let fellBack = false;
video.addEventListener('error', () => {
  if (!started && !fellBack && S.name.endsWith('1080')) { fellBack = true; video.src = `/thrak-intro/${S.name[0]}720.mp4`; video.load(); return; }
  if (started && !opened) land();
});
const soundBox = $('#sound'), soundBtn = soundBox.querySelector('button'), soundLabel = soundBtn.querySelector('span');
let muted = false; try { muted = sessionStorage.getItem('thrak-muted') === '1'; } catch { /* fine */ }
const showMute = () => { soundBtn.setAttribute('aria-pressed', String(!muted)); soundLabel.textContent = muted ? 'Sound off' : 'Sound on'; };
showMute();
function land() {
  if (opened) return; opened = true; try { sessionStorage.setItem('thrak-seen', '1'); } catch { /* fine */ }
  const hexH = drawFlat(), b = heroBox.getBoundingClientRect(), W = innerWidth, H = innerHeight;
  // From the film's logo to the hero's: the hero draws its hexagon at .474 of its box.
  const s = .474 * Math.min(b.width, b.height) / hexH, x = b.left + b.width / 2 - W / 2 * s, y = b.top + b.height / 2 - H / 2 * s;
  document.body.classList.add('ready'); intro.classList.add('gone'); video.style.opacity = 0; $('#press')?.remove();
  flat.style.transformOrigin = '0 0'; flat.style.transition = still ? 'none' : 'transform .95s cubic-bezier(.65,0,.2,1)'; requestAnimationFrame(() => requestAnimationFrame(() => { flat.style.transform = `translate(${x}px,${y}px) scale(${s})`; }));
  // The sound rings on past the picture, so the film keeps playing, unseen, until it ends.
  const tidy = () => { intro.remove(); $('#skip')?.remove(); soundLabel.textContent = 'Replay'; soundBox.classList.remove('playing'); };
  setTimeout(() => { heroBox.style.opacity = 1; intro.classList.add('done'); document.documentElement.style.overflow = '';
    setTimeout(() => { if (!started || video.ended || video.paused) tidy(); else video.addEventListener('ended', tidy, { once: true }); }, 500); }, still ? 0 : 1000);
}
function start() {
  if (started || opened) return; started = true; const press = $('#press'); press.classList.add('go');
  video.muted = muted; soundBox.classList.add('playing');
  video.play().then(() => {
    const watch = () => { if (opened) return; if (video.currentTime >= LOGO) land(); else requestAnimationFrame(watch); }; watch();
    video.addEventListener('ended', land, { once: true });
  }).catch(land);
  setTimeout(() => press.remove(), 900);
  setTimeout(() => { if (!opened && video.currentTime < .05) { video.pause(); land(); } }, 2500);
}
const skip = () => { if (!opened) { video.pause(); land(); } };
let seen = false; try { seen = sessionStorage.getItem('thrak-seen') === '1'; } catch { /* fine */ }
// Straight to the page for reduced motion, a direct link to a section, or a second visit in the same session.
if (still || location.hash || seen) { video.removeAttribute('src'); video.load(); land(); }
else {
  document.documentElement.style.overflow = 'hidden';
  const press = $('#press'), knob = press.querySelector('button');
  knob.addEventListener('click', start);
  // The glass leans toward the pointer.
  addEventListener('pointermove', e => { if (started) return; const x = e.clientX / innerWidth - .5, y = e.clientY / innerHeight - .5; knob.style.setProperty('--rx', (-y * 18).toFixed(2) + 'deg'); knob.style.setProperty('--ry', (x * 18).toFixed(2) + 'deg'); knob.style.setProperty('--gx', (50 + x * 40).toFixed(1) + '%'); knob.style.setProperty('--gy', (50 + y * 40).toFixed(1) + '%'); });
  $('#skip').onclick = skip; addEventListener('keydown', e => { if (e.key === 'Escape') skip(); });
}
// The sound control: mute or unmute the film while it plays; afterwards it replays it.
function replay() {
  const box = document.createElement('div'); box.id = 'replay'; const v = document.createElement('video'); Object.assign(v, { playsInline: true, preload: 'auto', muted });
  v.setAttribute('playsinline', ''); v.src = `/thrak-intro/${S.name}.mp4`; box.append(v); document.body.append(box); soundBox.classList.add('playing');
  const end = () => { box.classList.add('out'); soundBox.classList.remove('playing'); setTimeout(() => box.remove(), 800); };
  const watch = () => { if (!box.isConnected) return; if (v.currentTime >= LOGO + .4) end(); else requestAnimationFrame(watch); };
  v.play().then(watch).catch(end); box.addEventListener('pointerdown', () => { v.pause(); end(); });
}
soundBtn.addEventListener('click', e => {
  e.stopPropagation();
  if (opened && !$('#replay') && (!started || video.ended || video.paused || !intro.isConnected)) { replay(); return; }
  muted = !muted; video.muted = muted; const r = $('#replay video'); if (r) r.muted = muted; showMute(); try { sessionStorage.setItem('thrak-muted', muted ? '1' : '0'); } catch { /* fine */ }
});
// The hover: he goes dark to his red seam, leans toward you, and opens again. A tap does the same on a phone.
heroBox.addEventListener('pointerenter', () => heroMark.poke()); heroBox.addEventListener('click', () => heroMark.poke());
heroBox.addEventListener('pointermove', e => { const r = heroBox.getBoundingClientRect(); heroMark.leanTo = [(e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height * 2 - 1)]; });

/* ---------- The black hole under the hero. ---------- */
const holeCanvas = $('#hole'), hole = new ThrakWorld.Planet(holeCanvas); hole.cap = .8; /* a soft glow: few pixels do, and weak laptops stay smooth */ let seenHero = true, look = [0, 0], want = [0, 0], raf = 0, last = 0, clock = 0;
addEventListener('pointermove', e => { want = [e.clientX / innerWidth - .5, e.clientY / innerHeight - .5]; });
new IntersectionObserver(([e]) => { seenHero = e.isIntersecting; if (seenHero) tick(performance.now()); }).observe($('#hero'));
function tick(now) {
  cancelAnimationFrame(raf);
  // At most 30 frames a second, and fewer pixels if frames still come slowly.
  if (now - last < 31) { if (seenHero && !still) raf = requestAnimationFrame(tick); return; }
  const raw = (now - last) / 1000; if (raw > .06 && raw < .5 && hole.cap > .45) hole.cap *= .9; const dt = Math.min(.05, raw || 0); last = now; clock += dt; look = look.map((v, i) => v + (want[i] - v) * (1 - Math.exp(-dt * 3)));
  const b = holeCanvas.getBoundingClientRect(), W = b.width, H = b.height, R = Math.max(W * .9, H * 1.2), y = H * .84 + R;
  hole.draw(W, H, W / 2, y, R, 0, Math.PI, clock * .01, [look[0] * 1.5, .9 - look[1] * .5, -.12], clock);
  if (seenHero && !still) raf = requestAnimationFrame(tick);
}
tick(performance.now());

/* ---------- The live pill. ---------- */
on(d => { const live = (d.status_label || 'live').toLowerCase() === 'live'; $('#pill').classList.toggle('idle', !live); $('#pill2').classList.toggle('idle', !live); if (!live) $('#pill span').textContent = say('idle'); $('#pillStep').textContent = '· ' + say('atStep', fmt(d.step)); hero.step = d.step; });

/* ---------- What he said last, in his own tokens: his real tokenizer, from his repository. ---------- */
let encode = null, lastText = '', typing = 0;
fetch('https://raw.githubusercontent.com/dotmoonAI/Thrak/main/train/bpe.json').then(r => r.json()).then(({ merges }) => {
  const rank = new Map(merges.map(([a, b], i) => [a + ',' + b, i])), bytes = []; for (let i = 0; i < 256; i++) bytes.push([i]); merges.forEach(([a, b], i) => { bytes[256 + i] = bytes[a].concat(bytes[b]); });
  const te = new TextEncoder(), td = new TextDecoder(), cache = new Map();
  const word = w => { if (cache.has(w)) return cache.get(w); let s = [...te.encode(w)]; for (;;) { let best = Infinity, at = -1; for (let i = 0; i < s.length - 1; i++) { const r = rank.get(s[i] + ',' + s[i + 1]); if (r !== undefined && r < best) { best = r; at = i; } } if (at < 0) break; s.splice(at, 2, 256 + best); } cache.set(w, s); return s; };
  encode = text => (text.match(/ ?[A-Za-z]+| ?[0-9]+| ?[^\sA-Za-z0-9]+|\s+(?!\S)|\s+/g) || []).flatMap(word).map(id => td.decode(new Uint8Array(bytes[id])));
  if (lastText) speak(lastText, true);
}).catch(() => {});
function speak(text, again) {
  if (text === lastText && !again) return; lastText = text; const el = $('#last'), tokens = encode ? encode(text) : text.split(/(?<=\s)/); clearInterval(typing);
  $('#lastTokens').textContent = encode ? say('tokCount', tokens.length) : '';
  const had = el.querySelector('.tok'); if (had && !again && !still) { el.classList.add('leave'); $('#pill2').classList.remove('flash'); void el.offsetWidth; $('#pill2').classList.add('flash'); setTimeout(() => { el.classList.remove('leave'); write(); }, 520); } else write();
  function write() { el.replaceChildren(); const cur = Object.assign(document.createElement('span'), { className: 'cur' }); el.append(cur); let i = 0;
  const one = () => { if (i >= tokens.length) { clearInterval(typing); return; } const s = Object.assign(document.createElement('span'), { className: 'tok' }); s.textContent = tokens[i++].replace(/\n/g, ' '); el.insertBefore(s, cur); };
  if (still) { while (i < tokens.length) one(); return; } typing = setInterval(one, 70); }
}
on(d => { const text = (d.last_said || (d.samples || []).at(-1) || '').trim(); $('#lastStep').textContent = say('atStep', fmt(d.step)); updatedAt = d.updated_at ? new Date(d.updated_at) : null; ago(); if (text && saidSeen) speak('“' + text.replace(/\s*\n\s*/g, ' ') + '”'); else pendingSaid = text; });
let saidSeen = false, pendingSaid = '', updatedAt = null;
function ago() { if (!updatedAt) return; const s = Math.max(0, (Date.now() - updatedAt) / 1000), rtf = new Intl.RelativeTimeFormat(PT ? 'pt-BR' : 'en', { numeric: 'auto' }), v = s < 60 ? rtf.format(-Math.round(s), 'second') : s < 3600 ? rtf.format(-Math.round(s / 60), 'minute') : s < 86400 ? rtf.format(-Math.round(s / 3600), 'hour') : rtf.format(-Math.round(s / 86400), 'day'); $('#ago').textContent = (PT ? 'atualizado ' : 'updated ') + v; }
setInterval(ago, 1000);
new IntersectionObserver(([e]) => { if (e.isIntersecting && !saidSeen) { saidSeen = true; if (pendingSaid) speak('“' + pendingSaid.replace(/\s*\n\s*/g, ' ') + '”'); } }, { threshold: .4 }).observe($('#live .studio'));
$('#tokBtn').onclick = () => { const raw = $('#last').classList.toggle('raw'); $('#tokBtn').textContent = raw ? (T.tokens || 'Show his tokens') : say('tokensOff'); };
$('#tokBtn').textContent = say('tokensOff');

/* ---------- The numbers: they count up when you get there, and roll when they change. ---------- */
const shown = { sStep: 0, sLoss: 0, sTok: 0 }, goal = { sStep: 0, sLoss: 0, sTok: 0 }; let numbersSeen = false, rolling = 0;
function roll() { cancelAnimationFrame(rolling); const step = () => { let more = false; for (const k in goal) { const d = goal[k] - shown[k]; if (Math.abs(d) > (k === 'sLoss' ? .0004 : .5)) { shown[k] += d * .08; more = true; } else shown[k] = goal[k]; $('#' + k).textContent = k === 'sLoss' ? shown[k].toFixed(4) : fmt(Math.round(shown[k])); } if (more) rolling = requestAnimationFrame(step); }; step(); }
new IntersectionObserver(([e]) => { if (e.isIntersecting && !numbersSeen) { numbersSeen = true; roll(); } }, { threshold: .3 }).observe($('.nums'));
const MILES = [100000, 250000, 500000, 1e6, 2e6, 5e6, 1e7, 2.5e7, 5e7, 1e8, 2.5e8, 5e8, 1e9];
on(d => {
  goal.sStep = d.step; goal.sLoss = Number(d.loss) || 0; goal.sTok = d.tokens_seen || 0; if (numbersSeen) roll(); else if (still) { numbersSeen = true; roll(); }
  const tok = d.tokens_seen || 0, next = MILES.find(m => m > tok) || MILES.at(-1), prev = [...MILES].reverse().find(m => m <= tok) || 0, pct = clamp((tok - prev) / (next - prev));
  $('#nextName').textContent = say('next', fmt(next)) + ' · ' + Math.floor(pct * 100) + '%'; growth(d); $('#nextBar').style.width = (pct * 100).toFixed(1) + '%'; $('#state').textContent = d.status || '';
});

/* ---------- How far he has read: tokens seen at each step, from his own training log, drawn as he goes. ---------- */
const gc = $('#growth'), gg = gc.getContext('2d'); let points = [], drawn = 0, gRaf = 0, gSeen = false;
function growth(d) {
  const p = []; for (const h of d.history || []) { const m = h.match(/Step\s+([\d,]+):\s*([\d,]+)\s+tokens/i); if (m) p.push([+m[1].replace(/,/g, ''), +m[2].replace(/,/g, '')]); }
  if (d.step && d.tokens_seen) p.push([d.step, d.tokens_seen]); const seen = new Map(); p.forEach(([a, b]) => seen.set(a, b)); points = [...seen].sort((a, b) => a[0] - b[0]); if (points.length && points[0][0] > 0) points.unshift([0, 0]); paint();
}
function paint() {
  cancelAnimationFrame(gRaf); const b = gc.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2); if (!b.width || points.length < 2) return; gc.width = b.width * dpr; gc.height = b.height * dpr; gg.setTransform(dpr, 0, 0, dpr, 0, 0);
  const W = b.width, H = b.height, X = points.at(-1)[0] || 1, Y = points.at(-1)[1] * 1.08 || 1, px = ([x, y]) => [8 + x / X * (W - 24), H - 22 - y / Y * (H - 36)];
  const step = () => {
    drawn = gSeen ? Math.min(1, drawn + .02) : drawn; gg.clearRect(0, 0, W, H);
    gg.strokeStyle = 'rgb(255 255 255 / .07)'; gg.lineWidth = 1; for (let i = 1; i <= 3; i++) { const y = H - 22 - i / 3 * (H - 36); gg.beginPath(); gg.moveTo(8, y); gg.lineTo(W - 16, y); gg.stroke(); }
    gg.font = '600 11px ui-monospace,Menlo,monospace'; gg.fillStyle = '#5c5c66'; gg.textAlign = 'left'; gg.fillText('0', 8, H - 4); gg.textAlign = 'right'; gg.fillText(fmt(X), W - 16, H - 4);
    const n = (points.length - 1) * (still ? 1 : 1 - (1 - drawn) ** 3), full = Math.floor(n); gg.beginPath(); for (let i = 0; i <= full; i++) { const [x, y] = px(points[i]); i ? gg.lineTo(x, y) : gg.moveTo(x, y); }
    let tip = px(points[full]); if (full < points.length - 1) { const a = px(points[full]), c = px(points[full + 1]), f = n - full; tip = [a[0] + (c[0] - a[0]) * f, a[1] + (c[1] - a[1]) * f]; gg.lineTo(...tip); }
    gg.strokeStyle = '#e01b2b'; gg.lineWidth = 2.5; gg.lineJoin = 'round'; gg.stroke();
    for (let i = 1; i <= full; i++) { const [x, y] = px(points[i]); gg.fillStyle = '#e01b2b'; gg.beginPath(); gg.arc(x, y, 2.5, 0, 7); gg.fill(); }
    const pulse = (performance.now() / 1000) % 1.6 / 1.6; gg.fillStyle = '#f2f2f4'; gg.beginPath(); gg.arc(tip[0], tip[1], 5, 0, 7); gg.fill(); gg.strokeStyle = `rgb(224 27 43 / ${1 - pulse})`; gg.lineWidth = 2; gg.beginPath(); gg.arc(tip[0], tip[1], 5 + pulse * 14, 0, 7); gg.stroke();
    if (!still) gRaf = requestAnimationFrame(step);
  }; step();
}
new IntersectionObserver(([e]) => { gSeen = e.isIntersecting || gSeen; if (e.isIntersecting) paint(); else cancelAnimationFrame(gRaf); }, { threshold: .3 }).observe(gc); addEventListener('resize', paint);

/* ---------- How he learned to talk: each line decodes itself when you get to it. ---------- */
const NOISE = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ?!.,:;';
function decode(el, text) {
  if (still) { el.textContent = text; return; } let t = 0; const n = text.length, id = setInterval(() => { t += 1; const k = Math.floor(t * Math.max(1, n / 24)); el.textContent = text.slice(0, k) + [...text.slice(k, k + 12)].map(c => c === ' ' ? ' ' : NOISE[Math.floor(Math.random() * NOISE.length)]).join(''); if (k >= n) { clearInterval(id); el.textContent = text; } }, 34);
}
let stepsMade = false;
on(d => {
  if (stepsMade || !d.samples?.length) return; stepsMade = true; const box = $('#steps'), seen = new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting) return; seen.unobserve(e.target); e.target.classList.add('in'); decode(e.target.querySelector('.txt'), e.target.dataset.text); }), { threshold: .6 });
  for (const line of d.samples) {
    const m = line.match(/^Step\s+([\d,]+)([^:]*):\s*(.*)$/); if (!m) continue; const step = +m[1].replace(/,/g, ''), extra = m[2].trim(), text = m[3].replace(/\s*\(pure gibberish\)\s*$/, '');
    const row = document.createElement('div'); row.className = 'step up' + (step < 28550 ? ' noise' : '') + (/surgery/i.test(extra) ? ' mark' : ''); row.dataset.text = text;
    row.innerHTML = `<span class="at"></span><span class="body"><span class="txt"></span></span>`; row.querySelector('.at').textContent = fmt(step); row.querySelector('.txt').textContent = ' ';
    if (/surgery/i.test(extra)) { const note = document.createElement('span'); note.className = 'note'; note.textContent = say('surgery'); row.querySelector('.txt').after(note); }
    box.append(row); seen.observe(row);
  }
});

/* ---------- Inside him: six layers, and a signal going up through them. ---------- */
{ const stack = $('.stack'); for (let i = 1; i <= 6; i++) { const l = document.createElement('div'); l.className = 'layer'; l.style.setProperty('--i', i); l.textContent = (PT ? 'camada ' : 'layer ') + i; stack.append(l); } const out = document.createElement('div'); out.className = 'io'; out.textContent = say('out'); stack.append(out); }

/* ---------- The plan: where today is, in three years. ---------- */
{ const start = Date.UTC(2026, 11, 26), end = Date.UTC(2029, 11, 26), days = Math.round((end - start) / 864e5), day = clamp(Math.floor((Date.now() - start) / 864e5) + 1, 1, days), pct = day / days;
  $('#planDay').textContent = say('day', fmt(day), fmt(days)); new IntersectionObserver(([e]) => { if (e.isIntersecting) { $('#planBar').style.width = Math.max(.6, pct * 100) + '%'; $('#planDot').style.left = Math.max(.6, pct * 100) + '%'; } }, { threshold: .5 }).observe($('.plan')); }
on(d => { $('#history').replaceChildren(...[...(d.history || [])].reverse().map(h => Object.assign(document.createElement('li'), { textContent: h }))); });

/* ---------- Things come up as you scroll. ---------- */
const rise = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); rise.unobserve(e.target); } }), { threshold: .15 });
document.querySelectorAll('.up').forEach(e => rise.observe(e));

/* ---------- Milestones: once per device, when he crosses one. ---------- */
const TOK_M = [100000, 250000, 500000, 1e6, 2e6, 5e6, 1e7, 2.5e7, 5e7, 1e8], STEP_M = [1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000, 500000, 1e6], KEY = 'thrak-milestones-seen-v1';
let marked = []; try { marked = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { /* none */ } const before = new Set(marked), first = !before.size, queue = [], done = new Set(); let open = false;
const mark = id => { if (!marked.includes(id)) { marked.push(id); try { localStorage.setItem(KEY, JSON.stringify(marked)); } catch { /* fine */ } } };
on(d => { for (const [kind, list, val] of [['tokens', TOK_M, d.tokens_seen || 0], ['steps', STEP_M, d.step || 0]]) { const crossed = list.filter(m => val >= m); if (!crossed.length) continue; const top = crossed.at(-1), id = kind + ':' + top; crossed.forEach(m => mark(kind + ':' + m)); if (first) { done.add(id); continue; } if (!before.has(id) && !done.has(id)) { done.add(id); queue.push({ kind, top }); } } next(); });
function next() { if (open || !queue.length || !opened) return; const b = queue.shift(); open = true; $('#milestoneText').innerHTML = `${fmt(b.top)} ${b.kind === 'tokens' ? say('tokWord') : say('stepWord')}<br><span class="red">${say('did')}</span>`; $('#milestone').classList.add('show'); confetti(); }
$('#milestoneOk').onclick = () => { $('#milestone').classList.remove('show'); open = false; next(); };
const fx = $('#fx'), g = fx.getContext('2d'); let parts = [], flying = false;
const size = () => { fx.width = innerWidth * devicePixelRatio; fx.height = innerHeight * devicePixelRatio; }; addEventListener('resize', size); size();
function confetti() {
  if (still) return; const W = fx.width, H = fx.height, d = devicePixelRatio, cols = ['#e01b2b', '#f2f2f4', '#ff4d5a', '#8a8a96'];
  for (let i = 0; i < 150; i++) parts.push({ x: Math.random() * W, y: -20 - Math.random() * H * .4, vx: (Math.random() - .5) * 3 * d, vy: (2 + Math.random() * 4) * d, s: (5 + Math.random() * 7) * d, r: Math.random() * 3, vr: (Math.random() - .5) * .3, c: cols[i % 4], life: 220 });
  if (!flying) { flying = true; requestAnimationFrame(fly); }
}
function fly() { g.clearRect(0, 0, fx.width, fx.height); parts = parts.filter(p => p.life-- > 0 && p.y < fx.height + 40); for (const p of parts) { p.x += p.vx; p.y += p.vy; p.vy += .05 * devicePixelRatio; g.save(); g.translate(p.x, p.y); g.rotate(p.r += p.vr); g.fillStyle = p.c; g.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); g.restore(); } if (parts.length) requestAnimationFrame(fly); else flying = false; }
})();
