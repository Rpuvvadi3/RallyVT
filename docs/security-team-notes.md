# Chat and login security: notes for the team

This covers how chats (DMs, event chat, group chat) and logins are protected, what you need in `server/.env`, and the
rules to follow when you add a feature. The code lives in `server/src/security/`.

## Setup (everyone, once)
1. **Encryption key.** The server won't start without `CHAT_ENCRYPTION_KEYS`. Everyone using the shared Neon database
   needs the **same** key, or nobody can read the messages. Get it from the team's private channel (never git, never a
   screenshot). For a local-only database you can make your own:
   `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`, then in `server/.env`:
   ```
   CHAT_ENCRYPTION_KEYS=1:<that value>
   CHAT_ENCRYPTION_ACTIVE_KEY=1
   ```
2. **Migration 010.** Run `db/migrations/010_security.sql` once per database, following `db/MIGRATION_RUNBOOK.md` for
   Neon (team approval, snapshot, branch backup, `--shared`). Then encrypt the old messages:
   `npm run db:encrypt-chats` (add `--shared` plus `ALLOW_SHARED_DB_MIGRATION=I_HAVE_TEAM_APPROVAL` for Neon). Run it with
   `-- --dry-run` first to see the counts. It's safe to stop and re-run.
   Until 010 runs, chats answer 503 "not set up yet", and logins work but "Log out of all devices" doesn't.
3. `npm install` in `server/` (adds `helmet`, plus `socket.io-client` for the tests).

## What protects a chat message
| Layer | What it does | Where |
|---|---|---|
| Login | Every chat route and the live socket need a valid session token. Tokens last 14 days and can be revoked. | `auth/tokens.js` |
| Membership | DMs: the two people, sending only while friends and neither blocked the other. Event chat: host and RSVPs. Group chat: members. Checked on every read, send, delete and report. | `dms/routes.js`, `chat/access.js`, `groups/routes.js` |
| Encryption at rest | Message text is stored only as AES-256-GCM ciphertext in `body_enc`. Each ciphertext is bound to its own row, so copying it elsewhere makes it unreadable. A leaked database dump or backup shows no chat text. | `security/crypto.js` |
| In transit | Production must run behind HTTPS (and the socket then uses WSS). Security headers via `helmet`. | `app.js` |
| Abuse | One send limit for all chats (10 messages per 10 s per person), blocking, and reporting. | `security/rate-limit.js`, `security/blocks.js`, `reports/routes.js` |
| Audit | One JSON line per security event (failed logins, refused chat access, rate limits, reports, decryption failures). Never includes message text or tokens. | `security/audit.js` |

This is **not** end-to-end encryption: the server can read messages, which keeps previews, live delivery and moderation
working. The key in the server's environment is what protects them, so treat it like the database password.

## Rules for new code
- **Writing message text:** generate the id with `crypto.randomUUID()`, then store `sealBody(text, table, scopeId, id)` in
  `body_enc` and leave `body` NULL. The database refuses a row with both.
- **Reading message text:** select `body` and `body_enc` and call `readBody(row, table, scopeId, id)`. It falls back to old
  plain-text rows, and shows "Message unavailable" instead of failing.
- **Never log** `req.body`, message text, passwords, codes or tokens. Use `auditReq(req, type, detail)` for security
  events.
- **New chat-like feature?** Use `chatSends.tooFast(userId)` for the send limit, and `hideBlockedSendersSql` /
  `withoutBlockersOf` from `security/blocks.js` to respect blocks.
- **Session user** always comes from `requireAuth` (`req.userId`), as before.

## Logins and sessions
- `POST /auth/logout-all` raises `users.token_version`, so every token issued before stops working (on this server at
  once, and on others within 30 seconds), and open chat connections are dropped. The app has "Log out of all devices"
  under Log Out on the profile screen.
- Log Out (this device) now also closes the live chat connection. Before, it stayed signed in as the previous person.
- Login is throttled: 5 wrong passwords per account, or 30 per IP, in 15 minutes gives 429 for the rest of the window.
  Sign-up codes: 10 sends and 30 checks per IP per 15 minutes.
- Limits are kept in memory, like the socket rooms, so they assume one server instance and reset on restart.

## Blocking and reporting
- `POST/DELETE /users/:id/block`, `GET /users/blocked`. In the app: "Block <name>" on someone's profile.
  - Neither person can DM or friend-request the other, and the DM becomes read-only (history stays).
  - Pending friend requests between them are withdrawn. Friendships are kept.
  - In event and group chats, the blocker stops seeing the blocked person's messages. The blocked person isn't told.
- `POST /reports { chatKind, chatId, messageId, reason }`. In the app: long-press someone else's message in any chat.
  An encrypted copy of the text is kept with the report, so deleting the message doesn't erase the evidence.
  - Review: `npm run reports:list` (add `-- --shared` for Neon). Mark one done:
    `npm run reports:list -- --resolve <id> reviewed` (needs the approval variable on Neon). Output includes message
    text: don't paste it anywhere public.

## Deploying
- `NODE_ENV=production`, `TRUST_PROXY=1` behind the host's HTTPS proxy, and `CORS_ORIGINS` listing the web app's exact
  origin(s). The phone app sends no Origin and is always allowed. Unlisted websites get 403.
- The app's `EXPO_PUBLIC_API_URL` must be `https://...` in release builds (the app warns otherwise).

## Rotating the key (if it may have leaked, or yearly)
1. Generate a new key and add it with a new id: `CHAT_ENCRYPTION_KEYS=1:<old>,2:<new>`, `CHAT_ENCRYPTION_ACTIVE_KEY=2`.
   Share it with the team, and restart every server.
2. `npm run db:encrypt-chats -- --rotate` re-encrypts every message and report with key 2.
3. Only after it reports 0 left on key 1, remove key 1 from the list. Messages still on a removed key can never be read.

## Tests
- `npm test` runs `crypto.test.js`, `rate-limit.test.js` and `security.test.js` without a database.
- `chat-security-real.test.js` needs `TEST_DATABASE_URL` set to a local Postgres with migrations 001-010 applied.
  `groups-chat.test.js` raises the send limit for its burst tests via `CHAT_SEND_LIMIT`. Don't set that anywhere else.
