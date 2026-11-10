// READ-ONLY before/after check for migrations. Records, for each table created by migrations 001-003: row count + a content hash,
// plus the columns, indexes and constraints. It never prints or saves row contents (only counts and md5 hashes), and it runs inside a
// READ ONLY transaction, so it cannot change anything. Safe to run against the shared database (that is the point).
//   Before the migration:  npm run db:snapshot -- --out <path-outside-the-repo>/rally-before.json
//   After each migration:  npm run db:snapshot -- --compare <path-outside-the-repo>/rally-before.json
// --compare exits 0 only if every existing table is identical (new tables created by 004/005 are listed, not counted as changes).
// Uses DATABASE_URL (from server/.env, or the environment): it does not print it.
const fs = require('fs');
const pool = require('../src/db');
const { EXISTING, NEW_TABLES, snapshot, diffSnapshots } = require('./local-db-helpers');
const { isLocalUrl } = require('./db-guard');

async function main() {
  const argv = process.argv.slice(2);
  const flag = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : null);
  const out = flag('--out');
  const compare = flag('--compare');
  if (!out && !compare) throw new Error('Use --out <file> to record a snapshot, or --compare <file> to check against one.');

  console.log(`Target: ${isLocalUrl(process.env.DATABASE_URL) ? 'LOCAL database' : 'NON-LOCAL (shared) database'}  (read-only)`);
  const client = await pool.connect();
  try {
    await client.query('BEGIN READ ONLY');
    const snap = await snapshot(client, EXISTING);
    const all = (await client.query(`SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY 1`)).rows.map((r) => r.table_name);
    snap.newTables = NEW_TABLES.filter((t) => all.includes(t));
    snap.takenAt = new Date().toISOString();
    await client.query('ROLLBACK');

    const summary = Object.entries(snap.tables).map(([t, v]) => `${t}=${v.n}`).join('  ');
    console.log(`Existing tables: ${summary || '(none found)'}`);
    console.log(`Tables from migrations 004/005 present: ${snap.newTables.join(', ') || '(none yet)'}`);
    const missing = EXISTING.filter((t) => !(t in snap.tables));
    if (missing.length) console.log(`NOTE: expected tables not found: ${missing.join(', ')}`);

    if (out) {
      fs.writeFileSync(out, JSON.stringify(snap, null, 2));
      console.log(`Saved snapshot to ${out} (counts and hashes only).`);
    }
    if (compare) {
      const before = JSON.parse(fs.readFileSync(compare, 'utf8'));
      const problems = diffSnapshots(before, snap);
      if (problems.length) {
        console.error('DIFFERENCES FOUND in existing tables:\n  - ' + problems.join('\n  - '));
        process.exitCode = 1;
      } else {
        console.log(`OK: all ${Object.keys(before.tables).length} existing tables are identical to the snapshot from ${before.takenAt}.`);
        const added = snap.newTables.filter((t) => !before.newTables.includes(t));
        if (added.length) console.log(`New since then: ${added.join(', ')}`);
      }
    }
  } finally {
    client.release();
  }
}

main()
  .catch((err) => {
    console.error('Snapshot failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
