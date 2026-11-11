require('dotenv').config();
const http = require('http');
const app = require('./app');
const { startScheduler } = require('./notifications/scheduler');
const { attachSocket } = require('./chat/socket');

const PORT = process.env.PORT || 3000;

// The API and the live chat connection (Socket.IO) share one port
const server = http.createServer(app);
attachSocket(server);

// Starts the server
server.listen(PORT, () => {
  console.log(`Rally VT server running on http://localhost:${PORT}`);
  startScheduler();
});
