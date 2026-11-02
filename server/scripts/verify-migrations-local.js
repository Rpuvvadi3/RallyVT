// Proves migrations 001-005 apply cleanly on a LOCAL throwaway Postgres+PostGIS, and that 004/005 leave existing data untouched.
// Local only: refuses any non-local URL, and uses synthetic data (never real student rows).
//   TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:55432/rally_test node scripts/verify-migrations-local.js
// The database must be EMPTY (a fresh container); the script stops if it already has a users table.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Client } = require('pg');
const { isLocalUrl } = require('./db-guard');

const url = process.env.TEST_DATABASE_URL;
if (!url || !isLocalUrl(url)) {
  console.error('Set TEST_DATABASE_URL to a LOCAL database (localhost / 127.0.0.1). Refusing to run.');
  process.exit(1);
}
process.env.DATABASE_URL = url; // so the app under test uses it too (dotenv never overrides it)
process.env.JWT_SECRET = 'test-secret';

const MIG = path.join(__dirname, '..', 'db', 'migrations');
const sql = (f) => fs.readFileSync(path.join(MIG, f), 'utf8');
const EXISTING = ['users', 'profiles', 'events', 'event_rsvps', 'event_invites', 'event_saves', 'email_verifications'];
const NEW_TABLES = ['event_drafts', 'groups', 'group_members', 'group_messages', 'group_events'];
let failures = 0;
const check = (name, ok, extra = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  - ' + extra : ''}`);
};

async function snapshot(c) {
  const snap = { tables: {}, columns: null, indexes: null, constraints: null };
  for (const t of EXISTING) {
    const { rows } = await c.query(`SELECT count(*)::int AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM ${t} x`);
    snap.tables[t] = rows[0];
  }
  const list = EXISTING.map((t) => `'${t}'`).join(',');
  snap.columns = (await c.query(`SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema='public' AND table_name IN (${list}) ORDER BY 1, ordinal_position`)).rows;
  snap.indexes = (await c.query(`SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname='public' AND tablename IN (${list}) ORDER BY 1,2`)).rows;
  snap.constraints = (await c.query(`SELECT conrelid::regclass::text AS tbl, conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid::regclass::text IN (${list}) ORDER BY 1,2`)).rows;
  return snap;
}

async function seedSynthetic(c) {
  const ids = Array.from({ length: 5 }, () => crypto.randomUUID());
  for (const [i, id] of ids.entries()) await c.query('INSERT INTO users (id, email, is_verified, first_name, last_name) VALUES ($1,$2,true,$3,$4)', [id, `synthetic${i}@test.invalid`, `First${i}`, `Last${i}`]);
  for (const id of ids.slice(0, 2)) await c.query(`INSERT INTO profiles (user_id, full_name, photo_url) VALUES ($1, 'Synthetic Person', 'x.png')`, [id]);
  const evs = [];
  for (let i = 0; i < 3; i++) {
    const { rows } = await c.query(
      `INSERT INTO events (host_id, title, starts_at, location_name, latitude, longitude, visibility) VALUES ($1,$2, now() + ($3 || ' days')::interval, 'Drillfield', 37.2284, -80.4234, $4) RETURNING id`,
      [ids[i], `Synthetic event ${i}`, String(i + 1), i === 2 ? 'invite_only' : 'public'],
    );
    evs.push(rows[0].id);
  }
  await c.query('INSERT INTO event_rsvps (event_id, user_id) VALUES ($1,$3),($1,$4),($2,$3)', [evs[0], evs[1], ids[3], ids[4]]);
  await c.query('INSERT INTO event_invites (event_id, user_id) VALUES ($1,$2)', [evs[2], ids[3]]);
  await c.query('INSERT INTO event_saves (event_id, user_id) VALUES ($1,$2),($1,$3)', [evs[0], ids[1], ids[2]]);
  return ids;
}

(async () => {
  const c = new Client({ connectionString: url });
  await c.connect();
  const { rows: ver } = await c.query('SELECT version() AS v');
  console.log(ver[0].v.split(',')[0]);
  const { rows: has } = await c.query(`SELECT to_regclass('public.users') AS t`);
  if (has[0].t) throw new Error('This database already has tables. Use a fresh, empty container.');

  // 1-3: the migrations the shared DB already has
  for (const f of ['001_users_profiles.sql', '002_events.sql', '003_auth.sql']) {
    await c.query(sql(f));
    check(`applied ${f}`, true);
  }
  const ids = await seedSynthetic(c);
  const before = await snapshot(c);
  check('baseline: synthetic rows present', before.tables.users.n === 5 && before.tables.events.n === 3 && before.tables.event_rsvps.n === 3);

  // Before 004/005 the API must say "not set up" (real 42P01), not crash
  const app = require('../src/app');
  const { signSession } = require('../src/auth/tokens');
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const auth = { authorization: `Bearer ${signSession(ids[0])}` };
  const g = await fetch(`${base}/groups`, { headers: auth });
  const d = await fetch(`${base}/event-draft`, { headers: auth });
  check('before 005: GET /groups -> 503 groups-not-set-up', g.status === 503 && (await g.json()).code === 'groups-not-set-up');
  check('before 004: GET /event-draft -> 503 drafts-not-set-up', d.status === 503 && (await d.json()).code === 'drafts-not-set-up');
  server.close();
  await require('../src/db').end();

  // 4-5: the new migrations, then again to prove they can be re-run safely
  for (const f of ['004_event_drafts.sql', '005_groups.sql']) {
    await c.query(sql(f));
    check(`applied ${f}`, true);
  }
  for (const f of ['004_event_drafts.sql', '005_groups.sql']) {
    await c.query(sql(f));
    check(`re-applied ${f} (idempotent, no error)`, true);
  }

  const after = await snapshot(c);
  for (const t of EXISTING) check(`unchanged: ${t} (rows ${before.tables[t].n}, content hash)`, JSON.stringify(before.tables[t]) === JSON.stringify(after.tables[t]));
  check('unchanged: columns of existing tables', JSON.stringify(before.columns) === JSON.stringify(after.columns));
  check('unchanged: indexes of existing tables', JSON.stringify(before.indexes) === JSON.stringify(after.indexes));
  check('unchanged: constraints of existing tables', JSON.stringify(before.constraints) === JSON.stringify(after.constraints));
  const { rows: made } = await c.query(`SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name = ANY($1)`, [NEW_TABLES]);
  check('new tables exist', made.length === NEW_TABLES.length, made.map((r) => r.table_name).sort().join(', '));
  const { rows: fresh } = await c.query(`SELECT (SELECT count(*)::int FROM groups) AS g, (SELECT count(*)::int FROM event_drafts) AS d`);
  check('new tables start empty', fresh[0].g === 0 && fresh[0].d === 0);

  await c.end();
  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nAll migration checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error('verify failed:', e.message);
  process.exit(2);
});
