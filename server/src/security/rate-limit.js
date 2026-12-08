// Sliding-window rate limiter kept in memory, shared by chat sends, logins, sign-up codes and reports.
// Like the chat socket rooms, this assumes a single server instance: counts reset when the server restarts.
//
//   const limiter = createLimiter({ max: 10, windowMs: 10_000 });
//   if (limiter.tooFast(userId)) return res.status(429)...   // counts this attempt when it is allowed
//   limiter.hit(key)      count an attempt without checking (e.g. a failed login)
//   limiter.isLimited(key) check without counting
//   limiter.reset(key)    forget a key (e.g. after a successful login)

function createLimiter({ max, windowMs, now = () => Date.now() }) {
  const hits = new Map(); // key -> timestamps inside the window, oldest first

  function recent(key) {
    const cutoff = now() - windowMs;
    const times = (hits.get(key) || []).filter((t) => t > cutoff);
    if (times.length) hits.set(key, times);
    else hits.delete(key);
    return times;
  }

  // Drops keys whose window has passed, so memory stays bounded by recently active keys
  function prune() {
    for (const key of hits.keys()) recent(key);
  }
  const timer = setInterval(prune, Math.max(windowMs, 10_000));
  timer.unref(); // never keeps the process (or a test run) alive

  return {
    isLimited: (key) => recent(key).length >= max,
    hit(key) {
      const times = recent(key);
      times.push(now());
      hits.set(key, times);
    },
    tooFast(key) {
      const times = recent(key);
      if (times.length >= max) return true;
      times.push(now());
      hits.set(key, times);
      return false;
    },
    reset: (key) => hits.delete(key),
    prune,
    size: () => hits.size,
  };
}

// The send limit for every chat (DMs, event chat, group chat): 10 messages per 10 seconds per person.
// CHAT_SEND_LIMIT exists only so concurrency tests can fire bursts; leave it unset everywhere else.
const chatSends = createLimiter({ max: Number(process.env.CHAT_SEND_LIMIT) || 10, windowMs: 10_000 });

const RATE_LIMITED = { error: "You're sending messages too fast. Wait a moment.", code: 'rate-limited' };

module.exports = { createLimiter, chatSends, RATE_LIMITED };
