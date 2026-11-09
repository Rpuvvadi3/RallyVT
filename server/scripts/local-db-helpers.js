// Shared by the migration check scripts: snapshots of the pre-existing tables, a full schema catalog, and synthetic seed data.
// Snapshots hold only counts and md5 hashes, never row contents, so they are safe to produce from any database.
const crypto = require('crypto');

// The tables created by 001-003 (what the shared database already has). 004/005 must never change them.
const EXISTING = ['users', 'profiles', 'events', 'event_rsvps', 'event_invites', 'event_saves', 'email_verifications'];
// The tables created by 004 and 005
const NEW_TABLES = ['event_drafts', 'groups', 'group_members', 'group_messages', 'group_events'];

const quoteList = (names) => names.map((t) => `'${t}'`).join(',');

// Row count + content hash per table, plus columns, indexes and constraints of those tables. Only tables that exist are included.
async function snapshot(c, tables = EXISTING) {
  const present = (await c.query(`SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name = ANY($1)`, [tables])).rows.map((r) => r.table_name).sort();
  const snap = { tables: {}, columns: null, indexes: null, constraints: null };
  for (const t of present) {
    const { rows } = await c.query(`SELECT count(*)::int AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM ${t} x`);
    snap.tables[t] = rows[0];
  }
  const list = quoteList(present);
  snap.columns = (await c.query(`SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema='public' AND table_name IN (${list}) ORDER BY 1, ordinal_position`)).rows;
  snap.indexes = (await c.query(`SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname='public' AND tablename IN (${list}) ORDER BY 1,2`)).rows;
  snap.constraints = (await c.query(`SELECT conrelid::regclass::text AS tbl, conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid::regclass::text IN (${list}) ORDER BY 1,2`)).rows;
  return snap;
}

// Everything in the public schema (tables, columns, indexes, constraints, sequences): used to prove a rollback leaves NOTHING behind.
// PostGIS's own tables (spatial_ref_sys etc.) are included but identical before and after.
async function catalog(c) {
  const q = async (sql) => (await c.query(sql)).rows;
  return {
    tables: await q(`SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY 1`),
    columns: await q(`SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema='public' ORDER BY 1, ordinal_position`),
    indexes: await q(`SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY 1,2`),
    constraints: await q(`SELECT conrelid::regclass::text AS tbl, conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE connamespace = 'public'::regnamespace ORDER BY 1,2`),
    sequences: await q(`SELECT sequence_name FROM information_schema.sequences WHERE sequence_schema='public' ORDER BY 1`),
  };
}

// Compares two snapshots. `only` = restrict to the tables present in `before` (so tables added later are not "differences").
function diffSnapshots(before, after) {
  const problems = [];
  for (const [t, b] of Object.entries(before.tables)) {
    const a = after.tables[t];
    if (!a) problems.push(`${t}: table is missing after`);
    else if (a.n !== b.n || a.h !== b.h) problems.push(`${t}: rows ${b.n} -> ${a.n}, content ${a.h === b.h ? 'same' : 'CHANGED'}`);
  }
  for (const k of ['columns', 'indexes', 'constraints']) {
    if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) problems.push(`${k} of existing tables changed`);
  }
  return problems;
}

// 5 synthetic users (@test.invalid), 2 profiles, 3 events (one invite-only), RSVPs, an invite and saves. Never real student data.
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
  return { users: ids, events: evs };
}

module.exports = { EXISTING, NEW_TABLES, snapshot, catalog, diffSnapshots, seedSynthetic };
