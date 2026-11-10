// The migration guard must refuse anything that is not a local database unless explicitly authorized.
const test = require('node:test');
const assert = require('node:assert/strict');
const { assertSafeTarget, isLocalUrl } = require('../scripts/db-guard');

const SHARED = 'postgresql://user:secret@ep-cool-name-123.us-east-2.aws.neon.tech/neondb?sslmode=require';
const LOCAL = 'postgresql://postgres:postgres@localhost:55432/rally_test';
const FILE = 'db/migrations/004_event_drafts.sql';
const PHRASE = 'I_HAVE_TEAM_APPROVAL';

test.beforeEach(() => { delete process.env.ALLOW_SHARED_DB_MIGRATION; });

test('local urls are recognised, lookalikes and garbage are not', () => {
  for (const u of [LOCAL, 'postgres://u:p@127.0.0.1:5432/x', 'postgres://u:p@[::1]:5432/x']) assert.ok(isLocalUrl(u), u);
  for (const u of [SHARED, 'postgres://u:p@localhost.evil.com/x', 'postgres://u:p@notlocalhost/x', undefined, '', 'not a url']) assert.ok(!isLocalUrl(u), String(u));
});

test('local database: allowed, returns the file argument', () => {
  assert.deepEqual(assertSafeTarget(LOCAL, [FILE]), [FILE]);
});

test('shared database is refused by default, and the error leaks no connection details', () => {
  assert.throws(() => assertSafeTarget(SHARED, [FILE]), (e) => /Refusing/.test(e.message) && !/neon|secret|user/.test(e.message));
});

test('shared database needs BOTH --shared and the approval phrase', () => {
  assert.throws(() => assertSafeTarget(SHARED, ['--shared', FILE]), /Refusing/);
  process.env.ALLOW_SHARED_DB_MIGRATION = PHRASE;
  assert.throws(() => assertSafeTarget(SHARED, [FILE]), /Refusing/);
  process.env.ALLOW_SHARED_DB_MIGRATION = 'yes';
  assert.throws(() => assertSafeTarget(SHARED, ['--shared', FILE]), /Refusing/);
  process.env.ALLOW_SHARED_DB_MIGRATION = PHRASE;
  assert.deepEqual(assertSafeTarget(SHARED, ['--shared', FILE]), [FILE]);
});

test('missing DATABASE_URL is refused (not treated as local)', () => {
  assert.throws(() => assertSafeTarget(undefined, [FILE]), /Refusing/);
});

test('--shared on a local database is rejected', () => {
  assert.throws(() => assertSafeTarget(LOCAL, ['--shared', FILE]), /Drop --shared/);
});

test('rollback (data-deleting) files are refused on a non-local database, even with --shared and the approval phrase', () => {
  const ROLLBACK = 'db/rollback/005_groups_DOWN_LOCAL_TEST_ONLY.sql';
  assert.throws(() => assertSafeTarget(SHARED, [ROLLBACK]), /Refusing/);
  process.env.ALLOW_SHARED_DB_MIGRATION = PHRASE;
  assert.throws(() => assertSafeTarget(SHARED, ['--shared', ROLLBACK]), /LOCAL TESTING ONLY/);
  assert.throws(() => assertSafeTarget(undefined, [ROLLBACK]), /Refusing/);
  assert.deepEqual(assertSafeTarget(LOCAL, [ROLLBACK]), [ROLLBACK]); // fine on a local database
});
