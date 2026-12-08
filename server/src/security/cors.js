// Which browser origins may call the API and open the live socket.
// The phone app sends no Origin header, so it is always allowed. Browsers send one: only listed origins get through,
// which stops some other website from using a logged-in browser session (Expo web keeps the token in localStorage).
//
//   CORS_ORIGINS="https://rallyvt.app,http://localhost:8081"   exact origins, comma separated
// When CORS_ORIGINS is not set and NODE_ENV isn't production, local dev origins (localhost, 127.0.0.1, and this
// network's private 10.x / 192.168.x / 172.16-31.x addresses) are allowed so `expo start --web` keeps working.

const DEV_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/;

function configuredOrigins(env = process.env) {
  return (env.CORS_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean);
}

function allowedOrigin(origin, env = process.env) {
  if (!origin) return true; // native app, curl, server-to-server
  const list = configuredOrigins(env);
  if (list.length) return list.includes(origin);
  return env.NODE_ENV !== 'production' && DEV_ORIGIN.test(origin);
}

// Options for the cors() middleware. A disallowed origin gets no CORS headers, so the browser blocks the response.
const corsOptions = {
  origin: (origin, cb) => cb(null, allowedOrigin(origin)),
  maxAge: 600,
};

module.exports = { allowedOrigin, corsOptions, configuredOrigins };
