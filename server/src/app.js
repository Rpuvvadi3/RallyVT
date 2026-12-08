const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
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
const reportRoutes = require('./reports/routes');
const { allowedOrigin, corsOptions } = require('./security/cors');
const { auditReq } = require('./security/audit');

const app = express();

// Behind a hosting proxy that terminates HTTPS (Render, Fly, nginx), set TRUST_PROXY=1 so req.ip is the phone's
// address (rate limits and the security log depend on it) instead of the proxy's.
if (process.env.TRUST_PROXY) {
  const hops = Number(process.env.TRUST_PROXY);
  app.set('trust proxy', Number.isInteger(hops) ? hops : process.env.TRUST_PROXY);
}

// Security headers: HSTS (browsers stick to HTTPS once they've seen it), nosniff, no framing, no referrer leaks.
// Photos in /uploads are shown by the Expo web app on another origin, so they may be loaded cross-origin.
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));

// Browsers on websites we don't list are refused outright, not just denied the CORS headers (see security/cors.js)
app.use((req, res, next) => {
  const origin = req.get('origin');
  if (allowedOrigin(origin) || origin === `${req.protocol}://${req.get('host')}`) return next(); // or same-origin
  auditReq(req, 'cors_rejected', { origin });
  return res.status(403).json({ error: 'This website is not allowed to use the Rally VT API.', code: 'origin-not-allowed' });
});
app.use(cors(corsOptions));
// The largest JSON body any route takes (the Create Event draft, 64 KB); routes set tighter limits of their own
app.use(express.json({ limit: '64kb' }));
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
app.use('/reports', reportRoutes); // reporting a chat message (needs 010_security.sql)

module.exports = app;
