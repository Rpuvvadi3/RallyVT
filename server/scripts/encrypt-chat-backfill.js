// Encrypts chat messages that were saved before 010_security.sql (plain text in body), and re-encrypts with a new key
// after a key rotation. Prints counts only, never message text. Safe to stop and re-run at any point: every batch is its
// own transaction, and finished rows are skipped.
//
//   npm run db:encrypt-chats                       encrypt old plain-text messages (after running 010_security.sql)
//   npm run db:encrypt-chats -- --rotate           re-encrypt everything not using CHAT_ENCRYPTION_ACTIVE_KEY
//   npm run db:encrypt-chats -- --dry-run          only count what would change
// Shared database: like db:run, it needs --shared AND ALLOW_SHARED_DB_MIGRATION=I_HAVE_TEAM_APPROVAL (see db-guard.js).
// Needs the same CHAT_ENCRYPTION_KEYS as the server, or the server won't be able to read what this writes.
require('dotenv').config();
const pool = require('../src/db');
const { assertSafeTarget, isLocalUrl } = require('./db-guard');
const { sealBody, decryptBody, aadFor, activeKeyId } = require('../src/security/crypto');

const BATCH = 500;

// table, the id its AAD is scoped to, and whether deleted rows exist (group chat has no deleting)
const TABLES = [
  { table: 'dm_messages', scope: 'thread_id', deletable: true },
  { table: 'event_messages', scope: 'event_id', deletable: true },
  { table: 'group_messages', scope: 'group_id', deletable: false },
];

async function inBatches(selectSql, params, handle, dryRun) {
  let done = 0;
  for (;;) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(`${selectSql} LIMIT ${BATCH} FOR UPDATE SKIP LOCKED`, params);
      if (rows.length === 0 || dryRun) {
        await client.query('ROLLBACK');
        return dryRun ? rows.length : done;
      }
      for (const row of rows) await handle(client, row);
      await client.query('COMMIT');
      done += rows.length;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }
}

async function encryptPlainText({ table, scope, deletable }, dryRun) {
  // Deleted messages: their text was already erased to '', so just clear it
  let cleared = 0;
  if (deletable && !dryRun) {
    ({ rowCount: cleared } = await pool.query(`UPDATE ${table} SET body = NULL WHERE deleted_at IS NOT NULL AND body IS NOT NULL`));
  }
  const live = deletable ? 'AND deleted_at IS NULL' : '';
  const n = await inBatches(
    `SELECT id, ${scope} AS scope_id, body FROM ${table} WHERE body_enc IS NULL AND body IS NOT NULL ${live} ORDER BY id`,
    [],
    (client, row) =>
      client.query(`UPDATE ${table} SET body_enc = $2, body = NULL WHERE id = $1`, [
        row.id,
        sealBody(row.body, table, row.scope_id, row.id),
      ]),
    dryRun
  );
  console.log(`${table}: ${dryRun ? 'would encrypt' : 'encrypted'} ${n}${cleared ? `, cleared ${cleared} deleted` : ''}`);
}

// Rows whose key id (byte 1 of body_enc) isn't the active key
async function rotate(table, scopeExpr, messageExpr, dryRun) {
  const active = activeKeyId();
  const n = await inBatches(
    `SELECT id, ${scopeExpr} AS scope_id, ${messageExpr} AS message_id, body_enc FROM ${table}
     WHERE body_enc IS NOT NULL AND get_byte(body_enc, 1) <> $1 ORDER BY id`,
    [active],
    (client, row) => {
      const aad = aadFor(table, row.scope_id, row.message_id);
      const text = decryptBody(row.body_enc, aad); // throws (and rolls back the batch) on a key we don't have
      return client.query(`UPDATE ${table} SET body_enc = $2 WHERE id = $1`, [row.id, sealBody(text, table, row.scope_id, row.message_id)]);
    },
    dryRun
  );
  console.log(`${table}: ${dryRun ? 'would re-encrypt' : 're-encrypted'} ${n} with key ${active}`);
}

async function main() {
  const args = assertSafeTarget(process.env.DATABASE_URL, process.argv.slice(2));
  const dryRun = args.includes('--dry-run');
  console.log(`Target: ${isLocalUrl(process.env.DATABASE_URL) ? 'LOCAL database' : 'NON-LOCAL (shared) database'}${dryRun ? '  (dry run)' : ''}`);

  if (args.includes('--rotate')) {
    for (const t of TABLES) await rotate(t.table, t.scope, 'id', dryRun);
    await rotate('message_reports', 'id', 'message_id', dryRun); // report snapshots are bound to the report
  } else {
    for (const t of TABLES) await encryptPlainText(t, dryRun);
  }

  // Anything left in plain text is a problem worth seeing
  for (const { table, deletable } of TABLES) {
    const { rows } = await pool.query(
      `SELECT count(*)::int AS n FROM ${table} WHERE body IS NOT NULL ${deletable ? 'AND deleted_at IS NULL' : ''}`
    );
    console.log(`${table}: ${rows[0].n} still in plain text`);
  }
}

main()
  .catch((err) => {
    console.error('Could not encrypt chats:', err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
