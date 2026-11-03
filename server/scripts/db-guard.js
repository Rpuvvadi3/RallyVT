// Safety guard for tools that WRITE to a database (run-sql.js). Migrations and seeds only run against a local
// database unless someone deliberately authorizes the shared one. It never prints the connection string.
//
// Local (always allowed):   DATABASE_URL=postgresql://postgres:postgres@localhost:55432/rally_test npm run db:run -- db/migrations/001_users_profiles.sql
// Shared/production (blocked unless BOTH are given, for that one command):
//   ALLOW_SHARED_DB_MIGRATION=I_HAVE_TEAM_APPROVAL  npm run db:run -- --shared db/migrations/004_event_drafts.sql
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1', '[::1]'];
const PHRASE = 'I_HAVE_TEAM_APPROVAL';

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

function isLocalUrl(url) {
  const host = hostOf(url);
  return !!host && LOCAL_HOSTS.includes(host);
}

// Returns args without --shared. Throws (with a message that contains no connection details) if the target is not local
// and the caller has not explicitly authorized it.
function assertSafeTarget(url, argv) {
  const shared = argv.includes('--shared');
  const args = argv.filter((a) => a !== '--shared');
  // Rollback files delete data. They are for disposable local databases only: no flag or phrase unlocks them elsewhere.
  if (args[0] && /rollback/i.test(args[0]) && !isLocalUrl(url)) {
    throw new Error('Refusing to run SQL: rollback files are LOCAL TESTING ONLY and can never be run on a non-local (shared) database.');
  }
  if (isLocalUrl(url)) {
    if (shared) throw new Error('--shared was given but DATABASE_URL points at a local database. Drop --shared.');
    return args;
  }
  if (!shared || process.env.ALLOW_SHARED_DB_MIGRATION !== PHRASE) {
    throw new Error(
      'Refusing to run SQL: DATABASE_URL is not a local database (it looks like the shared/production one).\n' +
        '  For testing, set DATABASE_URL to a local Postgres for this command (see server/scripts/db-guard.js).\n' +
        `  To really change the shared database, pass --shared AND set ALLOW_SHARED_DB_MIGRATION=${PHRASE}, with the team\'s approval.`,
    );
  }
  console.warn('WARNING: running against the NON-LOCAL (shared) database, as explicitly authorized.');
  return args;
}

module.exports = { assertSafeTarget, isLocalUrl };
