// Shared setup for the API tests. Two modes:
//   default                      -> in-memory fake db (fast, no database)
//   TEST_DATABASE_URL=<local>    -> the real Postgres at that URL (must be localhost; test users are <tag>.test.invalid and are deleted afterwards)
// Always set before requiring the app: JWT_SECRET, DATABASE_URL, CHAT_ENCRYPTION_KEYS.
const crypto = require('crypto');

const REAL = !!process.env.TEST_DATABASE_URL;
process.env.JWT_SECRET = 'test-secret';
process.env.CHAT_ENCRYPTION_KEYS = '1:MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY='; // test only
process.env.CHAT_ENCRYPTION_ACTIVE_KEY = '';

if (REAL) {
  const { isLocalUrl } = require('../scripts/db-guard');
  if (!isLocalUrl(process.env.TEST_DATABASE_URL)) throw new Error('TEST_DATABASE_URL must point at a local database (localhost / 127.0.0.1).');
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL; // dotenv never overrides an existing variable
} else {
  process.env.DATABASE_URL = 'postgres://fake:fake@127.0.0.1:1/fake'; // never connected to
  require('./fake-db').install();
}

const fake = REAL ? null : require('./fake-db');
const db = require('../src/db');
const { signSession } = require('../src/auth/tokens');

const uid = () => crypto.randomUUID();

// Test files run as separate processes (possibly at once) and share one database. Two things keep them apart:
//  - lock(): a Postgres advisory lock, held for the whole file, so only one real-DB test file runs at a time
//  - RUN tag: every test user's email carries this process's tag, and reset() deletes only this process's users
const RUN = crypto.randomBytes(4).toString('hex');
const DOMAIN = `${RUN}.test.invalid`;
let lockClient = null;
async function lock() {
  if (!REAL) return;
  lockClient = await db.connect();
  await lockClient.query('SELECT pg_advisory_lock(727001)');
}

async function newUser() {
  const id = uid();
  if (REAL) await db.query('INSERT INTO users (id, email, is_verified) VALUES ($1, $2, true)', [id, `${id}@${DOMAIN}`]);
  else fake.state.users.add(id);
  return { id, token: signSession(id) };
}

// Removes every synthetic user; groups, memberships and drafts go with them (ON DELETE CASCADE)
async function reset() {
  if (REAL) return db.query('DELETE FROM users WHERE email LIKE $1', [`%@${DOMAIN}`]);
  const s = fake.state;
  s.users.clear();
  s.versions.clear();
  s.groups = [];
  s.members = [];
}

const one = async (sql, p) => (await db.query(sql, p)).rows[0];

module.exports = {
  REAL,
  fake, // the in-memory state (null with a real database)
  db,
  uid,
  newUser,
  reset,
  // counts and edits that bypass the API, so tests can check the database itself
  groupCount: async () => (REAL ? (await one(`SELECT count(*)::int AS n FROM groups g JOIN users u ON u.id = g.owner_id WHERE u.email LIKE '%@${DOMAIN}'`)).n : fake.state.groups.length),
  membershipCount: async (userId) => (REAL ? (await one('SELECT count(*)::int AS n FROM group_members WHERE user_id = $1', [userId])).n : fake.state.members.filter((m) => m.user_id === userId).length),
  ownerCount: async (groupId) => (REAL ? (await one(`SELECT count(*)::int AS n FROM group_members WHERE group_id = $1 AND role = 'owner'`, [groupId])).n : fake.state.members.filter((m) => m.group_id === groupId && m.role === 'owner').length),
  setRole: async (groupId, userId, role) => {
    if (REAL) await db.query('UPDATE group_members SET role = $3 WHERE group_id = $1 AND user_id = $2', [groupId, userId, role]);
    else fake.state.members.find((m) => m.group_id === groupId && m.user_id === userId).role = role;
  },
  close: async () => {
    if (REAL) {
      if (lockClient) lockClient.release(true); // destroys that connection, which frees the advisory lock
      await db.end();
    }
  },
  lock,
};
