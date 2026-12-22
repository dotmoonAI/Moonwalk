// A pretend live line for the whole-app tests: it answers like the live model would, from the real screen it is sent.
import { createHash } from 'node:crypto';

/** What went over it: every time it was its turn, and every step it asked for. */
export const seen = [];
const id = (screen, name) => { const line = screen.split('\n').find(l => /^\d+ (?!text )/.test(l) && name.test(l)); return line ? Number(line.split(' ')[0]) : null; };
const does = (name, args = {}) => [{ toolCall: { functionCalls: [{ id: `${Math.random()}`, name, args }] } }];
const heard = text => ({ serverContent: { inputTranscription: { text } } });
const over = { serverContent: { turnComplete: true } };
const says = text => [
  { serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: Buffer.alloc(24000).toString('base64') } }] } } },
  { serverContent: { outputTranscription: { text } } }, over];

const tasks = {
  greet(line) {
    const at = name => id(line.screen, name);
    if (/Hello Buzz true/i.test(line.screen)) return says('It says hello to Buzz.');
    if (at(/"Name"/) === null) return says('I can’t see the form.');
    if (!line.done.includes('type')) return does('type', { id: at(/"Name"/), text: 'Buzz' });
    return does('click', { id: at(line.done.at(-1) === 'type' ? /"Loud"/ : /"Greet"/) });
  },
  send: line => line.done.length ? says('Sent.') : does('scroll', { text: 'down', ask: 'Send “On my way” to Bea?' }),
  learn: line => line.done.length ? says('Learned it.') : does('save_routine', { text: 'Wave: greet everybody in the form' }),
  wave: () => says('Waving at everybody.'),
  watch: line => line.done.length ? says('I’ll tell you.') : does('tell_me_when', { text: 'Zoe is in the form' }),
  rename: line => line.done.length ? says('Renamed.') : does('type', { id: id(line.screen, /"Name"/), text: 'Zoe' }),
  slow: line => line.done.length < 12 ? does('wait') : says('Done waiting.'),
  // The test's microphone only beeps, so this is what the beeps mean: "Scroll", while still talking, "down please", and then a word to somebody else.
  voice(line) {
    if (line.turns === 1) return line.done.length ? undefined : [heard('Scroll'), ...does('scroll', { text: 'down' })];
    if (line.turns === 2) return [heard('down please'), ...says('Scrolled.')];
    return [heard('Mum, dinner?'), over];
  },
};
function hear(line, m) {
  if (m.setup) return [{ setupComplete: {} }];
  const input = m.realtimeInput;
  if (input?.activityStart) { line.done = []; line.sound = 0; line.text = ''; }
  if (input?.audio) line.sound += Buffer.from(input.audio.data, 'base64').length;
  if (input?.video) line.pictures++;
  if (input?.text) { line.text = input.text; if (input.text.includes('Window: ')) line.screen = input.text; }
  if (input?.activityEnd) { if (line.sound) line.turns++; seen.push({ text: line.text, sound: line.sound, pictures: line.pictures }); }
  for (const f of m.toolResponse?.functionResponses ?? []) { line.done.push(f.name); if (f.response.screen) line.screen = f.response.screen; seen.push({ did: f.name, ...f.response }); }
  if (/\[check\]/.test(line.text) && input?.activityEnd) return [over];
  if (input?.activityEnd || m.toolResponse) return tasks[line.text.match(/They typed: (\w+)/)?.[1].toLowerCase() ?? 'voice'](line);
}
/** Just enough of a WebSocket. */
export function connect(q, socket) {
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${createHash('sha1').update(q.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')}\r\n\r\n`);
  const line = { done: [], text: '', screen: '', sound: 0, turns: 0, pictures: 0 };
  const send = (data, kind = 2) => { const b = Buffer.from(data), h = b.length < 126 ? Buffer.from([128 | kind, b.length]) : b.length < 65536 ? Buffer.from([128 | kind, 126, b.length >> 8, b.length & 255]) : (() => { const x = Buffer.alloc(10); x[0] = 128 | kind; x[1] = 127; x.writeBigUInt64BE(BigInt(b.length), 2); return x; })(); socket.write(Buffer.concat([h, b])); };
  let all = Buffer.alloc(0);
  socket.on('error', () => {}).on('data', async d => {
    all = Buffer.concat([all, d]);
    while (all.length > 1) {
      let size = all[1] & 127, at = 2;
      if (size === 126) { if (all.length < 4) return; size = all.readUInt16BE(2); at = 4; } else if (size === 127) { if (all.length < 10) return; size = Number(all.readBigUInt64BE(2)); at = 10; }
      if (all.length < at + 4 + size) return;
      const mask = all.subarray(at, at + 4), kind = all[0] & 15, body = Buffer.from(all.subarray(at + 4, at + 4 + size)).map((x, i) => x ^ mask[i & 3]);
      all = all.subarray(at + 4 + size);
      if (kind === 8) return socket.end();
      if (kind === 9) { send(body, 10); continue; }
      if (kind === 1) for (const message of hear(line, JSON.parse(body)) ?? []) send(JSON.stringify(message));
    }
  });
}
