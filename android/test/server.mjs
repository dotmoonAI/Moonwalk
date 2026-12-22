// A pretend Moonwalk server for the emulator: it signs anyone in, and answers with plans made from the real screen it is sent.
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
export const seen = { think: [], authorize: null, token: 0, live: [], pictures: 0 };
/** Whether it can talk live. When it can't, the app has to manage without. */
export const live = { on: true, lines: new Set() };
const json = (r, data, status = 200) => { r.writeHead(status, { 'content-type': 'application/json' }); r.end(JSON.stringify(data)); };
const id = (screen, name) => { const line = screen.split('\n').slice(1).find(l => name.test(l) && !/^\d+ text /.test(l)); return line ? Number(line.split(' ')[0]) : null; };
const step = (action, more = {}) => ({ do: action, id: null, text: null, x: null, y: null, ask: null, ...more });
const end = say => ({ say, steps: [], finished: true });
const plans = {
  internet(b, turn) {
    if (turn === 0) return { say: '', steps: [step('open', { text: 'Settings' })], finished: false };
    const row = id(b.screen, /Network & internet/);
    return turn < 4 && row !== null ? { say: '', steps: [step('click', { id: row })], finished: false } : end('You’re looking at it.');
  },
  search(b, turn) {
    if (turn === 0) return { say: '', steps: [step('keys', { text: 'home' }), step('open', { text: 'Settings' })], finished: false };
    const box = id(b.screen, /^\d+ edit /), find = id(b.screen, /Search settings/i) ?? id(b.screen, /Navigate up/i); // Settings can open where it was left
    if (/battery/i.test(b.screen.split('\n').find(l => / edit /.test(l)) || '')) return end('Typed it.');
    if (box !== null) return { say: '', steps: [step('type', { id: box, text: 'battery' })], finished: false };
    return turn < 8 && find !== null ? { say: '', steps: [step('click', { id: find })], finished: false } : end('I got lost.');
  },
  talk: () => end('What should I tell him?'),
  anything: b => end(b.chat?.at(-1)?.moonwalk === 'What should I tell him?' ? 'Told him.' : 'I forgot what we were doing.'),
  send: (b, turn) => turn ? end('Sent.') : { say: '', steps: [step('scroll', { text: 'down', ask: 'Send “On my way” to Bea?' })], finished: false },
  slow: (b, turn) => ({ say: '', steps: Array(8).fill(step('wait')), finished: false }),
};
// ---------- the live conversation ----------

const says = text => [
  { serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: Buffer.alloc(24000, 0).toString('base64') } }] } } },
  { serverContent: { outputTranscription: { text } } }, { serverContent: { turnComplete: true } }];
const does = (name, args) => [{ toolCall: { functionCalls: [{ id: `${Math.random()}`, name, args }] } }];
/** What it does when it is its turn, from what it last read. */
function answer(line) {
  if (/\[check\]/.test(line.text)) return [{ serverContent: { turnComplete: true } }];
  if (/They typed: hello/.test(line.text)) return says('Hey hey.');
  const last = line.done.at(-1), row = id(line.screen, /Network & internet/);
  // While you are still talking it opens the app, and then waits for the rest.
  if (line.turns === 1 && line.sound) return last ? undefined : [{ serverContent: { inputTranscription: { text: 'Open settings' } } }, ...does('open', { text: 'Settings' })];
  if (!last) return does('open', { text: 'Settings' });
  // On a slow phone the old page can still be up right after the tap. One tap is enough.
  if (last !== 'click' && row !== null && line.done.length < 5) return does('click', { id: row });
  line.over = true;
  return says('There’s your internet.');
}
function hear(line, m) {
  if (m.setup) return [{ setupComplete: {} }];
  const input = m.realtimeInput;
  // Like the real one, it says so when you talk over it.
  const cut = input?.activityStart && line.middle ? [{ serverContent: { interrupted: true, turnComplete: true } }] : undefined;
  if (cut) line.middle = false;
  if (input?.activityStart) { if (line.over) { line.done = []; line.turns = 0; line.over = false; } line.turns++; line.sound = 0; line.text = ''; }
  if (input?.audio) line.sound += Buffer.from(input.audio.data, 'base64').length;
  if (input?.video) seen.pictures++;
  if (input?.text) { line.text = input.text; if (input.text.includes('Window: ')) line.screen = input.text.slice(input.text.indexOf('Window: ')); }
  if (input?.activityEnd) { seen.live.push({ text: line.text, sound: line.sound }); return answer(line); }
  for (const f of m.toolResponse?.functionResponses ?? []) { line.done.push(f.name); seen.live.push({ did: f.name, result: f.response.result }); if (f.response.screen) line.screen = f.response.screen; }
  return m.toolResponse ? answer(line) : cut;
}
/** Just enough of a WebSocket. */
function connect(q, socket) {
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${createHash('sha1').update(q.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')}\r\n\r\n`);
  const line = { done: [], text: '', screen: '', sound: 0, turns: 0, over: false };
  const send = (data, kind = 2) => { const b = Buffer.from(data), h = b.length < 126 ? Buffer.from([128 | kind, b.length]) : b.length < 65536 ? Buffer.from([128 | kind, 126, b.length >> 8, b.length & 255]) : (() => { const x = Buffer.alloc(10); x[0] = 128 | kind; x[1] = 127; x.writeBigUInt64BE(BigInt(b.length), 2); return x; })(); socket.write(Buffer.concat([h, b])); };
  let all = Buffer.alloc(0);
  live.lines.add(socket);
  socket.on('error', () => {}).on('close', () => live.lines.delete(socket)).on('data', async d => {
    all = Buffer.concat([all, d]);
    while (all.length > 1) {
      let size = all[1] & 127, at = 2;
      if (size === 126) { if (all.length < 4) return; size = all.readUInt16BE(2); at = 4; } else if (size === 127) { if (all.length < 10) return; size = Number(all.readBigUInt64BE(2)); at = 10; }
      if (all.length < at + 4 + size) return;
      const mask = all.subarray(at, at + 4), kind = all[0] & 15, body = Buffer.from(all.subarray(at + 4, at + 4 + size)).map((x, i) => x ^ mask[i & 3]);
      all = all.subarray(at + 4 + size);
      if (kind === 8) return socket.end();
      if (kind === 9) { send(body, 10); continue; }
      if (kind === 1) for (const message of hear(line, JSON.parse(body)) ?? []) { line.middle = !message.setupComplete && !message.serverContent?.turnComplete; send(JSON.stringify(message)); }
    }
  });
}

createServer((q, r) => {
  const parts = [];
  q.on('data', d => parts.push(d)).on('end', async () => {
    const url = new URL(q.url, 'http://x'), path = url.pathname;
    if (path === '/auth/v1/settings') return json(r, { external: { google: true, github: true } });
    if (path === '/auth/v1/authorize') { seen.authorize = `${url.searchParams.get('redirect_to')}?code=abc`; r.writeHead(302, { location: seen.authorize }); return r.end(); }
    if (path === '/auth/v1/token') { seen.token++; return json(r, { access_token: 'a', refresh_token: 'r', expires_in: 3600, user: { email: 'max@example.com', user_metadata: { full_name: 'Max Moon' } } }); }
    if (path.endsWith('/usage')) return json(r, { used: 460, limit: 2000, resets: '2026-12-28T00:00:00Z' });
    if (path.endsWith('/remember')) return json(r, { notes: [] });
    if (path.endsWith('/live') && live.on) { seen.door = JSON.parse(Buffer.concat(parts)); return json(r, { url: 'ws://10.0.2.2:8123/line', hello: { setup: { model: 'pretend' } } }); }
    if (!path.endsWith('/think')) return json(r, { error: 'not here' }, 404);
    const b = JSON.parse(Buffer.concat(parts));
    seen.think.push(b);
    const plan = plans[b.goal.split(' ')[0].toLowerCase()](b, b.history.length);
    r.writeHead(200, { 'content-type': 'application/x-ndjson' });
    for (const line of [{ say: plan.say }, ...plan.steps.map(s => ({ step: s })), { finished: plan.finished }]) { r.write(JSON.stringify(line) + '\n'); await new Promise(d => setTimeout(d, 60)); }
    r.end();
  });
}).on('upgrade', connect).listen(8123);
