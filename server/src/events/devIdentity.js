// INTERIM host identity for local development and the controlled class demo.
// This is NOT authentication: it only checks that the request comes from this machine and names an
// allowed seeded user. When real login (JWT) lands, replace `requireDevHost` in events/routes.js with
// the auth middleware that sets the signed-in user's id on `req.hostUserId`. Nothing else changes.
//
// Enabled only when ALL of these hold (otherwise every request gets a generic 401):
//   1. RALLY_DEV_IDENTITY=true  (set only in your local, untracked server/.env; off by default)
//   2. NODE_ENV is not "production"
//   3. the TCP connection is from loopback (X-Forwarded-For is ignored on purpose)
//   4. the Origin header, if there is one, is listed in RALLY_DEV_ORIGINS (default http://localhost:8081)
//   5. X-User-Id is a UUID listed in RALLY_DEV_USER_IDS
// The route then confirms in the database that this user exists and is verified.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

function list(value, fallback = '') {
  return (value ?? fallback)
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

// Prints a loud warning at startup when the dev identity is switched on
function warnIfEnabled() {
  if (process.env.RALLY_DEV_IDENTITY !== 'true') return;
  if (process.env.NODE_ENV === 'production') {
    console.error('RALLY_DEV_IDENTITY is set but NODE_ENV=production: dev identity stays DISABLED.');
    return;
  }
  console.warn('DEV IDENTITY ENABLED for /events: X-User-Id is trusted on loopback only. This is not authentication.');
}

// Sets req.hostUserId, or answers 401 without saying which check failed
function requireDevHost(req, res, next) {
  const deny = () => res.status(401).json({ error: 'Sign-in required' });

  if (process.env.RALLY_DEV_IDENTITY !== 'true') return deny();
  if (process.env.NODE_ENV === 'production') return deny();
  if (!LOOPBACK.has(req.socket.remoteAddress)) return deny();

  const origin = req.get('origin');
  if (origin && !list(process.env.RALLY_DEV_ORIGINS, 'http://localhost:8081').includes(origin.toLowerCase())) {
    return deny();
  }

  const id = req.get('x-user-id');
  if (!id || !UUID_RE.test(id) || !list(process.env.RALLY_DEV_USER_IDS).includes(id.toLowerCase())) {
    return deny();
  }

  req.hostUserId = id.toLowerCase();
  next();
}

module.exports = { requireDevHost, warnIfEnabled };
