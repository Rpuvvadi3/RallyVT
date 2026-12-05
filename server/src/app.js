const express = require('express');
const cors = require('cors');
const path = require('path');
const authRoutes = require('./auth/routes');
const profileRoutes = require('./profiles/routes');
const eventRoutes = require('./events/routes');
const eventBrowseRoutes = require('./events/browse-routes');
const eventRecommendRoutes = require('./events/recommend-routes');
const userRoutes = require('./users/routes');
const friendRoutes = require('./friends/routes');
const placesRoutes = require('./places/routes');
const eventDraftRoutes = require('./events/draft-routes');
const groupRoutes = require('./groups/routes');
const chatRoutes = require('./chat/routes');
const dmRoutes = require('./dms/routes');
const notificationRoutes = require('./notifications/routes');
const capabilitiesRoutes = require('./capabilities');

const app = express();

app.use(cors());
app.use(express.json());
app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads')));

app.use('/capabilities', capabilitiesRoutes); // what this server supports (the app checks before publishing a repeating event)
app.use('/auth', authRoutes);
app.use('/profiles', profileRoutes);
app.use('/events', eventRoutes); // POST /events (create)
app.use('/events', eventRecommendRoutes); // GET /events/recommended (must come before the browse routes' /:id)
app.use('/events', eventBrowseRoutes); // reading, RSVPs, waitlists, saves, invites
app.use('/users', userRoutes); // people search and other people's profiles
app.use('/friends', friendRoutes); // friend requests, friends list, friend notifications
app.use('/event-draft', eventDraftRoutes); // saved Create Event draft (needs 004_event_drafts.sql)
app.use('/groups', groupRoutes); // groups & intramural teams (needs 005_groups.sql)
app.use('/places', placesRoutes); // Google Places search for the Create Event location (needs GOOGLE_PLACES_API_KEY)
app.use('/events', chatRoutes.eventChat); // event chat messages
app.use('/chats', chatRoutes.chats); // the Messages tab's list of chats
app.use('/dms', dmRoutes); // direct messages between friends (needs 008_direct_messages.sql)
app.use('/notifications', notificationRoutes); // the in-app inbox (needs 009_notifications_waitlist.sql)

module.exports = app;
