// Quick check that this machine can reach the shared Neon database.
// Run with: npm run db:check
const pool = require('../src/db');

async function main() {
  const { rows } = await pool.query('SELECT current_database() AS db, version() AS version');
  console.log('Connected to database:', rows[0].db);
  console.log(rows[0].version);
}

main()
  .catch((err) => {
    console.error('Could not connect:', err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
