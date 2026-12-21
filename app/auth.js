// Browser sign-in through Supabase, using PKCE and a one-time local callback.
const { createHash, randomBytes } = require('node:crypto');
const http = require('node:http');

const PROVIDERS = ['google', 'github'];
const PAGE = text => `<!DOCTYPE html><meta charset="utf-8"><title>Moonwalk</title><body style="background:#000;color:#fff;font:600 28px system-ui;display:grid;place-items:center;height:90vh"><p>${text}</p>`;

const profile = ({ user }) => {
  const meta = user.user_metadata || {};
  const name = meta.full_name || meta.name || meta.user_name || '';
  return { id: user.id, email: user.email || '', name: name.split(' ')[0] };
};

// store: { load() -> refresh token or null, save(token), clear() }
function createAuth({ url, key, redirect, fetch, store, openBrowser, timeout = 5 * 60_000 }) {
  let session = null;
  let cancel = null;

  async function api(path, { body, token } = {}) {
    const response = await fetch(`${url}/auth/v1/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { apikey: key, 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(data.msg || data.error_description || `Sign-in failed (${response.status}).`), { status: response.status });
    return data;
  }

  function keep(data) {
    session = data;
    store.save(data.refresh_token);
    return profile(data);
  }

  async function providers() {
    const { external = {} } = await api('settings');
    return PROVIDERS.filter(p => external[p]);
  }

  // Signs back in from the saved token. Only a rejected token is thrown away:
  // being offline must not sign anyone out.
  async function restore() {
    const token = store.load();
    if (!token) return null;
    try {
      return keep(await api('token?grant_type=refresh_token', { body: { refresh_token: token } }));
    } catch (error) {
      if (![400, 401, 403].includes(error.status)) throw error;
      store.clear();
      return null;
    }
  }

  // onReady runs once the port is ours, so the browser never opens for nothing.
  function waitForCode(onReady) {
    const { hostname, port, pathname } = new URL(redirect);
    let done;
    const code = new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        const link = new URL(req.url, redirect);
        const found = link.searchParams.get('code');
        const problem = link.searchParams.get('error_description') || link.searchParams.get('error');
        if (link.pathname !== pathname || !(found || problem)) return res.writeHead(404).end();
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' });
        res.end(PAGE(found ? 'Done. You can go back to Moonwalk.' : 'That didn’t work. Go back to Moonwalk and try again.'));
        found ? done(null, found) : done(new Error(problem));
      });
      const timer = setTimeout(() => done(new Error('Sign-in took too long. Try again.')), timeout);
      done = (error, value) => {
        clearTimeout(timer);
        server.close();
        error ? reject(error) : resolve(value);
      };
      server.on('error', () => done(new Error(`Another program is using port ${port}. Close it and try again.`)));
      server.listen(Number(port), hostname, () => onReady().catch(() => done(new Error('Couldn’t open your browser.'))));
    });
    return { code, stop: () => done(Object.assign(new Error('Replaced by a newer sign-in.'), { replaced: true })) };
  }

  async function signIn(provider) {
    if (!PROVIDERS.includes(provider)) throw new Error('Unknown sign-in.');
    cancel?.();
    const verifier = randomBytes(32).toString('base64url');
    const query = new URLSearchParams({
      provider,
      redirect_to: redirect,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 's256',
    });
    const wait = waitForCode(async () => openBrowser(`${url}/auth/v1/authorize?${query}`));
    cancel = wait.stop;
    try {
      const code = await wait.code;
      return keep(await api('token?grant_type=pkce', { body: { auth_code: code, code_verifier: verifier } }));
    } finally {
      if (cancel === wait.stop) cancel = null;
    }
  }

  async function signOut() {
    const token = session?.access_token;
    session = null;
    store.clear();
    if (token) await api('logout?scope=local', { body: {}, token }).catch(() => {});
  }

  return { providers, restore, signIn, signOut };
}

module.exports = { createAuth };
