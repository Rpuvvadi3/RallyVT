require('dotenv').config();
const app = require('./app');
const { startScheduler } = require('./notifications/scheduler');

const PORT = process.env.PORT || 3000;

// Starts the server
app.listen(PORT, () => {
  console.log(`Rally VT server running on http://localhost:${PORT}`);
  startScheduler();
});
