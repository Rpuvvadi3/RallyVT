const jwt = require('jsonwebtoken');
const db = require('../db');
const { logSecurityEvent } = require('../security/audit');

if (!process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET is not set. Add it to server/.env (see server/.env.example).');
}
const SECRET = process.env.JWT_SECRET;

const SESSION_LIFETIME = '14d';

// Session token the app sends as "Authorization: Bearer <token>".
// v = the user's token_version when it was issued. Raising users.token_version ("log out of all devices") makes every
// older token stop working, without a list of revoked tokens.
function signSession(userId, tokenVersion = 0) {
  return jwt.sign({ sub: userId, v: tokenVersion, purpose: 'session' }, SECRET, { expiresIn: SESSION_LIFETIME });
}

// Short-lived token proving an email was verified, needed to finish sign up
function signSignup(email) {
  return jwt.sign({ email, purpose: 'signup' }, SECRET, { expiresIn: '30m' });
}

// Returns the token's payload if it is valid and for the right purpose, otherwise null.
// Only checks the signature and expiry: use verifySession for logins, which also checks revocation.
function verify(token, purpose) {
  try {
    const payload = jwt.verify(token, SECRET, { algorithms: ['HS256'] });
    return payload.purpose === purpose ? payload : null;
  } catch {
    return null;
  }
}

// Each user's current token_version, cached briefly so most requests don't touch the database.
// null = the account no longer exists. Revoking clears the entry, so logout-all takes effect at once on this server.
const VERSION_TTL_MS = 30_000;
const versionCache = new Map(); // userId -> { version, at }
let warnedNoVersionColumn = false;

async function currentTokenVersion(userId) {
  const hit = versionCache.get(userId);
  if (hit && Date.now() - hit.at < VERSION_TTL_MS) return hit.version;
  let rows;
  try {
    ({ rows } = await db.query('SELECT token_version FROM users WHERE id = $1', [userId]));
  } catch (err) {
    if (err.code !== '42703') throw err;
    // Migration 010 hasn't added users.token_version yet: still reject deleted accounts, but revocation can't work
    if (!warnedNoVersionColumn) {
      console.warn('users.token_version is missing: run db/migrations/010_security.sql so "log out of all devices" works.');
      warnedNoVersionColumn = true;
    }
    ({ rows } = await db.query('SELECT 0 AS token_version FROM users WHERE id = $1', [userId]));
  }
  const version = rows[0] ? Number(rows[0].token_version) : null;
  versionCache.set(userId, { version, at: Date.now() });
  if (versionCache.size > 10_000) versionCache.delete(versionCache.keys().next().value); // oldest entry
  return version;
}

function forgetTokenVersion(userId) {
  versionCache.delete(userId);
}

// A valid, unrevoked session for an account that still exists: returns { userId, version }, otherwise null.
// Tokens from before token versions existed have no v and count as version 0.
async function verifySession(token) {
  const payload = verify(token, 'session');
  if (!payload) return null;
  const version = await currentTokenVersion(payload.sub);
  if (version === null || version !== Number(payload.v ?? 0)) {
    logSecurityEvent('token_rejected', { userId: payload.sub, detail: version === null ? 'account-missing' : 'revoked' });
    return null;
  }
  return { userId: payload.sub, version };
}

// Express middleware: requires a valid session and sets req.userId
async function requireAuth(req, res, next) {
  const header = req.get('authorization') || '';
  let session = null;
  try {
    session = await verifySession(header.replace(/^Bearer /, ''));
  } catch (err) {
    console.error('requireAuth failed:', err.code || '', err.message);
    return res.status(503).json({ error: 'Something went wrong. Please try again.' });
  }
  if (!session) {
    return res.status(401).json({ error: 'Please log in again.', code: 'unauthorized' });
  }
  req.userId = session.userId;
  next();
}

module.exports = { signSession, signSignup, verify, verifySession, requireAuth, forgetTokenVersion, currentTokenVersion };
