// Uses the whole app the way a person would, with a pretend server that answers from the real screen it is sent.
//   node tests/desk.mjs target/debug/moonwalk [gift]
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { connect as talkLive, seen as live } from './live.mjs';

const [, , app, edition] = process.argv, win = process.platform === 'win32', byPage = win, PICTURES = process.env.PICTURES || 'tests/pictures';
const wait = ms => new Promise(r => setTimeout(r, ms));
mkdirSync(PICTURES, { recursive: true });
let n = 0;
const picture = name => { const file = `${PICTURES}/${String(++n).padStart(2, '0')}-${name}.png`; try { win ? execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $b = [Windows.Forms.Screen]::PrimaryScreen.Bounds; $i = New-Object Drawing.Bitmap $b.Width, $b.Height; [Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location, [Drawing.Point]::Empty, $b.Size); $i.Save('${resolve(file)}')`]) : byPage ? execFileSync('screencapture', ['-x', file]) : execFileSync('import', ['-window', 'root', file]); } catch (e) { console.log('     (no picture:', e.message.split('\n')[0], ')'); } };
const x = (...a) => String(execFileSync('xdotool', a)).trim();

// ---------- the pretend server ----------

const seen = [];
const id = (screen, name) => { const line = screen.split('\n').find(l => /^\d+ (?!text )/.test(l) && name.test(l)); return line ? Number(line.split(' ')[0]) : null; };
const step = (action, more = {}) => ({ do: action, id: null, text: null, x: null, y: null, ask: null, ...more });
const plans = {
  greet: b => {
    const at = name => id(b.screen, name);
    if (/Hello Buzz true/i.test(b.screen)) return { say: 'It says hello to Buzz.', steps: [], finished: true };
    if (at(/"Name"/) === null) return { say: 'I can’t see the form.', steps: [], finished: true };
    return { say: '', steps: [step('type', { id: at(/"Name"/), text: 'Buzz' }), step('click', { id: at(/"Loud"/) }), step('click', { id: at(/"Greet"/) })], finished: false };
  },
};
/** Whether it can talk live. When it can't, the app has to manage without. */
let talks = true, about = null;
/** Every time it asked whether something has happened yet. */
const looks = [];
const lines = new Set();
/** The newer version there is, and what was downloaded of it. */
let newer = {}, update = null;
const downloads = [];
const server = createServer((q, r) => {
  const parts = [], json = (data, status = 200) => { r.writeHead(status, { 'content-type': 'application/json' }); r.end(JSON.stringify(data)); };
  q.on('data', d => parts.push(d)).on('end', () => {
    const url = new URL(q.url, 'http://x'), path = url.pathname;
    if (path === '/updates/versions.json') return json(newer);
    if (path.startsWith('/updates/')) { downloads.push(path); r.writeHead(200, { 'content-type': 'application/octet-stream' }); return r.end(update); }
    if (path === '/auth/v1/settings') return json({ external: { google: true, github: true } });
    if (path === '/auth/v1/authorize') { r.writeHead(302, { location: `${url.searchParams.get('redirect_to')}?code=abc` }); return r.end(); }
    if (path === '/auth/v1/token') return json({ access_token: 'a', refresh_token: 'r', expires_in: 3600, user: { email: 'max@example.com', user_metadata: { full_name: 'Max Moon' } } });
    if (path.endsWith('/usage')) return json({ used: 460, limit: 2000, resets: '2026-12-28T00:00:00Z' });
    if (path.endsWith('/remember')) return json({ notes: [] });
    if (path.endsWith('/live') && talks) { about = JSON.parse(Buffer.concat(parts)); return json({ url: `ws://127.0.0.1:${server.address().port}/line`, device: 'computer', hello: { setup: { model: 'pretend' } } }); }
    if (path.endsWith('/watch')) {
      const b = JSON.parse(Buffer.concat(parts)), there = /"Zoe"/.test(b.screen);
      looks.push(b);
      return json({ happened: there, say: there ? 'Zoe is here.' : '', next: 600 });
    }
    if (!path.endsWith('/think')) return json({ error: 'not here' }, 404);
    const b = JSON.parse(Buffer.concat(parts));
    seen.push(b);
    json(plans[b.goal.split(' ')[0].toLowerCase()](b));
  });
});
server.on('upgrade', (q, socket) => { lines.add(socket); talkLive(q, socket); });
await new Promise(r => server.listen(0, '127.0.0.1', r));

// ---------- looking inside, and using it from outside ----------

let page; // on Windows the page can be reached the way a browser's tools do it
async function reach() {
  const tab = (await (await fetch('http://127.0.0.1:9222/json')).json()).find(t => t.type === 'page'), waiting = new Map();
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((r, no) => { socket.onopen = r; socket.onerror = no; });
  socket.onmessage = ({ data }) => { const m = JSON.parse(data); waiting.get(m.id)?.(m); };
  let id = 0;
  return expression => new Promise(r => { waiting.set(++id, r); socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, userGesture: true } })); });
}
const run = win ? async code => {
  page ||= await reach();
  const { result } = await page(`(async()=>{${code}})()`);
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || 'the page failed');
  return result.result.value;
} : code => new Promise((r, no) => {
  let said = '';
  const line = connect({ port: 9222, host: '127.0.0.1', allowHalfOpen: true }, () => line.end(code));
  line.on('data', d => { said += d; }).on('error', no).on('end', () => { const a = JSON.parse(said || 'null'); a && 'ok' in a ? r(a.ok) : no(new Error(a?.error || 'the page never answered')); });
});
/** Frozen? Then this says what every thread is waiting for. The page first, before it goes on. */
let stuck = 0;
const freeze = () => {
  if (stuck > 2 || win) return;
  stuck++;
  for (const name of ['WebKitWebProcess', 'moonwalk']) try {
    const pid = execFileSync('pgrep', ['-n', '-f', `${name}( |$)`], { encoding: 'utf8' }).trim();
    const [tool, ...args] = [...process.getuid() ? ['sudo', '-n'] : [], 'gdb', '-p', pid, '-batch', '-ex', 'set pagination off', '-ex', 'thread apply all bt 30'];
    const all = execFileSync(tool, args, { encoding: 'utf8', timeout: 60_000, maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] });
    writeFileSync(`${PICTURES}/frozen-${name}-${stuck}.txt`, all);
    console.log(`frozen, so ${name} is in frozen-${name}-${stuck}.txt`);
  } catch (e) { console.log(`frozen, but no look inside ${name}:`, String(e.message).slice(0, 200)); }
};
/** The page's answer. It normally takes a few milliseconds. */
const answer = async code => { const late = setTimeout(freeze, 3000); try { return await run(code); } finally { clearTimeout(late); } };
const until = async (what, code, ms = 20_000) => {
  let last;
  for (const end = Date.now() + ms; Date.now() < end; await wait(120)) { last = await answer(`return ${code}`).catch(e => e.message); if (last && typeof last !== 'string') return console.log('ok  ', what), last; }
  picture('failed');
  console.log('what it showed:', JSON.stringify(await run('return window.story').catch(() => '') ?? '').slice(-1500));
  console.log('the line:', JSON.stringify(live.slice(-3)).slice(0, 1500), 'it saw:', JSON.stringify(seen.at(-1)?.screen ?? '').slice(0, 900), 'mode:', await run(`return ${mode}`).catch(() => ''), 'looks:', looks.length, JSON.stringify(looks.slice(-1)).slice(0, 500));
  throw new Error(`${what} never happened (${last}). It shows: ${await run('return document.querySelector("main").innerText.slice(0, 300)').catch(() => '')}`);
};
const check = (what, good, extra = '') => { if (!good) { picture('failed'); throw new Error(`${what} ${extra}`); } console.log('ok  ', what); };
/** Presses something with the real mouse. Elsewhere than on Linux the page does it. */
async function press(what) {
  await until(`${what} is there`, `(() => { const e = document.querySelector('${what}'), b = e.getBoundingClientRect(), at = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return e.contains(at) || !!at?.contains(e) && at !== document.body; })()`);
  await wait(250);
  if (byPage) return run(`document.querySelector('${what}').click()`);
  const [left, top] = await run(`const b = document.querySelector('${what}').getBoundingClientRect(); return [(b.x + b.width / 2) * devicePixelRatio, (b.y + b.height / 2) * devicePixelRatio]`);
  const [, wx, wy] = x('search', '--onlyvisible', '--name', '^Moonwalk$', 'getwindowgeometry').match(/Position: (-?\d+),(-?\d+)/);
  x('mousemove', String(Math.round(+wx + left)), String(Math.round(+wy + top)));
  await wait(60);
  x('click', '1');
}
/** Asks for something the way a person does: the shortcut, the words, Enter. */
async function say(words) {
  // What it shows from here on, in case something goes wrong.
  await run(`window.story = []; window.told ??= new MutationObserver(() => { const now = [document.querySelector('#bar').dataset.mode, document.querySelector('#status').textContent, document.querySelector('#words').textContent].join(' | '); if (window.story.at(-1)?.[1] !== now) window.story.push([Math.round(performance.now()), now]); }); window.told.observe(document.querySelector('main'), { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-mode'] })`);
  if (byPage) { await run(`document.querySelector('#open').click()`); await until('it opens', `['island', 'listening'].includes(document.querySelector('#bar').dataset.mode)`); await wait(300); await run(`const t = document.querySelector('#text'); t.value = '${words}'; t.dispatchEvent(new Event('input')); document.querySelector('#row').requestSubmit()`); return; }
  x('key', 'ctrl+shift+space');
  await until('the shortcut opens it', `['island', 'listening'].includes(document.querySelector('#bar').dataset.mode)`);
  await wait(500);
  x('type', '--delay', '12', words);
  const typed = Date.now();
  await until('it hears the keys', `document.querySelector('#text').value === '${words}'`);
  console.log(`     the last one after ${Date.now() - typed} ms, drawing ${await run(`let n = 0; const end = performance.now() + 500; await new Promise(r => { const f = () => { n++; performance.now() < end ? requestAnimationFrame(f) : r(); }; f(); }); return n * 2`)} times a second`);
  x('key', 'Return');
}
const mode = `document.querySelector('#bar').dataset.mode`, words = `document.querySelector('#words').textContent`;

// ---------- the test ----------

const home = mkdtempSync(join(tmpdir(), 'moonwalk-'));
const talking = join(home, 'talking'); // while this file is there, somebody is talking
const talk = async (ms, then = 0) => { writeFileSync(talking, ''); await wait(ms); rmSync(talking); await wait(then); };
const env = { ...process.env, MOONWALK_TALKING: talking, MOONWALK_URL: `http://127.0.0.1:${server.address().port}`, MOONWALK_UPDATES: `http://127.0.0.1:${server.address().port}/updates`, HOME: home };
if (edition) env.MOONWALK_GIFT = '1'; else delete env.MOONWALK_GIFT;
if (!byPage) { // a browser that only follows the way back
  writeFileSync(join(home, 'xdg-open'), '#!/bin/sh\nexec curl -sL --noproxy "*" "$1" -o /dev/null\n');
  chmodSync(join(home, 'xdg-open'), 0o755);
  env.PATH = `${home}:${env.PATH}`;
}
const show = () => byPage ? spawn('tests\\form.exe') : spawn(process.env.PYTHON || '/usr/bin/python3', ['tests/form.py'], { stdio: 'inherit' });
// On Windows it replaces its own file later, so it gets one of its own.
const mine = win ? join(home, 'MoonwalkHere.exe') : app;
if (win) copyFileSync(app, mine);
let form = show();
await wait(2500);
const started = Date.now(), moon = spawn(mine, { env, stdio: 'inherit' });
let gone = null;
moon.on('exit', code => { gone = code ?? 'killed'; });
try {
  await until('the page is up', `!!document.querySelector('.view.on')`, 25_000);
  console.log('     after', Date.now() - started, 'ms');
  await wait(700); picture('opening');
  if (edition) {
    await until('the gift is wrapped', `!!document.querySelector('#gift.on.tied') && !!document.querySelector('#unwrap').textContent`);
    await wait(2600); picture('gift');
    await press('#unwrap');
    await wait(1300); picture('gift-opening');
  }
  await until('the door shows', `!!document.querySelector('#door.on') && !document.querySelector('.landing') && !document.querySelector('[data-provider=google]').hidden`, 25_000);
  await wait(1200);
  for (const [lang, text] of [['pt', 'Agora não'], ['en', 'Not now']]) {
    await press(`#door [data-lang=${lang}]`);
    await until(`it speaks ${lang}`, `document.querySelector('#leave').textContent === '${text}'`);
  }
  await wait(500); picture('door');
  await press('[data-provider=google]');
  if (byPage) {
    await wait(1500);
    await fetch('http://127.0.0.1:53682/callback?code=abc').catch(() => {}); // where a browser would come back to
    // A browser really opened, and says hello over everything. The window to work in has to be the last one used.
    try { win ? execFileSync('taskkill', ['/F', '/IM', 'msedge.exe'], { stdio: 'ignore' }) : execFileSync('killall', ['Safari'], { stdio: 'ignore' }); } catch { /* none did */ }
    form.kill(); form = show();
  }
  await until('signed in, and the intro plays', `!!document.querySelector('#intro.on')`);
  await wait(3000); picture('intro');
  await press('#skip');
  await until('it lives on the edge', `!!document.querySelector('#bar.on')`);
  await until('it asks whether it may always listen', `${mode} === 'ask' && /just talk/.test(${words})`);
  await wait(700); picture('listen');
  await press('#no');
  await until('it greets you', `/Max/.test(document.querySelector('#text').placeholder)`);
  await wait(900); picture('home');
  const size = await run('return [innerWidth, innerHeight, screen.width]');
  check('the window is small now', size[0] === 760, size);

  if (!byPage) { // a click beside the glass reaches the app underneath, and Escape puts the bar away
    const [, fx, fy] = x('search', '--name', '^Moonwalk test$', 'getwindowgeometry').match(/Position: (-?\d+),(-?\d+)/);
    x('mousemove', String(+fx + 150), String(+fy + 260)); await wait(200); x('click', '1'); await wait(300);
    check('clicks beside the glass go through', x('getactivewindow', 'getwindowname') === 'Moonwalk test');
    x('key', 'ctrl+shift+space'); await wait(700);
  }
  await run(`const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }); document.activeElement.dispatchEvent(e)`);
  await until('Escape puts it away', `${mode} === 'idle'`);
  await wait(900); picture('idle');

  await say('greet Buzz');
  await wait(900); picture('working');
  await until('it fills in a real form and says so', `/hello to Buzz/.test(${words}) || ${mode} === 'answer' && ${words}`);
  check('it did it over the live line', String(live.filter(l => l.did).map(l => l.did)) === 'type,click,click' && !seen.length, JSON.stringify(live).slice(0, 1500));
  check('the form says hello', live.some(l => /Hello Buzz true/i.test(l.screen || l.text)));
  check('it says it is a computer, and what time it is', about.device === 'computer' && /20\d\d/.test(about.time), JSON.stringify(about));
  check('it never read the password', !JSON.stringify(live).includes('hunter2'));
  await wait(400); picture('done');
  await wait(1500);

  await say('send it');
  await until('it asks first', `${words}.includes('Bea')`);
  await wait(700); picture('question');
  await press('#yes');
  await until('and then does it', `/Sent/.test(${words})`);
  await wait(1500);

  if (!byPage) {
    await say('slow down');
    for (const end = Date.now() + 20_000; !live.some(l => l.did === 'wait') && Date.now() < end;) await wait(50);
    await wait(300);
    for (let i = 0; i < 12; i++) { x('mousemove_relative', '--', '9', '6'); await wait(16); }
    await until('it lets go when you take the mouse', `${mode} !== 'status'`, 4000);
    picture('grabbed');
  }

  // Your voice, while you are still talking. The pretend microphone beeps.
  await run(`document.querySelector('#open').click()`);
  await until('it listens', `${mode} === 'listening'`);
  await wait(600);
  const before = live.length;
  await talk(900);
  // A little pause, for as long as it takes to be noticed. How long that is depends on how busy this computer is.
  for (const end = Date.now() + 2000; !live.slice(before).some(l => l.sound) && Date.now() < end;) await wait(10);
  writeFileSync(talking, ''); // and on you go
  await wait(900);
  picture('talking');
  await wait(700); rmSync(talking);
  await until('it answers in its own voice', `/Scrolled/.test(${words})`);
  // Either it had already heard back about that, or it learned with your next words that it was done.
  const [first, second] = live.slice(before).flatMap((l, i) => l.sound ? [i] : []), after = live.slice(before);
  check('it scrolled while you were still talking', after.slice(first, second).some(l => l.did === 'scroll') || /already done: scroll/.test(after[second]?.text), JSON.stringify(after).slice(0, 900));
  const voice = live.filter(l => l.sound);
  check('it only got what was new, and saw the screen', voice.length === 2 && voice.every(v => v.sound > 16_000 && v.sound < 100_000) && voice.at(-1).pictures > 0, JSON.stringify(voice));
  console.log('     ', voice.map(v => `${v.sound / 32000}s`).join(', '));
  await until('and rests', `${mode} === 'idle'`);

  // Without being called, once it may. What isn't meant for it doesn't bother you.
  await run(`document.querySelector('#moon').click()`); await wait(500);
  await run(`document.querySelector('#options').click()`); await wait(700);
  await run(`document.querySelector('[data-set=free]').click()`); await wait(300);
  picture('always listening');
  await run(`document.querySelector('#moon').click()`); await wait(600);
  await run(`window.modes = []; new MutationObserver(() => window.modes.push(document.querySelector('#bar').dataset.mode)).observe(document.querySelector('#bar'), { attributeFilter: ['data-mode'] })`);
  await talk(900, 1500);
  for (const end = Date.now() + 8000; live.filter(l => l.sound).length < 3 && Date.now() < end;) await wait(50);
  check('it hears you without being called', live.filter(l => l.sound).length === 3);
  await wait(1200);
  check('and stays out of what is not meant for it', (await run('return window.modes.join()')) === '', await run('return window.modes.join()'));
  await run(`document.querySelector('#moon').click()`); await wait(500);
  await run(`document.querySelector('#options').click()`); await wait(700);
  await run(`document.querySelector('[data-set=free]').click()`); await wait(300);

  // Without its voice, the words go to a box you can put anywhere.
  await run(`document.querySelector('[data-set=voice]').click()`); await wait(300);
  await run(`document.querySelector('#moon').click()`); await wait(1500);
  picture('box resting');
  await say('greet Buzz');
  await until('it does it without its voice', `${mode} !== 'idle'`);
  for (const end = Date.now() + 20_000; !live.slice(-1)[0]?.screen?.match(/Hello Buzz true/i) && Date.now() < end;) await wait(50);
  for (const ms of [150, 350, 900, 1500]) { await wait(ms); picture(`box talking ${ms}`); }
  if (!byPage) {
    const box = () => x('search', '--name', 'words$', 'getwindowgeometry').match(/Position: (-?\d+),(-?\d+)[^]*Geometry: (\d+)x(\d+)/).slice(1).map(Number), [bx, by, bw, bh] = box();
    await wait(4500);
    x('mousemove', String(bx + bw / 2), String(by + bh / 2)); await wait(150); x('mousedown', '1');
    for (let i = 1; i <= 20; i++) { x('mousemove', String(bx + bw / 2 - i * 30), String(by + bh / 2 - i * 15)); await wait(16); }
    x('mouseup', '1'); await wait(500);
    const now = box();
    check('you can drag it anywhere', Math.abs(now[0] - (bx - 600)) < 4 && Math.abs(now[1] - (by - 300)) < 4, `${[bx, by]} to ${now}`);
    picture('box dragged');
  } else await wait(4500);
  await until('and that is done too', `${mode} === 'idle'`);
  await run(`document.querySelector('#moon').click()`); await wait(500);
  await run(`document.querySelector('#options').click()`); await wait(700);
  await run(`document.querySelector('[data-set=voice]').click()`); await wait(300);
  await run(`document.querySelector('#moon').click()`); await wait(700);

  // A routine: taught in words, then there in the settings, and one tap runs it.
  await say('learn this');
  await until('it learns a routine', `/Learned/.test(${words})`);
  await until('and rests again', `${mode} === 'idle'`);
  await run(`document.querySelector('#moon').click()`); await wait(500);
  await run(`document.querySelector('#options').click()`); await wait(500);
  await run(`document.querySelector('#memory-row').click()`); await wait(900);
  check('it is in the settings', (await run(`return document.querySelector('.routine b')?.textContent`)) === 'Wave');
  picture('routines');
  await run(`document.querySelector('.routine button').click()`);
  await until('one tap runs it', `/Waving/.test(${words})`);
  await until('and that is done', `${mode} === 'idle'`);

  // Telling you when something happens, after the work is over.
  await say('watch for Zoe');
  await until('it keeps an eye on it', `/tell you/.test(${words})`);
  await until('while you go on', `${mode} === 'idle'`);
  for (const end = Date.now() + 15_000; !looks.length && Date.now() < end;) await wait(100);
  check('it looked, and she was not there', looks.length === 1 && looks[0].what === 'Zoe is in the form');
  await run(`document.querySelector('#moon').click()`); await wait(500);
  await run(`document.querySelector('#options').click()`); await wait(900);
  check('you can see what it watches', (await run(`return document.querySelector('#watching small').textContent`)) === 'Zoe is in the form');
  picture('watching');
  await run(`document.querySelector('#moon').click()`);
  await say('rename them');
  await until('it speaks up once it happened', `/Zoe is here/.test(${words})`, 45_000);
  picture('news');
  check('without asking all the time', looks.length === 2, `it asked ${looks.length} times`);
  check('and then it stops', (await run(`return await window.__TAURI__.core.invoke('watching')`)).length === 0);
  await until('and rests after the news', `${mode} === 'idle'`, 30_000);

  // The Full Moon card: in, tapped, and out again both ways.
  // A computer that wants no motion gets a single picture, and the browser forgets that once it is shown. For the test it keeps it.
  await run(`const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, how) { return get.call(this, kind, kind === 'webgl2' ? { ...how, preserveDrawingBuffer: true } : how); }`);
  await run(`document.querySelector('#moon').click()`); await wait(500);
  await run(`document.querySelector('#options').click()`); await wait(1000);
  await run(`document.querySelector('#full-row').click()`);
  await until('Full Moon rises', `!!document.querySelector('#full.on.lit')`, 8000);
  await wait(1700); picture('full moon');
  const drawn = await run(`const c = document.querySelector('#full canvas'), o = new OffscreenCanvas(80, 80).getContext('2d'); o.drawImage(c, c.width / 2 - 40, c.height * .34 - 40, 80, 80, 0, 0, 80, 80);
    return { most: Math.max(...o.getImageData(0, 0, 80, 80).data.filter((_, i) => i % 4 < 3)), still: matchMedia('(prefers-reduced-motion: reduce)').matches }`);
  check('and really shines', drawn.most > 90, JSON.stringify(drawn));
  console.log('     ', drawn.still ? 'as a still picture' : 'moving');
  await run(`document.querySelector('#full-moon').click()`); await wait(300);
  await run(`document.querySelector('#full-back').click()`);
  await until('and sets, back to the options', `!!document.querySelector('#panel.on') && !document.querySelector('#drop.away')`, 6000);
  await wait(700); picture('options after');
  await run(`document.querySelector('#full-row').click()`); await wait(1200);
  await run(`document.querySelector('#moon').click()`);
  await until('and goes when you close it', `!document.querySelector('#full.on')`, 6000);
  check('and leaves nothing behind', (await run(`return document.querySelector('#full canvas').getContext('webgl2').isContextLost()`)) === true);

  // The other apps.
  await run(`document.querySelector('#moon').click()`); await wait(500);
  await run(`document.querySelector('#options').click()`); await wait(1000); picture('options with the other apps');
  await run(`document.querySelector('#family-row').click()`);
  await until('the other apps come in', `document.querySelectorAll('#family.on [data-app]').length === 2`, 6000);
  await wait(1200); picture('the other apps');
  check('and nobody gets sent just anywhere', (await run(`return await window.__TAURI__.core.invoke('visit', { name: 'x' }).then(() => 'went', e => String(e))`)) === 'no such app');
  await run(`document.querySelector('#family-back').click()`);
  await until('and back to the options', `!!document.querySelector('#panel.on')`, 6000);
  await run(`document.querySelector('#moon').click()`); await wait(800);

  // The line drops and won't come back, so it plans in turns instead.
  talks = false;
  lines.forEach(l => l.destroy());
  await wait(500);
  await say('greet Buzz');
  await until('without the line it still gets there', `/hello to Buzz/.test(${words})`);
  // "Undo that" needs what it did, and what was there before.
  const did = seen[0].chat.flatMap(c => c.did ?? []);
  check('it knows what to undo', did.length === 1 && /^typed "Zoe" into edit "Name", which said "Buzz" before/.test(did[0]), JSON.stringify(seen[0].chat));
  check('and what it was taught', seen[0].routines?.[0] === 'Wave: greet everybody in the form');
  check('in turns', seen.length === 1 && /Hello Buzz true/i.test(seen[0].screen) && !JSON.stringify(seen).includes('hunter2'));
  await wait(1500);

  const call = (name, args = {}) => run(`return await window.__TAURI__.core.invoke('${name}', ${JSON.stringify(args)})`);
  const screen = await run('return [screen.availLeft ?? 0, screen.availTop ?? 0, screen.availWidth, screen.availHeight]');
  for (const [side, ax, ay] of [['left', 0, .5], ['right', 1, .5], ['bottom', .5, 1], ['top', .5, 0]]) {
    await call('set', { name: 'side', value: side });
    await call('stage', { size: 'home' });
    await wait(500);
    const [l, t, w, h] = await run('return [screenX, screenY, innerWidth, innerHeight]');
    const want = [screen[0] + (screen[2] - w) * ax, screen[1] + (screen[3] - h) * ay];
    check(`it can live on the ${side}`, w === 760 && Math.abs(l - want[0]) <= 2 && Math.abs(t - want[1]) <= 2, `it is at ${l} ${t}, and should be at ${want}`);
  }
  await call('set', { name: 'wake', value: true }); await call('set', { name: 'wake', value: false });
  console.log('ok   the wake word loads');
  await call('set', { name: 'autostart', value: true });
  check('it opens at startup if you ask', (await call('start')).autostart === true);
  await call('set', { name: 'autostart', value: false });
  check('and stops if you ask', (await call('start')).autostart === false);
  console.log('     microphone:', await run(`try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach(t => t.stop()); return 'opened, ' + (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput').map(d => d.label).join(' | '); } catch (e) { return e.name + ': ' + e.message; }`));
  // The update button.
  const note = `document.querySelector('#version').textContent`, press_update = () => run(`document.querySelector('#update').click()`);
  await run(`document.querySelector('#options').click()`);
  await wait(900); picture('options');
  check('it knows its version', /^\d+\.\d+\.\d+$/.test(await run(`return ${note}`)), await run(`return ${note}`));
  await press_update();
  await until('it says when it is the newest', `/newest/.test(${note})`);
  update = win ? Buffer.concat([readFileSync(mine), Buffer.from('!')]) : Buffer.from('new');
  newer = { [win ? 'windows' : 'linux']: { version: '99.0.0', file: 'Moonwalk-new', sha256: 'not this' } };
  await wait(2600);
  if (win) {
    await press_update();
    await until('the moon charges while it downloads', `document.body.classList.contains('charging')`);
    await until('it leaves a broken download alone', `/broken/.test(${note})`, 60_000);
    await until('and lets the bar go again', `!document.body.classList.contains('charging') && !!document.querySelector('#bar.on')`);
    check('and stays the way it was', gone === null && readFileSync(mine).length === update.length - 1);
  }
  newer = JSON.parse(JSON.stringify(newer).replace('not this', createHash('sha256').update(update).digest('hex')));
  await press_update();
  if (win) {
    for (const end = Date.now() + 30_000; gone === null && Date.now() < end;) await wait(100);
    check('it closes to update', gone !== null);
    page = null;
    await until('the new one opens by itself', `!!document.querySelector('.view.on')`, 40_000);
    check('and it is the new one', readFileSync(mine).length === update.length && !existsSync(mine.replace('.exe', '.old')));
    await wait(1500); picture('updated');
    gone = null;
  } else {
    await until('it hands over the download', `/download/.test(${note})`);
    for (const end = Date.now() + 5000; !downloads.length && Date.now() < end;) await wait(100);
    check('the right one', downloads[0] === '/updates/Moonwalk-new', String(downloads));
  }
  check('it is still running', gone === null, `it closed with ${gone}`);
  console.log('ALL GOOD');
} catch (e) { console.log('FAIL', e.message); process.exitCode = 1; }
form.kill(); moon.kill(); server.close();
if (win) try { execFileSync('taskkill', ['/F', '/IM', 'MoonwalkHere.exe'], { stdio: 'ignore' }); } catch {}
await wait(300);
process.exit();
