// Rehearses the migration rollback on a LOCAL throwaway Postgres+PostGIS: apply 001-005, put synthetic data in the new tables,
// roll back with the LOCAL-TEST-ONLY files, and prove the rollback removed exactly what 004/005 added and nothing else.
// Local only (refuses anything else) and synthetic data only. The database must be EMPTY (a fresh one).
//   TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:55432/rally_test node scripts/verify-rollback-local.js
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { Client } = require('pg');
const { isLocalUrl } = require('./db-guard');
const { EXISTING, NEW_TABLES, snapshot, catalog, diffSnapshots, seedSynthetic } = require('./local-db-helpers');

const url = process.env.TEST_DATABASE_URL;
if (!url || !isLocalUrl(url)) {
  console.error('Set TEST_DATABASE_URL to a LOCAL database (localhost / 127.0.0.1). Refusing to run.');
  process.exit(1);
}
process.env.DATABASE_URL = url; // the app under test uses it too (dotenv never overrides it)
process.env.JWT_SECRET = 'test-secret';
process.env.CHAT_ENCRYPTION_KEYS = '1:MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY='; // test only
process.env.CHAT_ENCRYPTION_ACTIVE_KEY = '';

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const MIG = (f) => `db/migrations/${f}`;
const DOWN_005 = 'db/rollback/005_groups_DOWN_LOCAL_TEST_ONLY.sql';
const DOWN_004 = 'db/rollback/004_event_drafts_DOWN_LOCAL_TEST_ONLY.sql';
let failures = 0;
const check = (name, ok, extra = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  - ' + extra : ''}`);
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const exists = async (c, t) => (await c.query('SELECT to_regclass($1) AS t', [`public.${t}`])).rows[0].t !== null;

// Runs a .sql file through the REAL tool (npm run db:run's script), so the documented command and the guard are what gets tested
function runSqlTool(file, dbUrl = url, extraArgs = [], extraEnv = {}) {
  const r = spawnSync(process.execPath, ['scripts/run-sql.js', ...extraArgs, file], { cwd: ROOT, env: { ...process.env, DATABASE_URL: dbUrl, ...extraEnv }, encoding: 'utf8' });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

(async () => {
  const c = new Client({ connectionString: url });
  await c.connect();
  if ((await c.query(`SELECT to_regclass('public.users') AS t`)).rows[0].t) throw new Error('This database already has tables. Use a fresh, empty container.');

  // ---- 1. Existing schema (001-003, 006) + synthetic data: the baseline
  for (const f of ['001_users_profiles.sql', '002_events.sql', '003_auth.sql', '006_friends.sql']) await c.query(read(MIG(f)));
  const seeded = await seedSynthetic(c);
  const s0 = await snapshot(c);
  const c0 = await catalog(c);
  check('baseline: 001-003 applied, synthetic data present', s0.tables.users.n === 5 && s0.tables.events.n === 3 && s0.tables.event_rsvps.n === 3 && s0.tables.event_invites.n === 1 && s0.tables.event_saves.n === 2);

  // ---- 2. Apply 004 and 005 through the real tool, then fill the new tables with data
  for (const f of ['004_event_drafts.sql', '005_groups.sql']) {
    const r = runSqlTool(MIG(f));
    check(`applied ${f} via scripts/run-sql.js`, r.code === 0, r.code === 0 ? '' : r.out.trim().slice(0, 200));
  }
  const c1 = await catalog(c);
  const [u0, u1] = seeded.users;
  const gid = (await c.query(`INSERT INTO groups (name, type, owner_id) VALUES ('Rollback Rehearsal', 'intramural', $1) RETURNING id`, [u0])).rows[0].id;
  await c.query(`INSERT INTO group_members (group_id, user_id, role) VALUES ($1,$2,'owner'),($1,$3,'member')`, [gid, u0, u1]);
  await c.query(`INSERT INTO group_messages (group_id, sender_id, body, client_id) VALUES ($1,$2,'hello',$3),($1,$4,'hi',$5)`, [gid, u0, crypto.randomUUID(), u1, crypto.randomUUID()]);
  await c.query(`INSERT INTO group_events (group_id, event_id, added_by) VALUES ($1,$2,$3)`, [gid, seeded.events[0], u0]);
  await c.query(`INSERT INTO event_drafts (user_id, data) VALUES ($1, '{"v":1,"title":"draft"}')`, [u0]);
  const filled = (await c.query(`SELECT (SELECT count(*)::int FROM groups) g, (SELECT count(*)::int FROM group_members) m, (SELECT count(*)::int FROM group_messages) msg, (SELECT count(*)::int FROM group_events) ge, (SELECT count(*)::int FROM event_drafts) d`)).rows[0];
  check('new tables hold data (group, 2 members, 2 messages, 1 event link, 1 draft)', filled.g === 1 && filled.m === 2 && filled.msg === 2 && filled.ge === 1 && filled.d === 1);
  check('existing tables unchanged by 004/005 + new data (counts, hashes, schema)', diffSnapshots(s0, await snapshot(c)).length === 0);
  const newStructures = c1.tables.map((t) => t.table_name).filter((t) => !c0.tables.some((x) => x.table_name === t));
  check('004/005 added exactly the expected five tables', same(newStructures.sort(), [...NEW_TABLES].sort()), newStructures.join(', '));

  // ---- 3. Roll back 005, then 004 (through the real tool)
  const r5 = runSqlTool(DOWN_005);
  check('rollback 005 ran', r5.code === 0, r5.code === 0 ? '' : r5.out.trim().slice(0, 200));
  check('after 005 rollback: groups tables gone, event_drafts untouched', !(await exists(c, 'groups')) && !(await exists(c, 'group_members')) && !(await exists(c, 'group_messages')) && !(await exists(c, 'group_events')) && (await exists(c, 'event_drafts')));
  const r4 = runSqlTool(DOWN_004);
  check('rollback 004 ran', r4.code === 0, r4.code === 0 ? '' : r4.out.trim().slice(0, 200));
  const c2 = await catalog(c);
  for (const k of Object.keys(c0)) check(`after rollback: ${k} identical to before 004/005 (nothing left behind, nothing else removed)`, same(c0[k], c2[k]));
  const s2 = await snapshot(c);
  check('after rollback: users, profiles, events, RSVPs, invites, saves all intact', diffSnapshots(s0, s2).length === 0, `users=${s2.tables.users.n} events=${s2.tables.events.n} rsvps=${s2.tables.event_rsvps.n} invites=${s2.tables.event_invites.n} saves=${s2.tables.event_saves.n}`);
  check('rolling back twice is harmless', runSqlTool(DOWN_005).code === 0 && runSqlTool(DOWN_004).code === 0);

  // ---- 4. Re-apply 004 and 005: back to exactly the first-time schema
  for (const f of ['004_event_drafts.sql', '005_groups.sql']) {
    const r = runSqlTool(MIG(f));
    check(`re-applied ${f} after rollback`, r.code === 0, r.code === 0 ? '' : r.out.trim().slice(0, 200));
  }
  const c3 = await catalog(c);
  for (const k of Object.keys(c1)) check(`after re-apply: ${k} identical to the first apply`, same(c1[k], c3[k]));
  const empty = (await c.query(`SELECT (SELECT count(*)::int FROM groups) g, (SELECT count(*)::int FROM event_drafts) d, (SELECT count(*)::int FROM group_messages) m`)).rows[0];
  check('re-applied tables start empty', empty.g === 0 && empty.d === 0 && empty.m === 0);
  check('existing data still intact after re-apply', diffSnapshots(s0, await snapshot(c)).length === 0);

  // ---- 5. The APIs work after re-apply (groups, chat, group events, drafts)
  const app = require('../src/app');
  const { signSession } = require('../src/auth/tokens');
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, p, body) => {
    const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${signSession(u0)}` }, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const created = await call('POST', '/groups', { name: 'After Rollback', type: 'club' });
  const g2 = created.body?.group?.id;
  check('POST /groups works', created.status === 201 && !!g2);
  check('GET /groups lists it', (await call('GET', '/groups')).body.groups.some((g) => g.id === g2));
  check('chat: POST + GET /groups/:id/messages', (await call('POST', `/groups/${g2}/messages`, { body: 'works', clientId: crypto.randomUUID() })).status === 201 && (await call('GET', `/groups/${g2}/messages`)).body.messages.length === 1);
  check('group events: link + list an existing event the user hosts', (await call('POST', `/groups/${g2}/events`, { eventId: seeded.events[0] })).status === 201 && (await call('GET', `/groups/${g2}/events`)).body.events.length === 1);
  check('drafts: PUT then GET /event-draft', (await call('PUT', '/event-draft', { data: { v: 1, title: 'x' } })).status === 200 && (await call('GET', '/event-draft')).body.draft?.data?.title === 'x');
  server.close();
  await require('../src/db').end();
  await c.query(`DELETE FROM groups WHERE owner_id = $1`, [u0]); // cleans group_members/messages/events links
  await c.query(`DELETE FROM event_drafts WHERE user_id = $1`, [u0]);
  check('existing data still intact after the API smoke test', diffSnapshots(s0, await snapshot(c)).length === 0);

  // ---- 6. The rollback files cannot be used on the wrong database
  const refused = runSqlTool(DOWN_005, 'postgresql://user:pw@db.example.invalid/neondb', ['--shared'], { ALLOW_SHARED_DB_MIGRATION: 'I_HAVE_TEAM_APPROVAL' });
  check('run-sql refuses a rollback file on a non-local URL even with --shared + approval phrase', refused.code === 1 && /LOCAL TESTING ONLY/.test(refused.out) && !/example\.invalid|pw/.test(refused.out));
  const admin = new Client({ connectionString: url.replace(/\/[^/?]+(\?|$)/, '/postgres$1') });
  await admin.connect();
  await admin.query('DROP DATABASE IF EXISTS neondb_lookalike');
  await admin.query('CREATE DATABASE neondb_lookalike');
  const lookUrl = url.replace(/\/[^/?]+(\?|$)/, '/neondb_lookalike$1');
  const look = new Client({ connectionString: lookUrl });
  await look.connect();
  for (const f of ['001_users_profiles.sql', '002_events.sql', '003_auth.sql', '006_friends.sql', '004_event_drafts.sql', '005_groups.sql']) await look.query(read(MIG(f)));
  for (const down of [DOWN_005, DOWN_004]) {
    const r = runSqlTool(down, lookUrl); // local host, but the database name does not look like a test database
    check(`SQL-level check refuses ${path.basename(down)} on a database named neondb_lookalike`, r.code === 1 && /does not look like a local test database/.test(r.out));
  }
  check('...and that database still has all its tables', (await exists(look, 'groups')) && (await exists(look, 'event_drafts')) && (await exists(look, 'users')));
  await look.end();
  await admin.query('DROP DATABASE neondb_lookalike');
  await admin.end();

  await c.end();
  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nAll rollback rehearsal checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error('rehearsal failed:', e.message);
  process.exit(2);
});
