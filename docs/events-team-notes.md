# Events: notes for the team

The Events, Campus Map, My Events, History, and Event Details screens live in `mobile/src/app/events/`.
They load real data from the server (`GET /events` and friends, below). These are the rules they assume.

## Setup (everyone)
- `server/.env` needs `DATABASE_URL` **and** `JWT_SECRET` (see `server/.env.example`). Without `JWT_SECRET` the server won't start.
- Database: run the migrations once for the shared database (already done on Neon: 001, 002, 003, seed.sql).
- Demo events: `npm run db:run -- db/seed_events.sql` (from `server/`). Safe to re-run: it deletes and recreates only
  its own demo events (ids `e0000000-...`) with fresh times. Demo hosts/students use fake `demo.*@vt.edu` emails.
- To see your seeded data, **sign up with your own PID**. Sign up claims the seeded account for your email and keeps
  its id, so the RSVPs/saves/invites in the seed become yours. Verification codes print in the server terminal for now.
- Phone testing: the app finds the server at your laptop's IP automatically (`constants/colors.ts`), port 3000.

## Who the user is (one way everywhere)
- Log in returns a token. The app stores it (`lib/auth/session.ts`) and sends it on every request as
  `Authorization: Bearer <token>` via `authHeaders()` / `apiJson()` in `mobile/src/lib/api.ts`. **Use these for any new
  API call.**
- On the server, `requireAuth` (`server/src/auth/tokens.js`) checks the token and sets `req.userId`. Never take a user id
  from the request body or a header. `/events`, `/profiles`, and `/auth/me` all use it.
- The app opens to Events if you're logged in, otherwise to Sign up / Log in (`app/index.tsx`).

## Events API (`server/src/events/`)
| Route | What it does |
|---|---|
| `POST /events` (routes.js) | Create an event (Create Event screen) |
| `GET /events` (browse-routes.js) | Everything the user can see: upcoming public events, plus anything they host, are going to, saved, or were invited to (past included, for History) |
| `GET /events/recommended` (recommend-routes.js) | The "For You" row: up to 10 upcoming public rallies, best first, each with a reason (`{ recommendations: [{ event, reason: { type, text } }] }`). Optional `?lat=&lng=` (the user's location) adds a bonus for nearby rallies. Empty list = not enough to go on, hide the row. Scoring rules and weights are in `recommend.js`. |
| `GET /events/:id` | One event (invite-only ones only for the host, invitees, and people going) |
| `GET /events/:id/attendees` | Who's going |
| `POST /events/:id/rsvp` / `DELETE` | Join / cancel. Server checks: not your own event, not cancelled/ended, invite required for invite-only, RSVP deadline, capacity (row lock so two people can't take the last spot). Can't cancel after the event ended (attendance history). |
| `POST /events/:id/waitlist` / `DELETE` | Get in line for a full event / leave the line or pass on a reserved spot. See `docs/notifications-team-notes.md`. |
| `POST /events/:id/waitlist/claim` | Take the spot reserved for you |
| `POST /events/:id/save` / `DELETE` | Bookmark ("interested") |
| `POST /events/:id/invite/decline` | Decline an invite (removes it; the host isn't notified) |
| `PATCH /events/:id` | Host edits their event (same body as `POST /events`). Visibility and invites can't change; capacity can't go below the number going; a start time that didn't move may be past (live rallies can be edited); no edits once ended or cancelled. Returns `{ event, changes, notifiedCount }`. |
| `DELETE /events/:id` | Host deletes their event. It's kept as `status = 'cancelled'` so guests see "cancelled" instead of it vanishing. Returns `{ event, notifiedCount }`. |

Events come back in the app's `RallyEvent` shape (`mobile/src/lib/events/types.ts`), including `isHost`, `isGoing`,
`isSaved`, `isInvited`. `savedCount` and `invitedCount` are only filled in for the host.

## Create Event
- The + button and "Create a Rally" open the Create Event screen (`app/create-event.tsx`). All Create/Edit buttons go
  through `mobile/src/lib/events/host-actions.ts`.
- **Edit:** `/create-event?edit=<id>` is the same screen in edit mode (prefilled from the event; Save Changes calls
  `PATCH`). No drafts or "Happening Right Now" while editing, and visibility is shown locked.
- **Delete:** the trash button on the host's Event Details. An "are you sure?" popup says how many people signed up,
  then `DELETE` (store action `deleteEvent`).
- **Notifications for edit/delete:** `notifyParticipants()` in `server/src/notifications/notify.js` tells everyone going
  or on the waitlist. See `docs/notifications-team-notes.md`.
- **Not done yet:** the **cancel deadline** / **RSVP deadline** fields (the columns exist; the form doesn't set them yet).
- Cancel deadline (`events.cancel_deadline`): empty = guests can cancel until it starts; can't be after `starts_at`.
- RSVP deadline (`rsvp_deadline`): empty = people can join until it ends. After it, the event still shows in Happening
  Now with "RSVPs closed".

## Invite-only events
- `visibility = 'invite_only'`; who's invited is in `event_invites` (Create Event picks invitees by PID/email).
- They **never** appear in Events or on the map. Invitations show in My Events → Invites with Accept / Decline.
- Accepting = RSVPing (same capacity and deadline rules). Only the host can share it; guests can't save or share it.
- After the event it moves to History. Shown with a purple accent plus a lock + "Invite only" label.

## RSVPs
- An RSVP is yes or no: a row in `event_rsvps` = going. No "maybe". **Interested = saved** (`event_saves`).
- There is no check-in. RSVP = attendance: going to an event that happened = attended it.
- Cancelling after the host's cancel deadline: not decided yet. For now it's allowed with a warning.

## Event chat / Messages
- **Security:** message text is encrypted at rest, and there's blocking, reporting and a shared send limit. See `docs/security-team-notes.md` (needs `010_security.sql` and `CHAT_ENCRYPTION_KEYS`).
- Run `npm run db:run -- db/migrations/007_event_chat.sql` once (adds `event_messages` and `event_chat_reads`).
- Every event has one group chat (`server/src/chat/`, app: `app/events/chat/[id].tsx`, Messages tab: `app/events/messages.tsx`).
- **Who's in it:** the host + everyone with an RSVP. Cancelling an RSVP removes you. Invited-but-not-accepted can't see it.
  All rules are in `getChatAccess()` (`server/src/chat/access.js`).
- **Posting:** while the event is active and not over. After it ends or is cancelled the chat is read-only (attendees keep
  the history, since their RSVPs are kept).
- **Deleting:** you can delete your own messages; the host can delete any. It shows "Message deleted" for everyone.
- **Host edits/cancels** post a system line in the chat ("The host changed the time…") via `notifyParticipants()`.
- **Live updates:** Socket.IO on the same port as the API (`server/src/chat/socket.js`). Each device joins a room for its
  user, and new messages go to the chat's current members. Sending always goes through `POST /events/:id/messages`.
  Rooms live in memory, so this assumes one server instance. If the live connection is down, the chat screen polls.
- Hosts don't get notified when someone joins or cancels.

## Direct messages
- Run `npm run db:run -- db/migrations/008_direct_messages.sql` once (adds `dm_threads`, `dm_messages`, `dm_reads`).
- One-to-one chats between friends (`server/src/dms/routes.js`, app: `app/events/dm/[id].tsx` where `id` is the friend's
  user id, picker: `app/events/new-message.tsx`). They're mixed into the Messages tab with the rally chats, newest first.
- **Who can message:** accepted friends only. The thread row is created on the first message. Start one from a friend's
  profile (Message), the Friends list on your profile, or New message on the Messages tab.
- **Unfriending:** both people keep the history, but the conversation becomes read-only.
- **Deleting:** you can delete your own messages; they show "Message deleted" for both people.
- **Live updates:** the same socket as event chat, with `dm:message` / `dm:deleted` sent to both people.

## Not built yet
- Friends ("Marcus and Sarah are going"): needs a friends table; the API sends `friendsGoing: []` for now.
- Log out button (`clearSession()` exists in `lib/auth/session.ts`).
- Real verification emails (codes print in the server terminal).
- The events screens' bottom tab bar is temporary until the app-wide home page / tabs exist.
