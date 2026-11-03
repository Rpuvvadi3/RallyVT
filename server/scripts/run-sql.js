// Runs one .sql file. Only against a LOCAL database unless the shared one is deliberately authorized (see db-guard.js).
// Usage: DATABASE_URL=<local url> npm run db:run -- db/migrations/001_users_profiles.sql
const fs = require('fs');
const pool = require('../src/db');
const { assertSafeTarget, isLocalUrl } = require('./db-guard');

// Reads the file given on the command line and runs it
async function main() {
  const [file] = assertSafeTarget(process.env.DATABASE_URL, process.argv.slice(2));
  if (!file) {
    throw new Error('Give a .sql file to run, e.g. npm run db:run -- db/seed.sql');
  }
  console.log(`Target: ${isLocalUrl(process.env.DATABASE_URL) ? 'LOCAL database' : 'NON-LOCAL (shared) database'}`);
  await pool.query(fs.readFileSync(file, 'utf8'));
  console.log('Ran', file);
}

main()
  .catch((err) => {
    console.error('Could not run SQL:', err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
