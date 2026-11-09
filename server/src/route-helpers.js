// Small helpers shared by route files: UUID checks for :id params and a safe 500 error reply.

// Matches a UUID like the ids in the users table (any letter case)
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Logs the error and sends a generic message, so database details never reach the app
function sendError(res, err, what) {
  console.error(`${what} failed:`, err.code || '', err.message);
  return res.status(500).json({ error: 'Something went wrong. Please try again.' });
}

// router.param handler: 404s ids that aren't UUIDs, and lowercases valid ones like the database stores them
function uuidParam(message) {
  return (req, res, next, id) => {
    if (!UUID_RE.test(id)) return res.status(404).json({ error: message });
    req.params.id = id.toLowerCase();
    next();
  };
}

module.exports = { UUID_RE, sendError, uuidParam };
