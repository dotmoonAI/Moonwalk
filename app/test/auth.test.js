const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const http = require('node:http');
const { test } = require('node:test');
const { createAuth } = require('../auth');

const SESSION = { access_token: 'a', refresh_token: 'r2', user: { id: '1', email: 'm@example.com', user_metadata: { full_name: 'Neil Armstrong' } } };
let port = 54100;

function setup({ reply = () => [200, SESSION], saved = null, browser, timeout } = {}) {
  const state = { saved, calls: [], opened: [] };
  const redirect = `http://127.0.0.1:${++port}/callback`;
  const auth = createAuth({
    url: 'https://x.test', key: 'k', redirect, timeout,
    fetch: async (url, options) => {
      const body = options.body && JSON.parse(options.body);
      state.calls.push({ url, body });
      const [status, data] = reply(url, body);
      return new Response(JSON.stringify(data), { status });
    },
    store: { load: () => state.saved, save: t => { state.saved = t; }, clear: () => { state.saved = null; } },
    openBrowser: async url => { state.opened.push(new URL(url)); await browser?.(redirect); },
  });
  return { auth, state, redirect };
}

test('signs in with PKCE and saves the session', async () => {
  const { auth, state, redirect } = setup({ browser: r => { fetch(`${r}?code=abc`); } });
  assert.deepEqual(await auth.signIn('google'), { id: '1', email: 'm@example.com', name: 'Neil' });
  const sent = state.opened[0].searchParams;
  assert.equal(sent.get('redirect_to'), redirect);
  const { auth_code, code_verifier } = state.calls[0].body;
  assert.equal(auth_code, 'abc');
  assert.equal(createHash('sha256').update(code_verifier).digest('base64url'), sent.get('code_challenge'));
  assert.equal(state.saved, 'r2');
});

test('reports a refused sign-in and ignores unrelated requests', async () => {
  const { auth, state } = setup({ browser: async r => {
    assert.equal((await fetch(r.replace('callback', 'favicon.ico'))).status, 404);
    fetch(`${r}?error=access_denied&error_description=Nope`);
  } });
  await assert.rejects(auth.signIn('google'), /Nope/);
  assert.equal(state.saved, null);
});

test('a newer sign-in replaces the first', async () => {
  let n = 0;
  const { auth } = setup({ browser: r => { if (++n === 2) fetch(`${r}?code=abc`); } });
  const first = assert.rejects(auth.signIn('google'), { replaced: true });
  await new Promise(r => setTimeout(r, 50));
  assert.equal((await auth.signIn('github')).id, '1');
  await first;
});

test('times out, and explains a busy port without opening the browser', async () => {
  await assert.rejects(setup({ timeout: 30 }).auth.signIn('google'), /too long/);
  const { auth, state, redirect } = setup();
  const blocker = http.createServer().listen(new URL(redirect).port, '127.0.0.1');
  await new Promise(r => blocker.once('listening', r));
  await assert.rejects(auth.signIn('google'), /port/);
  assert.equal(state.opened.length, 0);
  blocker.close();
});

test('restore keeps the token when offline and drops it when rejected', async () => {
  const offline = setup({ saved: 'r1', reply: () => { throw new TypeError('offline'); } });
  await assert.rejects(offline.auth.restore());
  assert.equal(offline.state.saved, 'r1');
  const rejected = setup({ saved: 'r1', reply: () => [400, { msg: 'bad' }] });
  assert.equal(await rejected.auth.restore(), null);
  assert.equal(rejected.state.saved, null);
  const good = setup({ saved: 'r1' });
  assert.equal((await good.auth.restore()).name, 'Neil');
  assert.equal(good.state.saved, 'r2');
});

test('lists only switched-on providers and signs out', async () => {
  const { auth, state } = setup({ saved: 'r1', reply: u => u.includes('settings') ? [200, { external: { google: true, github: false, email: true } }] : [200, SESSION] });
  assert.deepEqual(await auth.providers(), ['google']);
  await auth.restore();
  await auth.signOut();
  assert.equal(state.saved, null);
  assert.match(state.calls.at(-1).url, /logout\?scope=local/);
});
