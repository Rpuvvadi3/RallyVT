// Lists reported chat messages for review, and marks them reviewed or dismissed. Read-only unless --resolve is given.
// Report text is decrypted for display here only. Don't paste it anywhere public, and don't save the output in the repo.
//
//   npm run reports:list                                   open reports, oldest first
//   npm run reports:list -- --all                          every report
//   npm run reports:list -- --resolve <reportId> reviewed  (or dismissed)
// Shared database: --resolve needs --shared AND ALLOW_SHARED_DB_MIGRATION=I_HAVE_TEAM_APPROVAL; listing needs only --shared.
require('dotenv').config();
const pool = require('../src/db');
const { isLocalUrl } = require('./db-guard');
const { readBody } = require('../src/security/crypto');

const PHRASE = 'I_HAVE_TEAM_APPROVAL';

async function main() {
  const argv = process.argv.slice(2);
  const local = isLocalUrl(process.env.DATABASE_URL);
  if (!local && !argv.includes('--shared')) {
    throw new Error('DATABASE_URL is not local. Pass --shared to read reports from the shared database.');
  }

  const at = argv.indexOf('--resolve');
  if (at !== -1) {
    const [id, status] = [argv[at + 1], argv[at + 2]];
    if (!['reviewed', 'dismissed'].includes(status)) throw new Error('Use --resolve <reportId> reviewed|dismissed');
    if (!local && process.env.ALLOW_SHARED_DB_MIGRATION !== PHRASE) {
      throw new Error(`Changing reports on the shared database needs ALLOW_SHARED_DB_MIGRATION=${PHRASE}.`);
    }
    const { rowCount } = await pool.query('UPDATE message_reports SET status = $2 WHERE id = $1', [id, status]);
    console.log(rowCount ? `Report ${id} marked ${status}.` : 'No report with that id.');
    return;
  }

  const { rows } = await pool.query(
    `SELECT r.id, r.chat_kind, r.chat_id, r.message_id, r.reason, r.status, r.created_at, r.body_enc,
            r.reporter_id, r.reported_user_id, ru.email AS reported_email
     FROM message_reports r LEFT JOIN users ru ON ru.id = r.reported_user_id
     ${argv.includes('--all') ? '' : `WHERE r.status = 'open'`}
     ORDER BY r.created_at`
  );
  if (!rows.length) return console.log('No reports.');
  for (const r of rows) {
    const text = r.body_enc ? readBody({ body_enc: r.body_enc }, 'message_reports', r.id, r.message_id) : '(deleted before it was reported)';
    console.log(
      `\n[${r.status}] ${r.id}  ${r.created_at.toISOString()}  ${r.reason}\n` +
        `  ${r.chat_kind} chat ${r.chat_id}, message ${r.message_id}\n` +
        `  reported user: ${r.reported_email || r.reported_user_id || '(account deleted)'}   reporter: ${r.reporter_id}\n` +
        `  text: ${text}`
    );
  }
}

main()
  .catch((err) => {
    console.error('Could not list reports:', err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
