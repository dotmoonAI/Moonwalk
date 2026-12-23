// Uses the app on an emulator the way a person would: real touches, a real keyboard, real apps underneath.
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { live, seen } from './server.mjs';
const adb = (...a) => execFileSync('adb', a, { maxBuffer: 1 << 26, timeout: 60_000 });
const sh = line => String(adb('shell', line)).trim();
const wait = ms => new Promise(r => setTimeout(r, ms));
const APP = 'com.dotmoon.moonwalk', SERVICE = `${APP}/${APP}.MoonService`;
mkdirSync('pictures', { recursive: true });
let n = 0;
const picture = name => writeFileSync(`pictures/${String(++n).padStart(2, '0')}-${name}.png`, adb('exec-out', 'screencap', '-p'));
const check = (name, good, extra = '') => { console.log(good ? 'ok  ' : 'FAIL', name, good ? '' : extra); if (!good) throw new Error(name); };
async function until(name, test, ms = 25_000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) { try { if ((last = await test())) { console.log('ok  ', name); return last; } } catch (e) { last = e.message; } await wait(250); }
  throw new Error(`${name} never happened (${last})`);
}

/** Looks inside the page, which only the test build allows. `setup` picks the setup screen or the island. */
async function ask(setup, code) {
  adb('forward', 'tcp:9333', `localabstract:webview_devtools_remote_${sh(`pidof ${APP}`)}`);
  for (const page of await (await fetch('http://127.0.0.1:9333/json')).json()) {
    const socket = new WebSocket(page.webSocketDebuggerUrl);
    try {
      await new Promise((r, no) => { setTimeout(no, 5000, new Error('the page doesn’t answer')); socket.onopen = r; socket.onerror = () => no(new Error('the page is gone')); });
      const run = expression => new Promise((r, no) => { setTimeout(no, 5000, new Error('the page closed before it answered')); socket.onclose = () => no(new Error('the page closed')); socket.onmessage = m => r(JSON.parse(m.data).result); socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } })); });
      if ((await run('window.PHONE?.setup')).result?.value !== setup) continue;
      const answer = await run(code);
      if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description);
      return answer.result.value;
    } finally { socket.close(); }
  }
  throw new Error('no such page');
}
const size = () => sh('wm size').match(/(\d+)x(\d+)\s*$/).slice(1).map(Number);
/** Touches the screen away from Moonwalk, that far down. */
const beside = down => { const [w, h] = size(); sh(`input tap ${Math.round(w * .46)} ${Math.round(h * down)}`); };
const density = () => Number(sh('wm density').match(/(\d+)\s*$/)[1]) / 160;
/** Touches something, once it has stopped moving and nothing covers it. */
async function press(setup, what, ms = 0) {
  let before;
  const [x, y] = await until(`${what} is there to touch`, async () => {
    const spot = await ask(setup, `(() => { const e = document.querySelector('${what}'), b = e.getBoundingClientRect(), x = b.x + b.width / 2, y = b.y + b.height / 2; return e.contains(document.elementFromPoint(x, y)) || document.elementFromPoint(x, y)?.contains(e) ? [x, y] : null; })()`);
    // Still means within a pixel. A slow phone can answer between two frames.
    const same = spot && before && spot.every((v, i) => Math.abs(v - before[i]) < 1);
    before = spot;
    return same ? spot : Promise.reject(new Error(`it was at ${spot}`));
  });
  const at = `${Math.round(x * density())} ${Math.round(y * density())}`;
  sh(ms ? `input swipe ${at} ${at} ${ms}` : `input tap ${at}`);
}
const mode = () => ask(false, `document.querySelector('#bar').dataset.mode`);
const words = () => ask(false, `document.querySelector('#words').textContent`);
/** Keeps what the page is told and what it says, to explain a failure. */
const listen = () => ask(false, `if (!window.heard) { window.heard = []; const was = phoneEvent, reply = phoneReply;
  phoneEvent = e => { heard.push(JSON.stringify(e)); was(e); };
  phoneReply = (id, worked, value) => { if (!worked || typeof value === 'string' || value?.said) heard.push(worked + ' ' + (value?.said ?? value)); reply(id, worked, value); };
  new MutationObserver(() => heard.push('shows ' + document.querySelector('#words').textContent)).observe(document.querySelector('#words'), { childList: true, characterData: true, subtree: true });
  addEventListener('focusin', e => heard.push('focus ' + (e.target.id || e.target.tagName)));
  addEventListener('blur', () => heard.push('the window lost focus'));
  for (const what of ['pointerdown', 'pointerup', 'pointercancel', 'click', 'contextmenu']) document.addEventListener(what, e => heard.push(what + ' ' + (e.target.id || e.target.tagName)), true);
  addEventListener('unhandledrejection', e => heard.push('lost ' + e.reason)); }`);
async function type(text) {
  await listen();
  if (await mode() !== 'island') { sh(`am start -n ${APP}/.OpenActivity`); await until('the island opens', async () => ['island', 'listening'].includes(await mode())); }
  await press(false, '#text');
  await until('the keyboard is there', () => /mInputShown=true/.test(sh('dumpsys input_method')));
  await wait(1500); // a real finger needs longer too
  const there = () => ask(false, `document.querySelector('#text').value`);
  const put = () => sh(`input text ${text.replaceAll(' ', '%s')}`);
  put();
  // The first time, a slow phone says the keyboard is up before it has drawn it, and the first letters are lost.
  // Someone looking at the screen would wait, so do it again now that it is really there.
  for (let i = 0; i < 20 && await there() !== text; i++) await wait(500);
  if (await there() !== text) { console.log(`     (the keyboard was late: "${await there()}")`); for (const _ of await there()) sh('input keyevent 67'); await wait(500); put(); }
  await until('it hears the keys', async () => (await there()) === text);
}

const failed = [];
/** One thing at a time, each from rest, so one failure doesn't hide the others. */
async function scene(name, act) {
  console.log(`-- ${name}`);
  const film = `/sdcard/${name.replaceAll(' ', '-')}.mp4`;
  const camera = spawn('adb', ['shell', `screenrecord --size 540x1200 --bit-rate 3000000 --time-limit 120 ${film}`], { stdio: 'ignore' });
  try {
    await until('it is at rest', async () => (await mode()) === 'idle');
    await wait(1500);
    await listen();
    await act();
  } catch (e) {
    failed.push(name);
    console.log('FAIL', name, '·', e.message);
    try { console.log(sh('dumpsys input_method | grep -E "mInputShown|mServedView|mCurFocusedWindow" ; dumpsys window | grep mCurrentFocus')); } catch {}
    try { picture('failed'); console.log((await ask(false, `heard.splice(0).join('\\n')`)).slice(-2500)); } catch (e) { console.log(e.message); }
    console.log(seen.think.slice(-2).map(b => JSON.stringify({ goal: b.goal, history: b.history, screen: b.screen.slice(0, 1200) })).join('\n'));
    sh('input keyevent 4'); await wait(800); beside(0.62); await wait(800); sh('input keyevent 3');
  }
  try {
    sh('pkill -INT screenrecord || true');
    await Promise.race([new Promise(r => camera.on('exit', r)), wait(6000)]);
    await wait(500);
    adb('pull', film, `pictures/${film.split('/').pop()}`);
  } catch { console.log('     (no film of this one)'); }
}

try {
  sh('cmd overlay enable com.android.internal.display.cutout.emulation.hole');
  sh('settings put global window_animation_scale 1');
  if (process.env.SCREEN) { const [wide, dense] = process.env.SCREEN.split('@'); sh(`wm size ${wide}`); sh(`wm density ${dense}`); }
  sh(`pm grant ${APP} android.permission.RECORD_AUDIO`);
  await wait(3000);
  sh(`am start -n ${APP}/.OpenActivity`);
  if (process.env.GIFT) {
    await until('the gift is wrapped', () => ask(true, `document.querySelector('#gift.on.tied') && document.querySelector('#unwrap').textContent === 'Abrir'`), 60_000);
    await wait(700); picture('gift');
    await press(true, '#unwrap');
    await wait(1100); picture('gift-opening');
  }
  await until('the door shows', () => ask(true, `document.querySelector('#door.on') && !document.querySelector('[data-provider=google]').hidden`), 60_000);
  await wait(1500); picture('door');
  await press(true, '#door [data-lang=pt]');
  await until('it switches to Portuguese', () => ask(true, `document.querySelector('[data-provider=google]').textContent === 'Continuar com Google'`), 10_000);
  await wait(800); picture('door-portuguese');
  check('it kept the choice', await ask(true, `(async () => (await window.__TAURI__.core.invoke('start')).portuguese)()`) === true);
  await press(true, '#door [data-lang=en]');
  await until('and back', () => ask(true, `document.querySelector('[data-provider=google]').textContent === 'Continue with Google'`), 10_000);

  await press(true, '[data-provider=google]');
  await until('the browser opens', () => seen.authorize);
  await wait(6000); picture('browser');
  if (!seen.token) { console.log('     (this emulator’s browser didn’t follow, so the test does it)'); const port = new URL(seen.authorize).port; adb('forward', `tcp:${port}`, `tcp:${port}`); check('the sign-in page', (await (await fetch(seen.authorize)).text()).includes('You’re in.')); }
  await until('signed in', () => ask(true, `!!document.querySelector('#allow.on')`));
  sh(`am start -a android.intent.action.VIEW -d moonwalk://back`);
  await wait(1500); picture('allow');

  await press(true, '[data-allow=screen]');
  await until('Android’s settings open', () => /topResumedActivity.*settings/i.test(sh('dumpsys activity activities')));
  await wait(1500); picture('switch');
  sh(`settings put secure enabled_accessibility_services ${SERVICE}`);
  sh('settings put secure accessibility_enabled 1');
  await until('it comes back by itself', () => sh('dumpsys activity activities').match(/topResumedActivity.*SetupActivity/));
  await until('it knows it is allowed', () => ask(true, `!document.querySelector('#onwards').disabled`));
  await wait(1200); picture('allowed');
  await press(true, '#onwards');
  await until('the introduction plays', () => ask(true, `!!document.querySelector('#intro.s3')`), 40_000);
  await wait(1600); picture('introduction');
  await press(true, '#skip').catch(() => console.log('     (it was over before Skip could be touched)'));
  await until('it moves in around the camera', async () => (await mode()) === 'island', 30_000);
  await wait(1200); picture('hello');
  beside(0.79);

  await scene('live, by hand', async () => {
    await type('internet please');
    sh('input keyevent 66');
    await until('it opens Settings, taps a row and says so', async () => (await ask(false, `heard.some(h => h.includes('There’s your internet.'))`)), 40_000);
    picture('live');
    check('it did the steps', String(seen.live.filter(x => x.did).map(x => x.did)) === 'open,click', JSON.stringify(seen.live).slice(0, 1500));
    check('it sees the screen too', seen.pictures > 0);
    check('nobody else had to think', !seen.think.length);
    check('it knows the time and the battery', /202\d/.test(seen.door.time) && /%/.test(seen.door.battery), JSON.stringify(seen.door));
    check('the voice reached the page', await ask(false, `heard.some(h => h.includes('"kind":"sound"'))`));
  });
  await scene('live, while you talk', async () => {
    sh('input keyevent 3'); sh('am force-stop com.android.settings'); await wait(1500);
    seen.live.length = 0;
    // There is no microphone here, so the page hands over a recording the way it does with a real one.
    const say = more => ask(false, `__TAURI__.core.invoke('talk', { id: 9e12, ${more} }); 0`);
    await say(`bytes: new Uint8Array(32000), speech: true`); await say(`breath: true`);
    await ask(false, `window.result = null; __TAURI__.core.invoke('ask', { id: 9e12, text: '' }).then(r => { result = r.said; }, e => { result = 'failed: ' + e; }); 0`);
    await until('it opens Settings before the end', () => /topResumedActivity.*settings/i.test(sh('dumpsys activity activities')), 15_000);
    check('it is waiting for the rest', seen.live.filter(x => 'sound' in x).length === 1, JSON.stringify(seen.live).slice(0, 800));
    await say(`bytes: new Uint8Array(16000), speech: true`); await say(`end: true`);
    await until('it finishes', () => ask(false, `result === 'There’s your internet.'`), 20_000);
    check('it heard every word once', String(seen.live.filter(x => 'sound' in x).map(x => x.sound)) === '32000,16000', JSON.stringify(seen.live).slice(0, 800));
    sh('input keyevent 3'); sh('am force-stop com.android.settings'); await wait(1500);
  });
  // From here on there is no live line, so the app has to manage without.
  live.on = false;
  for (const line of live.lines) line.destroy();
  await scene('a task in Settings', async () => {
    await type('internet please');
    picture('typed');
    sh('input keyevent 66');
    await until('it opens Settings and taps a row', () => seen.think.some(b => b.goal.startsWith('internet') && b.history.length >= 2), 40_000);
    picture('working');
    await until('it says so', async () => (await words()).includes('looking at it'));
    picture('done');
    const first = seen.think.filter(b => b.goal.startsWith('internet'));
    check('it knows the day, the time and the battery', /202\d/.test(first[0].time) && /%/.test(first[0].battery), JSON.stringify([first[0].time, first[0].battery]));
    check('it read the page behind the row', /Internet|Airplane/.test(first.at(-1).screen), first.at(-1).screen.slice(0, 600));
    check('it leaves itself out', !first.some(b => /Moonwalk/.test(b.screen.split('\n').slice(1).join())), first.at(-1).screen.slice(0, 600));
    console.log(first.map(b => JSON.stringify(b.history.at(-1)?.results)).join(' '));
  });
  await scene('typing into another app', async () => {
    await type('search battery'); sh('input keyevent 66');
    await until('it types into another app', async () => (await words()).includes('Typed it'), 45_000);
    picture('search');
  });
  await scene('asking first', async () => {
    await type('send it'); sh('input keyevent 66');
    await until('it asks before sending', async () => (await mode()) === 'ask');
    await wait(900); picture('ask');
    // Pressed slowly, which Android doesn't call a tap.
    await press(false, '#yes', 900);
    await until('it goes on after a yes', async () => (await words()).includes('Sent'));
  });
  await scene('a question', async () => {
    await type('talk to him'); sh('input keyevent 66');
    await until('the question waits for an answer', async () => (await mode()) === 'island' && (await words()).includes('What should I tell him?'));
    await until('the keyboard is ready for it', () => /mInputShown=true/.test(sh('dumpsys input_method')));
    await wait(1500); sh('input text anything'); await until('it hears the answer', async () => (await ask(false, `document.querySelector('#text').value`)) === 'anything');
    picture('question'); sh('input keyevent 66');
    await until('it knows what the answer is about', async () => (await words()).includes('Told him.'));
  });
  await scene('letting go', async () => {
    await type('slow one'); sh('input keyevent 66');
    await until('it is working', () => seen.think.some(b => b.goal.startsWith('slow')));
    await wait(900);
    beside(0.62);
    // It says so for two seconds, which a slow phone can take to answer once.
    await until('a touch stops it', () => ask(false, `heard.some(h => h.startsWith('shows ') && h.includes('I’ve stopped'))`), 8000);
    picture('stopped');
  });
  await scene('a slow press', async () => {
    sh(`am start -n ${APP}/.OpenActivity`);
    await until('the island opens', async () => ['island', 'listening'].includes(await mode()));
    await press(false, '#text', 900);
    await until('the keyboard is there', () => /mInputShown=true/.test(sh('dumpsys input_method')));
    console.log((await ask(false, `heard.join(', ')`)).slice(-600));
    sh('input keyevent 4'); await wait(1200); beside(0.62);
    await until('a touch beside it closes it', async () => (await mode()) === 'idle', 8000);
  });
  await scene('hearing', async () => {
    await press(false, '#open');
    await until('it listens', async () => (await mode()) === 'listening');
    await wait(2500); picture('listening');
    check('it is still listening', (await mode()) === 'listening', await ask(false, `document.querySelector('#text').placeholder`));
    const ears = sh('dumpsys audio').split('\n').filter(l => /silenced/i.test(l) && l.includes('moonwalk'));
    check('Android lets it hear over another app', ears.some(l => /silenced:false|not silenced/i.test(l)), ears.join(' | ') || 'no recording at all');
    beside(0.88);
  });
  await scene('options', async () => {
    await press(false, '#moon'); await wait(900); await press(false, '#options'); await wait(1200); picture('options');
    await press(false, '#family-row'); await wait(1500); picture('the other apps');
    check('the other apps are there', (await ask(false, `document.querySelectorAll('#family.on [data-app]').length`)) === 2);
    await press(false, '#family-back'); await wait(1200);
    check('every option can be reached', (await ask(false, `(() => { const p = document.querySelector('#p-options'); p.scrollTop = 9999; const end = document.querySelector('#quit').getBoundingClientRect().bottom; p.scrollTop = 0; return end < innerHeight; })()`)) === true);
    beside(0.88);
    await until('a touch beside it closes it', async () => (await ask(false, `document.querySelector('#moon').ariaExpanded`)) === 'false', 5000);
  });
  check('nothing crashed', !/FATAL EXCEPTION[\s\S]{0,300}moonwalk/.test(String(adb('logcat', '-d', '-b', 'crash'))));
  if (failed.length) throw new Error(failed.join(', '));
  console.log('ALL GOOD');
  process.exit(0);
} catch (e) {
  console.log('FAIL', e.message);
  try { picture('failed'); } catch {}
  console.log(seen.think.slice(-2).map(b => JSON.stringify({ goal: b.goal, history: b.history, screen: b.screen.slice(0, 1500) })).join('\n'));
  try { console.log((await ask(false, `[...(window.heard || ['a new page'])].join('\\n')`)).slice(-5000)); } catch (e) { console.log(e.message); }
  try {
    const log = String(adb('logcat', '-d'));
    writeFileSync('pictures/log.txt', log);
    console.log(log.split('\n').filter(l => /AndroidRuntime|FATAL|\bDEBUG\b|CONSOLE\((?!0)|ANR in/.test(l)).slice(-60).join('\n'));
  } catch (e) { console.log(e.message); }
  process.exit(1);
}
