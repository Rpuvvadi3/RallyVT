# Rally VT

Rally VT helps Virginia Tech students find and join pickup games, study sessions and other campus events ("rallies").
Students can create events, RSVP, join a waitlist when an event is full, chat with the people going, form groups, and message friends.

## What's in the repo

| Folder | What it is |
|---|---|
| `mobile/` | The app. Expo (React Native) with Expo Router. Runs on iPhone, Android and the web from one codebase. |
| `server/` | The API. Node.js, Express and Socket.IO (live chat), backed by PostgreSQL with PostGIS. |
| `server/db/` | SQL migrations (`migrations/`), seed data and the migration runbook. |
| `docs/` | Team notes on events, notifications and security. |
| `designs/`, `login/` | Design mockups. |

## Features

- **Events:** browse a personalized feed or a map, create one-time or weekly repeating events, RSVP, save, invite friends,
  and list items for people to bring.
- **Waitlist:** when a full event frees up, the next person in line gets a 15-minute offer to take the spot.
- **Chat:** every event and group has a live chat. Direct messages are between friends only.
- **Groups:** clubs, intramural teams and study groups, each with its own chat and events.
- **Friends and notifications:** friend requests, blocking, an in-app notification center, and reminders 1 day and 1 hour before an event.
- **Safety:** chat messages are encrypted in the database (AES-256-GCM). The app also warns about harmful language before a message is sent,
  lets users report messages, and rate-limits logins and messages.

## Running it locally

You need Node.js 22, PostgreSQL with the PostGIS extension (or a Neon database), and the Expo Go app if you want to test on a phone.

### 1. Server

```bash
cd server
npm install
cp .env.example .env     # then fill it in; each setting is explained in the file
npm run dev              # starts on http://localhost:3000
```

To set up an empty local database, run the migrations in `server/db/migrations` in number order, then the demo data:

```bash
npm run db:run -- db/migrations/001_users_profiles.sql   # ...and so on through 011
npm run db:run -- db/seed.sql            # test users
npm run db:run -- db/seed_events.sql     # demo events and students
npm run db:run -- db/seed_profiles.sql   # bios and interests for those students
```

`db:run` only works on a local database. To change the shared team database, follow `server/db/MIGRATION_RUNBOOK.md`.

Everyone using the same database must use the same `CHAT_ENCRYPTION_KEYS`, or they won't be able to read each other's messages.
Get the key from the team; never commit it.

### 2. App

```bash
cd mobile
npm install
npx expo start
```

Scan the QR code with Expo Go, or press `w` to open it in a browser. The app looks for the server on port 3000 of the computer
running Expo, so a phone on the same Wi-Fi works without changes. To use a different server, set `EXPO_PUBLIC_API_URL`.

### 3. Tests and checks

```bash
cd server && npm test                                   # uses an in-memory fake database
cd mobile && npx tsc --noEmit && npx expo lint
```

Set `TEST_DATABASE_URL` to a local PostgreSQL database to run the server tests against a real database, including extra checks
that only run there.

## Deployment

| Part | Host | Settings |
|---|---|---|
| Website | Vercel | Root `mobile`, build `npx expo export -p web`, output `dist` (see `mobile/vercel.json`). Set `EXPO_PUBLIC_API_URL` to the server's https URL. |
| Server | Render | Root `server`, start `npm start`, health check `/capabilities`. Set the variables from `.env.example`, plus `TRUST_PROXY=1` and `CORS_ORIGINS` set to the Vercel URL. |
| Database | Neon | PostgreSQL with PostGIS. |

On iPhone, open the website in Safari and choose **Share → Add to Home Screen** to use it like an app.

On Render's free plan, the server sleeps after 15 minutes without traffic. The first request after that takes about a minute.
Uploaded photos are lost whenever the server restarts.
