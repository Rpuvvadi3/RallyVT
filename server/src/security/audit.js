// Security event log: one JSON line per event on stdout, so a host's log viewer can search and alert on them.
// Never pass message text, passwords, codes or tokens in here. Ids, IPs, routes and short codes only.
//
// Types: login_failed, login_throttled, token_rejected, chat_forbidden, rate_limited, decrypt_failed,
//        user_blocked, user_unblocked, message_reported, logout_all, socket_disconnected, cors_rejected

function logSecurityEvent(type, { userId = null, ip = null, route = null, detail = null } = {}) {
  if (process.env.SECURITY_LOG === 'off') return;
  const line = { at: new Date().toISOString(), security: type, userId, ip, route };
  if (detail) line.detail = detail;
  console.log(JSON.stringify(line));
}

// Shorthand for route handlers: fills in who, from where, and which route
function auditReq(req, type, detail) {
  logSecurityEvent(type, {
    userId: req.userId || null,
    ip: req.ip || null,
    route: `${req.method} ${req.baseUrl || ''}${req.route?.path || req.path || ''}`,
    detail,
  });
}

module.exports = { logSecurityEvent, auditReq };
