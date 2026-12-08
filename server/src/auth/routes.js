const express = require('express');
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const multer = require('multer');
const path = require('path');
const db = require('../db');
const { photoExtension } = require('../uploads');
const tokens = require('./tokens');
const { sendCodeEmail } = require('./mailer');
const { createLimiter } = require('../security/rate-limit');
const { auditReq } = require('../security/audit');
const { disconnectUser } = require('../chat/socket');

const router = express.Router();

// Brute-force protection (in memory, per server). Failed logins are counted per account and per IP, so guessing
// one person's password and spraying many accounts from one place are both slowed down.
const FIFTEEN_MINUTES = 15 * 60 * 1000;
const failedLoginsByAccount = createLimiter({ max: 5, windowMs: FIFTEEN_MINUTES });
const failedLoginsByIp = createLimiter({ max: 30, windowMs: FIFTEEN_MINUTES });
const codeSendsByIp = createLimiter({ max: 10, windowMs: FIFTEEN_MINUTES });
const codeChecksByIp = createLimiter({ max: 30, windowMs: FIFTEEN_MINUTES });

const TOO_MANY_LOGINS = {
  error: 'Too many tries. Wait 15 minutes, then log in again.',
  code: 'too-many-attempts',
};

const CODE_TTL_MINUTES = 10;
const RESEND_COOLDOWN_SECONDS = 30;
const MAX_CODE_ATTEMPTS = 5;
const CLASS_YEARS = ['2027', '2028', '2029', '2030', 'grad'];
// Compared against when an email has no account, so log in takes the same time either way
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);

// Optional photo on the Create Account step, saved next to profile photos
const upload = multer({
  storage: multer.diskStorage({
    destination: path.join(__dirname, '..', '..', 'uploads'),
    filename: (req, file, cb) => cb(null, `avatar-${Date.now()}${photoExtension(file)}`),
  }),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB max
});

// "HokieBird@vt.edu " -> "hokiebird"
function toPid(value) {
  return String(value || '').trim().replace(/@.*$/, '').toLowerCase();
}

// VT PIDs are letters, numbers, dots, dashes, and underscores
function isValidPid(pid) {
  return /^[a-z0-9._-]{2,40}$/.test(pid);
}

function hashCode(code) {
  return crypto.createHash('sha256').update(code).digest('hex');
}

// 8+ characters with a letter, an uppercase letter, a number, and a special character
function isValidPassword(password) {
  return (
    typeof password === 'string' &&
    password.length >= 8 &&
    /[A-Za-z]/.test(password) &&
    /[A-Z]/.test(password) &&
    /\d/.test(password) &&
    /[^A-Za-z0-9]/.test(password)
  );
}

// The user fields the app gets back (never the password hash)
function publicUser(row) {
  return {
    id: row.id,
    email: row.email,
    firstName: row.first_name || '',
    lastName: row.last_name || '',
    classYear: row.class_year,
    photoUrl: row.photo_url,
  };
}

// POST /auth/send-code { pid }: checks the email is free and sends a 6-digit code
router.post('/send-code', async (req, res) => {
  const pid = toPid(req.body?.pid);
  if (!isValidPid(pid)) {
    return res.status(400).json({ error: 'Enter a valid VT PID.', code: 'invalid-email' });
  }
  const email = `${pid}@vt.edu`;
  if (codeSendsByIp.tooFast(req.ip)) {
    auditReq(req, 'rate_limited', 'send-code');
    return res.status(429).json({ error: 'Too many codes requested. Try again in a few minutes.', code: 'rate-limited' });
  }

  try {
    const existing = await db.query('SELECT password_hash FROM users WHERE email = $1', [email]);
    if (existing.rows[0]?.password_hash) {
      return res
        .status(409)
        .json({ error: 'This email already has a RallyVT account.', code: 'account-exists' });
    }

    const recent = await db.query(
      `SELECT 1 FROM email_verifications
       WHERE email = $1 AND created_at > now() - make_interval(secs => $2)`,
      [email, RESEND_COOLDOWN_SECONDS]
    );
    if (recent.rows.length > 0) {
      return res
        .status(429)
        .json({ error: 'A code was just sent. Wait a few seconds before asking again.', code: 'rate-limited' });
    }

    const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
    await db.query(
      `INSERT INTO email_verifications (email, code_hash, expires_at)
       VALUES ($1, $2, now() + make_interval(mins => $3))
       ON CONFLICT (email) DO UPDATE SET
         code_hash = $2, attempts = 0, expires_at = now() + make_interval(mins => $3), created_at = now()`,
      [email, hashCode(code), CODE_TTL_MINUTES]
    );
    await sendCodeEmail(email, code, CODE_TTL_MINUTES);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not send the code.' });
  }
});

// POST /auth/verify-code { pid, code }: returns a signupToken for the next step
router.post('/verify-code', async (req, res) => {
  const email = `${toPid(req.body?.pid)}@vt.edu`;
  const code = String(req.body?.code || '');
  if (codeChecksByIp.tooFast(req.ip)) {
    auditReq(req, 'rate_limited', 'verify-code');
    return res.status(429).json({ error: 'Too many tries. Try again in a few minutes.', code: 'too-many-attempts' });
  }

  try {
    const { rows } = await db.query('SELECT * FROM email_verifications WHERE email = $1', [email]);
    const row = rows[0];
    if (!row || row.expires_at < new Date()) {
      return res.status(400).json({ error: 'That code has expired. Tap "Resend code".', code: 'code-expired' });
    }
    if (row.attempts >= MAX_CODE_ATTEMPTS) {
      return res
        .status(429)
        .json({ error: 'Too many wrong tries. Request a new code.', code: 'too-many-attempts' });
    }

    const matches =
      /^\d{6}$/.test(code) &&
      crypto.timingSafeEqual(Buffer.from(hashCode(code)), Buffer.from(row.code_hash));
    if (!matches) {
      await db.query('UPDATE email_verifications SET attempts = attempts + 1 WHERE email = $1', [email]);
      return res
        .status(400)
        .json({ error: 'That code is not right. Check your VT inbox and try again.', code: 'invalid-code' });
    }

    await db.query('DELETE FROM email_verifications WHERE email = $1', [email]);
    res.json({ signupToken: tokens.signSignup(email) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not check the code.' });
  }
});

// POST /auth/signup (multipart) { signupToken, firstName, lastName, password, classYear, photo? }
router.post('/signup', upload.single('photo'), async (req, res) => {
  const { signupToken, firstName, lastName, password, classYear } = req.body || {};

  const payload = tokens.verify(signupToken, 'signup');
  if (!payload) {
    return res
      .status(401)
      .json({ error: 'Your verification expired. Start sign up again.', code: 'signup-expired' });
  }
  if (!firstName?.trim() || !lastName?.trim()) {
    return res.status(400).json({ error: 'First and last name are required.', code: 'invalid-input' });
  }
  if (!isValidPassword(password)) {
    return res.status(400).json({
      error: 'Password must be at least 8 characters with an uppercase letter, a number, and a special character.',
      code: 'weak-password',
    });
  }
  if (!CLASS_YEARS.includes(classYear)) {
    return res.status(400).json({ error: 'Pick a class year.', code: 'invalid-input' });
  }
  if (!req.file) {
    return res.status(400).json({ error: 'Add a profile photo.', code: 'invalid-input' });
  }

  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const photoUrl = `/uploads/${req.file.filename}`;
    // New email: insert. Existing row without a password (e.g. seeded users): claim it and keep its id
    const { rows } = await db.query(
      `INSERT INTO users (email, password_hash, is_verified, first_name, last_name, class_year, photo_url)
       VALUES ($1, $2, true, $3, $4, $5, $6)
       ON CONFLICT (email) DO UPDATE SET
         password_hash = $2, is_verified = true, first_name = $3, last_name = $4,
         class_year = $5, photo_url = COALESCE($6, users.photo_url)
       WHERE users.password_hash IS NULL
       RETURNING *`,
      [payload.email, passwordHash, firstName.trim(), lastName.trim(), classYear, photoUrl]
    );
    if (rows.length === 0) {
      return res
        .status(409)
        .json({ error: 'This email already has a RallyVT account.', code: 'account-exists' });
    }
    res.status(201).json({ token: tokens.signSession(rows[0].id, rows[0].token_version ?? 0), user: publicUser(rows[0]) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not create your account.' });
  }
});

// POST /auth/login { identifier, password }: identifier is a PID or full @vt.edu email
router.post('/login', async (req, res) => {
  const email = `${toPid(req.body?.identifier)}@vt.edu`;
  const password = String(req.body?.password || '');

  // Checked before bcrypt, so a locked account costs no hashing work and gives no hint whether the password was right
  if (failedLoginsByAccount.isLimited(email) || failedLoginsByIp.isLimited(req.ip)) {
    auditReq(req, 'login_throttled', { account: email });
    return res.status(429).json(TOO_MANY_LOGINS);
  }

  try {
    const { rows } = await db.query('SELECT * FROM users WHERE email = $1', [email]);
    const user = rows[0];
    const ok = await bcrypt.compare(password, user?.password_hash || DUMMY_HASH);
    if (!user?.password_hash || !ok) {
      failedLoginsByAccount.hit(email);
      failedLoginsByIp.hit(req.ip);
      auditReq(req, 'login_failed', { account: email });
      return res
        .status(401)
        .json({ error: 'Incorrect VT email or password.', code: 'invalid-credentials' });
    }
    failedLoginsByAccount.reset(email);
    res.json({ token: tokens.signSession(user.id, user.token_version ?? 0), user: publicUser(user) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not log in.' });
  }
});

// GET /auth/me: the logged-in user
router.get('/me', tokens.requireAuth, async (req, res) => {
  try {
    const { rows } = await db.query('SELECT * FROM users WHERE id = $1', [req.userId]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Account not found.', code: 'unauthorized' });
    }
    res.json({ user: publicUser(rows[0]) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not load your account.' });
  }
});

// POST /auth/logout-all: signs this account out everywhere. Every token issued so far stops working (including the
// one making this request) and live chat connections are dropped. The app then logs in again.
router.post('/logout-all', tokens.requireAuth, async (req, res) => {
  try {
    const { rowCount } = await db.query('UPDATE users SET token_version = token_version + 1 WHERE id = $1', [req.userId]);
    if (rowCount === 0) return res.status(404).json({ error: 'Account not found.', code: 'unauthorized' });
    tokens.forgetTokenVersion(req.userId);
    disconnectUser(req.userId);
    auditReq(req, 'logout_all');
    res.json({ ok: true });
  } catch (err) {
    console.error('POST /auth/logout-all failed:', err.code || '', err.message);
    if (err.code === '42703') return res.status(503).json({ error: 'Signing out everywhere is not set up yet.' });
    res.status(500).json({ error: 'Could not sign you out everywhere.' });
  }
});

module.exports = router;
