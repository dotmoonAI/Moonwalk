// A pretend Moonwalk server for the emulator: it signs anyone in, and answers with plans made from the real screen it is sent.
import { createServer } from 'node:http';
export const seen = { think: [], authorize: null, token: 0 };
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
createServer((q, r) => {
  const parts = [];
  q.on('data', d => parts.push(d)).on('end', async () => {
    const url = new URL(q.url, 'http://x'), path = url.pathname;
    if (path === '/auth/v1/settings') return json(r, { external: { google: true, github: true } });
    if (path === '/auth/v1/authorize') { seen.authorize = `${url.searchParams.get('redirect_to')}?code=abc`; r.writeHead(302, { location: seen.authorize }); return r.end(); }
    if (path === '/auth/v1/token') { seen.token++; return json(r, { access_token: 'a', refresh_token: 'r', expires_in: 3600, user: { email: 'max@example.com', user_metadata: { full_name: 'Max Moon' } } }); }
    if (path.endsWith('/usage')) return json(r, { used: 460, limit: 2000, resets: '2026-12-28T00:00:00Z' });
    if (path.endsWith('/remember')) return json(r, { notes: [] });
    if (!path.endsWith('/think')) return json(r, { error: 'not here' }, 404);
    const b = JSON.parse(Buffer.concat(parts));
    seen.think.push(b);
    const plan = plans[b.goal.split(' ')[0].toLowerCase()](b, b.history.length);
    r.writeHead(200, { 'content-type': 'application/x-ndjson' });
    for (const line of [{ say: plan.say }, ...plan.steps.map(s => ({ step: s })), { finished: plan.finished }]) { r.write(JSON.stringify(line) + '\n'); await new Promise(d => setTimeout(d, 60)); }
    r.end();
  });
}).listen(8123);
