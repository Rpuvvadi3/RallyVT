const express = require('express');
const cors = require('cors');
const path = require('path');
const profileRoutes = require('./profiles/routes');
const eventRoutes = require('./events/routes');

const app = express();

app.use(cors());
app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads')));

app.use('/profiles', profileRoutes);
app.use('/events', eventRoutes);

module.exports = app;
