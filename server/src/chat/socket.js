// Live delivery for event chat, using Socket.IO on the same port as the API.
// Each logged-in phone joins a private room for its user ("user:<id>"). When a message is posted we look up
// the chat's current members and emit to their rooms, so access is decided at send time from the database
// (cancelling an RSVP stops delivery right away; no per-chat join/leave to get out of sync).
// Sending always goes through the REST API (routes.js); the socket only pushes updates out.
// Note: rooms live in this process's memory, so this assumes a single server instance.
const { Server } = require('socket.io');
const { verify } = require('../auth/tokens');

let io = null;

const userRoom = (userId) => `user:${userId}`;

function attachSocket(httpServer) {
  io = new Server(httpServer, { cors: { origin: '*' } });

  // Same login token as the REST API, sent as { auth: { token } } when connecting
  io.use((socket, next) => {
    const payload = verify(socket.handshake.auth?.token || '', 'session');
    if (!payload) return next(new Error('unauthorized'));
    socket.data.userId = payload.sub;
    next();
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

module.exports = { attachSocket, emitToUsers };
