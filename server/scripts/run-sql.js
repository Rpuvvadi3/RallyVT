// Runs one .sql file on the shared database.
// Usage: npm run db:run -- db/migrations/001_users_profiles.sql
const fs = require('fs');
const pool = require('../src/db');

// Reads the file given on the command line and runs it
async function main() {
  const file = process.argv[2];
  if (!file) {
    throw new Error('Give a .sql file to run, e.g. npm run db:run -- db/seed.sql');
  }
  await pool.query(fs.readFileSync(file, 'utf8'));
  console.log('Ran', file);
}

main()
  .catch((err) => {
    console.error('Could not run SQL:', err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
