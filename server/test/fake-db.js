// In-memory stand-in for the Postgres pool, understanding exactly the statements groups/routes.js sends.
// Used by groups.test.js, and by the mobile UI's mock API server. It touches no database.
const state = { users: new Set(), versions: new Map(), groups: [], members: [], seq: 0, clock: 0 };
const err = (code) => Object.assign(new Error(code), { code });
const now = () => new Date(1700000000000 + ++state.clock * 1000);
const uid = () => `00000000-0000-4000-8000-${String(++state.seq).padStart(12, '0')}`;
const norm = (s) => s.trim().toLowerCase();

function view(g, userId) {
  const mine = state.members.find((m) => m.group_id === g.id && m.user_id === userId);
  return { ...g, member_count: state.members.filter((m) => m.group_id === g.id).length, my_role: mine ? mine.role : null };
}
const byName = (a, b) => a.name.localeCompare(b.name);

async function run(sql, p = []) {
  const s = sql.replace(/\s+/s, ' ');
  if (/^(BEGIN|COMMIT|ROLLBACK)/.test(s.trim())) return { rows: [] };
  // requireAuth's revocation check (auth/tokens.js): deleted users have no row
  if (/SELECT token_version FROM users WHERE id = \$1/.test(sql)) {
    return { rows: state.users.has(p[0]) ? [{ token_version: state.versions.get(p[0]) ?? 0 }] : [] };
  }
  // POST /auth/logout-all
  if (/UPDATE users SET token_version = token_version \+ 1 WHERE id = \$1/.test(sql)) {
    if (!state.users.has(p[0])) return { rows: [], rowCount: 0 };
    state.versions.set(p[0], (state.versions.get(p[0]) ?? 0) + 1);
    return { rows: [], rowCount: 1 };
  }
  // POST /auth/login: fake users have no password, so every login fails (enough to test throttling)
  if (/SELECT \* FROM users WHERE email = \$1/.test(sql)) return { rows: [] };
  if (/WITH g AS \(\s*INSERT INTO groups/.test(sql)) {
    const [name, description, type, owner] = p;
    if (!state.users.has(owner)) throw err('23503');
    if (state.groups.some((g) => norm(g.name) === norm(name))) throw err('23505');
    const g = { id: uid(), name, description, type, owner_id: owner, created_at: now() };
    state.groups.push(g);
    state.members.push({ group_id: g.id, user_id: owner, role: 'owner', joined_at: now() });
    return { rows: [{ id: g.id }] };
  }
  if (/FROM groups g/.test(sql)) {
    const userId = p[0];
    if (/WHERE g\.id = \$2/.test(sql)) return { rows: state.groups.filter((g) => g.id === p[1]).map((g) => view(g, userId)) };
    if (/EXISTS \(SELECT 1 FROM group_members/.test(sql)) {
      return { rows: state.groups.filter((g) => state.members.some((m) => m.group_id === g.id && m.user_id === userId)).sort(byName).map((g) => view(g, userId)) };
    }
    const [, q, like, type, limit, offset] = p; // the list/search query
    const needle = like.slice(1, -1).replace(/\\(.)/g, '$1').toLowerCase();
    const rows = state.groups
      .filter((g) => (q === '' || g.name.toLowerCase().includes(needle) || (g.description || '').toLowerCase().includes(needle)) && (type === '' || g.type === type))
      .sort(byName).slice(offset, offset + limit).map((g) => view(g, userId));
    return { rows };
  }
  if (/FROM group_members m[\s\S]*WHERE m\.group_id = \$1\s+ORDER BY/.test(sql)) {
    const rank = { owner: 0, admin: 1, member: 2 };
    return { rows: state.members.filter((m) => m.group_id === p[0]).sort((a, b) => rank[a.role] - rank[b.role] || a.joined_at - b.joined_at) };
  }
  if (/INSERT INTO group_members/.test(sql)) {
    if (!state.groups.some((g) => g.id === p[0])) throw err('23503');
    if (!state.members.some((m) => m.group_id === p[0] && m.user_id === p[1])) state.members.push({ group_id: p[0], user_id: p[1], role: 'member', joined_at: now() });
    return { rows: [] };
  }
  if (/SELECT id FROM groups WHERE id = \$1 FOR UPDATE/.test(sql)) return { rows: state.groups.filter((g) => g.id === p[0]).map((g) => ({ id: g.id })) };
  if (/SELECT role FROM group_members/.test(sql)) return { rows: state.members.filter((m) => m.group_id === p[0] && m.user_id === p[1]).map((m) => ({ role: m.role })) };
  if (/SELECT user_id FROM group_members WHERE group_id = \$1 AND user_id <> \$2/.test(sql)) {
    const rank = (m) => (m.role === 'admin' ? 0 : 1);
    const rows = state.members.filter((m) => m.group_id === p[0] && m.user_id !== p[1]).sort((a, b) => rank(a) - rank(b) || a.joined_at - b.joined_at);
    return { rows: rows.slice(0, 1).map((m) => ({ user_id: m.user_id })) };
  }
  if (/DELETE FROM groups WHERE id/.test(sql)) {
    state.groups = state.groups.filter((g) => g.id !== p[0]);
    state.members = state.members.filter((m) => m.group_id !== p[0]);
    return { rows: [] };
  }
  if (/DELETE FROM group_members/.test(sql)) {
    state.members = state.members.filter((m) => !(m.group_id === p[0] && m.user_id === p[1]));
    return { rows: [] };
  }
  if (/UPDATE group_members SET role = 'owner'/.test(sql)) {
    if (state.members.some((m) => m.group_id === p[0] && m.role === 'owner')) throw err('23505'); // the one-owner index
    state.members.find((m) => m.group_id === p[0] && m.user_id === p[1]).role = 'owner';
    return { rows: [] };
  }
  if (/UPDATE groups SET owner_id/.test(sql)) {
    state.groups.find((g) => g.id === p[0]).owner_id = p[1];
    return { rows: [] };
  }
  throw new Error('fake db: unhandled SQL: ' + sql);
}
const fakePool = {
  query: (sql, p) => run(sql, p),
  connect: async () => ({ query: (sql, p) => run(sql, p), release() {} }),
};


// Makes `require('../src/db')` return the fake. Call before requiring the app.
function install() {
  const dbPath = require.resolve('../src/db');
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: fakePool };
}

module.exports = { state, uid, install };
