// Live delivery for event chat and DMs, using Socket.IO on the same port as the API.
// Each logged-in phone joins a private room for its user ("user:<id>"). When a message is posted we look up
// the chat's current members and emit to their rooms, so access is decided at send time from the database
// (cancelling an RSVP stops delivery right away; no per-chat join/leave to get out of sync).
// Sending always goes through the REST API (routes.js); the socket only pushes updates out.
// Note: rooms live in this process's memory, so this assumes a single server instance.
const { Server } = require('socket.io');
const { verifySession } = require('../auth/tokens');
const { allowedOrigin } = require('../security/cors');
const { logSecurityEvent } = require('../security/audit');

let io = null;

const userRoom = (userId) => `user:${userId}`;

function attachSocket(httpServer) {
  io = new Server(httpServer, {
    cors: { origin: (origin, cb) => cb(null, allowedOrigin(origin)) },
    maxHttpBufferSize: 16 * 1024, // clients never send data over the socket; keep anything they try small
  });

  // Same login token as the REST API, sent as { auth: { token } } when connecting. Revoked tokens and deleted
  // accounts are refused, just like requireAuth.
  io.use(async (socket, next) => {
    try {
      const session = await verifySession(socket.handshake.auth?.token || '');
      if (!session) return next(new Error('unauthorized'));
      socket.data.userId = session.userId;
      next();
    } catch (err) {
      console.error('socket auth failed:', err.message);
      next(new Error('unavailable'));
    }
  });

  io.on('connection', (socket) => {
    socket.join(userRoom(socket.data.userId));
  });

  return io;
}

// Sends an event to every connected device of these users. Safe to call before the socket server exists.
function emitToUsers(userIds, eventName, payload) {
  if (!io || userIds.length === 0) return;
  io.to(userIds.map(userRoom)).emit(eventName, payload);
}

// "Log out of all devices": tell each live connection, then drop it so it can't receive anything more
function disconnectUser(userId) {
  if (!io) return;
  logSecurityEvent('socket_disconnected', { userId, detail: 'sessions-revoked' });
  io.to(userRoom(userId)).emit('session:revoked');
  io.in(userRoom(userId)).disconnectSockets(true);
}

module.exports = { attachSocket, emitToUsers, disconnectUser };
