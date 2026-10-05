require('dotenv').config();
const { Pool } = require('pg');

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is not set. Copy server/.env.example to server/.env and fill it in.');
}

// One shared pool of connections for the whole server.
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

module.exports = pool;
