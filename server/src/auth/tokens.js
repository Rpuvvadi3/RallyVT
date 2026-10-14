const jwt = require('jsonwebtoken');

if (!process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET is not set. Add it to server/.env (see server/.env.example).');
}
const SECRET = process.env.JWT_SECRET;

// Session token the app sends as "Authorization: Bearer <token>"
function signSession(userId) {
  return jwt.sign({ sub: userId, purpose: 'session' }, SECRET, { expiresIn: '30d' });
}

// Short-lived token proving an email was verified, needed to finish sign up
function signSignup(email) {
  return jwt.sign({ email, purpose: 'signup' }, SECRET, { expiresIn: '30m' });
}

// Returns the token's payload if it is valid and for the right purpose, otherwise null
function verify(token, purpose) {
  try {
    const payload = jwt.verify(token, SECRET);
    return payload.purpose === purpose ? payload : null;
  } catch {
    return null;
  }
}

// Express middleware: requires a valid session and sets req.userId
function requireAuth(req, res, next) {
  const header = req.get('authorization') || '';
  const payload = verify(header.replace(/^Bearer /, ''), 'session');
  if (!payload) {
    return res.status(401).json({ error: 'Please log in again.', code: 'unauthorized' });
  }
  req.userId = payload.sub;
  next();
}

module.exports = { signSession, signSignup, verify, requireAuth };
