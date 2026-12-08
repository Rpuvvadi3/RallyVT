// Security layer checks that need no database (in-memory fake db): sessions, revocation, login throttling, CORS,
// security headers, and the live socket's login check. Real-database checks are in chat-security-real.test.js.
//   node --test test/security.test.js
process.env.SECURITY_LOG = 'off';
delete process.env.CORS_ORIGINS;
const H = require('./harness');
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { io: connect } = require('socket.io-client');

const app = require('../src/app');
const { attachSocket } = require('../src/chat/socket');
const { signSession, forgetTokenVersion } = require('../src/auth/tokens');
const { uid, newUser } = H;
const fakeOnly = { skip: H.REAL && 'uses the in-memory fake db' };

let server, base;
test.before(async () => {
  server = http.createServer(app);
  attachSocket(server);
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  server.closeAllConnections?.();
  await new Promise((r) => server.close(r));
  await H.reset();
  await H.close();
});
test.beforeEach(() => H.reset());

async function call(method, url, { token, origin, body } = {}) {
  const res = await fetch(base + url, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(origin ? { origin } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, headers: res.headers, body: await res.json().catch(() => null) };
}

// Resolves 'connected' or the server's refusal message
function socketResult(token) {
  return new Promise((resolve) => {
    const s = connect(base, { transports: ['websocket'], auth: { token }, reconnection: false });
    const done = (v) => {
      s.close();
      resolve(v);
    };
    s.on('connect', () => done('connected'));
    s.on('connect_error', (err) => done(err.message));
  });
}

test('security headers are set on API responses', fakeOnly, async () => {
  const r = await call('GET', '/groups/mine', { token: (await newUser()).token });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('x-frame-options'), 'SAMEORIGIN');
  assert.match(r.headers.get('strict-transport-security') || '', /max-age=/);
  assert.equal(r.headers.get('x-powered-by'), null);
});

test('CORS: the phone app (no Origin) and local dev are allowed, other websites are refused', fakeOnly, async () => {
  const { token } = await newUser();
  assert.equal((await call('GET', '/groups/mine', { token })).status, 200);
  const dev = await call('GET', '/groups/mine', { token, origin: 'http://localhost:8081' });
  assert.equal(dev.status, 200);
  assert.equal(dev.headers.get('access-control-allow-origin'), 'http://localhost:8081');
  const evil = await call('GET', '/groups/mine', { token, origin: 'https://evil.example' });
  assert.equal(evil.status, 403);
  assert.equal(evil.body.code, 'origin-not-allowed');
  assert.equal(evil.headers.get('access-control-allow-origin'), null);
});

test('CORS_ORIGINS, when set, is the exact list', fakeOnly, () => {
  const { allowedOrigin } = require('../src/security/cors');
  const env = { CORS_ORIGINS: 'https://rallyvt.example, http://localhost:8081/' };
  assert.equal(allowedOrigin(undefined, env), true);
  assert.equal(allowedOrigin('https://rallyvt.example', env), true);
  assert.equal(allowedOrigin('http://localhost:8081', env), true);
  assert.equal(allowedOrigin('http://localhost:3000', env), false);
  assert.equal(allowedOrigin('https://rallyvt.example.evil.com', env), false);
  // Production without a list: browsers get nothing, the app still works
  assert.equal(allowedOrigin('http://localhost:8081', { NODE_ENV: 'production' }), false);
  assert.equal(allowedOrigin(undefined, { NODE_ENV: 'production' }), true);
});

test('tokens: missing, forged, deleted-account and wrong-purpose tokens are 401', fakeOnly, async () => {
  assert.equal((await call('GET', '/groups/mine')).status, 401);
  assert.equal((await call('GET', '/groups/mine', { token: 'not-a-jwt' })).status, 401);
  const forged = require('jsonwebtoken').sign({ sub: (await newUser()).id, v: 0, purpose: 'session' }, 'wrong-secret');
  assert.equal((await call('GET', '/groups/mine', { token: forged })).status, 401);
  assert.equal((await call('GET', '/groups/mine', { token: signSession(uid()) })).status, 401);
  const { signSignup } = require('../src/auth/tokens');
  assert.equal((await call('GET', '/groups/mine', { token: signSignup('x@vt.edu') })).status, 401);
});

test('log out of all devices: every earlier token stops working, a new login works', fakeOnly, async () => {
  const me = await newUser();
  const otherDevice = signSession(me.id, 0);
  assert.equal((await call('GET', '/groups/mine', { token: otherDevice })).status, 200);

  assert.equal((await call('POST', '/auth/logout-all', { token: me.token })).status, 200);
  assert.equal((await call('GET', '/groups/mine', { token: me.token })).status, 401);
  assert.equal((await call('GET', '/groups/mine', { token: otherDevice })).status, 401);
  assert.equal((await call('GET', '/groups/mine', { token: signSession(me.id, 1) })).status, 200);
});

test('a version bump from another server takes effect once the cache entry expires (forced here)', fakeOnly, async () => {
  const me = await newUser();
  assert.equal((await call('GET', '/groups/mine', { token: me.token })).status, 200);
  H.fake.state.versions.set(me.id, 5);
  forgetTokenVersion(me.id);
  assert.equal((await call('GET', '/groups/mine', { token: me.token })).status, 401);
});

test('live socket: needs a valid, unrevoked token for an existing account', fakeOnly, async () => {
  const me = await newUser();
  assert.equal(await socketResult(me.token), 'connected');
  assert.equal(await socketResult(''), 'unauthorized');
  assert.equal(await socketResult(signSession(uid())), 'unauthorized');
  await call('POST', '/auth/logout-all', { token: me.token });
  assert.equal(await socketResult(me.token), 'unauthorized');
});

test('logout-all disconnects sockets that are already open', fakeOnly, async () => {
  const me = await newUser();
  const s = connect(base, { transports: ['websocket'], auth: { token: me.token }, reconnection: false });
  await new Promise((r) => s.on('connect', r));
  const revoked = new Promise((r) => s.on('session:revoked', () => r(true)));
  const dropped = new Promise((r) => s.on('disconnect', r));
  await call('POST', '/auth/logout-all', { token: me.token });
  assert.equal(await revoked, true);
  assert.equal(await dropped, 'io server disconnect');
  s.close();
});

test('login: 5 wrong passwords per account, then 429 for 15 minutes (before any password check)', fakeOnly, async () => {
  const pid = `nobody${Date.now()}`;
  const tryLogin = () => call('POST', '/auth/login', { body: { identifier: pid, password: 'Wrong-pass1!' } });
  for (let i = 0; i < 5; i++) assert.equal((await tryLogin()).status, 401, `attempt ${i + 1}`);
  const locked = await tryLogin();
  assert.equal(locked.status, 429);
  assert.equal(locked.body.code, 'too-many-attempts');
  // A different account from the same place still gets its own tries (up to the per-IP limit)
  assert.equal((await call('POST', '/auth/login', { body: { identifier: `${pid}x`, password: 'x' } })).status, 401);
});

test('request bodies over 64 KB are refused', fakeOnly, async () => {
  const { token } = await newUser();
  const r = await call('POST', '/groups', { token, body: { name: 'x', description: 'y'.repeat(70 * 1024) } });
  assert.equal(r.status, 413);
});
