// Encryption at rest for chat message text (DMs, event chat, group chat, and report snapshots).
// AES-256-GCM with keys that live only in the server's environment, so a leaked database dump, a backup, or someone
// with database console access sees ciphertext, never what people wrote. The server can still read messages (this is
// not end-to-end encryption), which keeps previews, live delivery and moderation working.
//
// Keys (server/.env):
//   CHAT_ENCRYPTION_KEYS="1:<base64 of 32 random bytes>,2:<...>"   every key that may still be in the database
//   CHAT_ENCRYPTION_ACTIVE_KEY=2                                   the one new messages are encrypted with
// Make a key:  node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
// To rotate: add a new key, make it active, restart, then run scripts/encrypt-chat-backfill.js --rotate.
//
// Stored format (bytea): [format version 1B][key id 1B][iv 12B][auth tag 16B][ciphertext]
// AAD binds each ciphertext to its own row ("<table>:<scope id>:<message id>"), so a ciphertext copied onto a
// different message, conversation or chat fails to decrypt instead of showing someone else's words.
const crypto = require('crypto');

const FORMAT_VERSION = 1;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = 2 + IV_BYTES + TAG_BYTES;

// Parses the env vars into { keys: Map<id, Buffer>, activeId }. Throws a message that never includes key material.
function loadKeys(env = process.env) {
  const raw = (env.CHAT_ENCRYPTION_KEYS || '').trim();
  if (!raw) {
    throw new Error(
      'CHAT_ENCRYPTION_KEYS is not set. Add it to server/.env (see server/.env.example and docs/security-team-notes.md).'
    );
  }
  const keys = new Map();
  for (const part of raw.split(',')) {
    const [idText, b64] = part.trim().split(':');
    const id = Number(idText);
    if (!Number.isInteger(id) || id < 1 || id > 255) throw new Error('CHAT_ENCRYPTION_KEYS: key ids must be whole numbers from 1 to 255.');
    const key = Buffer.from(b64 || '', 'base64');
    if (key.length !== 32) throw new Error(`CHAT_ENCRYPTION_KEYS: key ${id} must be 32 bytes, base64 encoded.`);
    if (keys.has(id)) throw new Error(`CHAT_ENCRYPTION_KEYS: key ${id} is listed twice.`);
    keys.set(id, key);
  }
  const activeId = env.CHAT_ENCRYPTION_ACTIVE_KEY ? Number(env.CHAT_ENCRYPTION_ACTIVE_KEY) : Math.max(...keys.keys());
  if (!keys.has(activeId)) throw new Error('CHAT_ENCRYPTION_ACTIVE_KEY must be one of the ids in CHAT_ENCRYPTION_KEYS.');
  return { keys, activeId };
}

// Loaded once at startup, like JWT_SECRET: the server refuses to start without a valid key
let keyring = loadKeys();

// For tests and the rotation script
function reloadKeys(env = process.env) {
  keyring = loadKeys(env);
  return keyring.activeId;
}

// "dm_messages:<thread id>:<message id>". Ids are lowercased because Postgres always returns UUIDs in lowercase,
// while an id taken from a URL may not be: the text written and the text read back must match exactly.
function aadFor(table, scopeId, messageId) {
  return Buffer.from(`${table}:${String(scopeId).toLowerCase()}:${String(messageId).toLowerCase()}`, 'utf8');
}

function encryptBody(text, aad) {
  const keyId = keyring.activeId;
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyring.keys.get(keyId), iv);
  cipher.setAAD(aad);
  const ciphertext = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
  return Buffer.concat([Buffer.from([FORMAT_VERSION, keyId]), iv, cipher.getAuthTag(), ciphertext]);
}

// Throws if the data was changed, belongs to another row (wrong AAD), or uses a key we don't have
function decryptBody(buf, aad) {
  if (!Buffer.isBuffer(buf) || buf.length < HEADER_BYTES) throw new Error('ciphertext too short');
  if (buf[0] !== FORMAT_VERSION) throw new Error(`unknown ciphertext format ${buf[0]}`);
  const key = keyring.keys.get(buf[1]);
  if (!key) throw new Error(`unknown key id ${buf[1]}`);
  const iv = buf.subarray(2, 2 + IV_BYTES);
  const tag = buf.subarray(2 + IV_BYTES, HEADER_BYTES);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(aad);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(buf.subarray(HEADER_BYTES)), decipher.final()]).toString('utf8');
}

function keyIdOf(buf) {
  return Buffer.isBuffer(buf) && buf.length >= 2 ? buf[1] : null;
}

const UNAVAILABLE = 'Message unavailable';

// What route code calls when shaping a row: the message text from body_enc, falling back to the old plain-text
// body for rows the backfill hasn't reached yet. Never throws: a bad row shows "Message unavailable" and is logged.
function readBody({ body, body_enc: bodyEnc }, table, scopeId, messageId) {
  if (bodyEnc == null) return body ?? null;
  try {
    return decryptBody(bodyEnc, aadFor(table, scopeId, messageId));
  } catch (err) {
    // Required lazily so this module stays free of side effects for the unit tests
    require('./audit').logSecurityEvent('decrypt_failed', { detail: { table, messageId, reason: err.message } });
    return UNAVAILABLE;
  }
}

function sealBody(text, table, scopeId, messageId) {
  return encryptBody(text, aadFor(table, scopeId, messageId));
}

module.exports = {
  loadKeys,
  reloadKeys,
  aadFor,
  encryptBody,
  decryptBody,
  keyIdOf,
  readBody,
  sealBody,
  activeKeyId: () => keyring.activeId,
  UNAVAILABLE,
};
