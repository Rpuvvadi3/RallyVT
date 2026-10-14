const express = require('express');
const cors = require('cors');
const path = require('path');
const authRoutes = require('./auth/routes');
const profileRoutes = require('./profiles/routes');
const eventRoutes = require('./events/routes');
const eventBrowseRoutes = require('./events/browse-routes');

const app = express();

app.use(cors());
app.use(express.json());
app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads')));

app.use('/auth', authRoutes);
app.use('/profiles', profileRoutes);
app.use('/events', eventRoutes); // POST /events (create)
app.use('/events', eventBrowseRoutes); // reading, RSVPs, saves, invites

module.exports = app;
