// Drives the real Moonwalk window from outside, the way a person would: opens it, picks a microphone, moves it around.
const wait = ms => new Promise(r => setTimeout(r, ms));
let page;
for (let i = 0; i < 100 && !page; i++) { await wait(200); page = await fetch('http://127.0.0.1:9222/json').then(r => r.json()).then(l => l.find(t => t.type === 'page')).catch(() => null); }
if (!page) throw new Error('the window never answered');
const socket = new WebSocket(page.webSocketDebuggerUrl), waiting = new Map();
await new Promise(r => { socket.onopen = r; });
let id = 0;
socket.onmessage = ({ data }) => { const m = JSON.parse(data); waiting.get(m.id)?.(m); };
const run = async expression => {
  const m = await new Promise(r => { waiting.set(++id, r); socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: `(async()=>{${expression}})()`, awaitPromise: true, returnByValue: true, userGesture: true } })); });
  if (m.result.exceptionDetails) throw new Error(m.result.exceptionDetails.exception?.description || JSON.stringify(m.result.exceptionDetails));
  return m.result.result.value;
};
const until = async (what, code) => { for (let i = 0; i < 120; i++) { if (await run(`return !!(${code})`)) return console.log(what); await wait(250); } throw new Error(`${what} never happened`); };
if (process.argv[2]) {
  if (process.argv[2] === 'wrapped') await until('the gift is wrapped, in Portuguese', `document.querySelector('#gift.on.tied') && document.querySelector('#unwrap').textContent === 'Abrir'`);
  else {
    await run(`document.querySelector('#unwrap').click()`);
    await until('the moon is out, and in its place', `document.querySelector('#door.on') && !document.querySelector('.landing') && document.querySelector('#leave').textContent === 'Agora não'`);
    if (!await run(`return localStorage.getItem('gift opened')`)) throw new Error('it would come wrapped again');
  }
  process.exit();
}
console.log('microphone:', await run(`try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach(t => t.stop()); return 'opened, ' + (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput').map(d => d.label).join(' | '); } catch (e) { return e.name + ': ' + e.message; }`));
const call = (name, args = {}) => run(`return await window.__TAURI__.core.invoke('${name}', ${JSON.stringify(args)})`);
const screen = await run('return [screen.availLeft, screen.availTop, screen.availWidth, screen.availHeight]');
for (const [side, x, y] of [['left', 0, .5], ['right', 1, .5], ['bottom', .5, 1], ['top', .5, 0]]) {
  await call('set', { name: 'side', value: side });
  await call('stage', { size: 'home' });
  await wait(400);
  const [l, t, w, h] = await run('return [screenX, screenY, innerWidth, innerHeight]');
  const want = [screen[0] + (screen[2] - w) * x, screen[1] + (screen[3] - h) * y];
  console.log(side, 'at', l, t, 'size', w, h);
  if (w !== 760 || Math.abs(l - want[0]) > 2 || Math.abs(t - want[1]) > 2) throw new Error(`${side} should be at ${want}`);
}
await call('set', { name: 'side', value: 'middle' }).then(() => { throw new Error('a made-up side was accepted'); }, () => {});
await call('set', { name: 'wake', value: true });
console.log('wake word loaded');
await call('set', { name: 'wake', value: false });
await call('stage', { size: 'full' });
// Portuguese, the way a person picks it, and the choice has to stick.
for (const [lang, words] of [['en', 'Not now'], ['pt', 'Agora não']]) {
  await run(`document.querySelector('#door [data-lang=${lang}]').click()`);
  await wait(500);
  const [shown, kept] = await run(`return [document.querySelector('#leave').textContent, (await window.__TAURI__.core.invoke('start')).portuguese]`);
  console.log(lang, 'says', shown);
  if (shown !== words || kept !== (lang === 'pt')) throw new Error(`${lang} should say ${words}`);
}
socket.close();
