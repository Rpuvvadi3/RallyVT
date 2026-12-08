// GET /capabilities (src/capabilities.js): what this server can do, so the app can refuse to publish a repeating event to a server that
// can't create the whole series. Part 1 uses a stand-in database (always runs). Part 2 asks the real app on a real local database.
const H = require('./harness'); // sets the environment before anything loads ../src/db
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');

const app = require('../src/app');
const { createCapabilitiesRouter } = require('../src/capabilities');
const real = { skip: !H.REAL && 'needs TEST_DATABASE_URL (real PostgreSQL)' };

// Serves the router in front of a stand-in database that answers with `row` (or throws)
async function serve(poolBehaviour) {
  const pool = { query: async () => { if (poolBehaviour instanceof Error) throw poolBehaviour; return { rows: [poolBehaviour] }; } };
  const server = http.createServer(express().use('/capabilities', createCapabilitiesRouter(pool)));
  await new Promise((r) => server.listen(0, r));
  const get = async () => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/capabilities`);
    return { status: res.status, headers: res.headers, body: await res.json().catch(() => null) };
  };
  return { get, close: () => server.close() };
}
const READY = { has_series_table: true, series_columns: 2, bring_columns: 1 };

test('a fully updated server says it can publish repeating events, with its limits', async () => {
  const s = await serve(READY);
  const res = await s.get();
  s.close();
  assert.equal(res.status, 200);
  assert.equal(res.body.features.recurringEvents, true);
  assert.equal(res.body.features.bringItems, true);
  assert.deepEqual(res.body.limits, { maxOccurrences: 52, horizonDays: 366 });
  assert.equal(res.body.version, 1);
  assert.match(res.headers.get('cache-control'), /no-store/, 'an answer is never reused from a cache');
});

test('code that is new but a database that is not updated says NO (this is what protects against a half-done deployment)', async () => {
  for (const [label, row] of [
    ['no series table (011 not applied)', { ...READY, has_series_table: false }],
    ['series columns missing', { ...READY, series_columns: 0 }],
    ['only one series column', { ...READY, series_columns: 1 }],
    ['bring_items missing (010 not applied)', { ...READY, bring_columns: 0 }],
    ['nothing there at all', { has_series_table: false, series_columns: 0, bring_columns: 0 }],
    ['an empty answer', {}],
  ]) {
    const s = await serve(row);
    const res = await s.get();
    s.close();
    assert.equal(res.status, 200, label);
    assert.equal(res.body.features.recurringEvents, false, label);
  }
  const noBring = await serve({ ...READY, bring_columns: 0 });
  assert.equal((await noBring.get()).body.features.bringItems, false);
  noBring.close();
});

test('if the database cannot be asked, the server does not guess: 503', async () => {
  const s = await serve(Object.assign(new Error('connection refused'), { code: 'ECONNREFUSED' }));
  const res = await s.get();
  s.close();
  assert.equal(res.status, 503);
  assert.ok(res.body.error);
  assert.equal(res.body.features, undefined, 'no features claimed');
});

test('it needs no login (the app may ask before the user is signed in) and reveals nothing private', async () => {
  const s = await serve(READY);
  const res = await s.get();
  s.close();
  assert.equal(res.status, 200);
  assert.deepEqual(Object.keys(res.body).sort(), ['features', 'limits', 'version']);
});

test('the real app answers on /capabilities, and an unknown route next to it still 404s like an old server would', real, async () => {
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const res = await fetch(`${base}/capabilities`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.features.recurringEvents, true, 'this database has migrations 010 and 011');
    assert.equal(body.features.bringItems, true);
    assert.equal((await fetch(`${base}/capabilities-that-does-not-exist`)).status, 404);
  } finally {
    server.close();
  }
});
test.after(() => H.close());
