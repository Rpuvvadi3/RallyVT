# Notifications and waitlists: notes for the team

## Setup
Run `db/migrations/009_notifications_waitlist.sql` once on each database (`npm run db:run -- db/migrations/009_notifications_waitlist.sql`
from `server/`). It adds three tables, plus two columns on `events` (`waitlist_enabled`, default on, and `reminders`,
default `'1h'`), so existing events keep behaving as they do now. It's safe to run twice. **The events API needs these**,
so this code won't work on a database that hasn't been migrated: `GET /events` answers 503 until it has.

If you use Simran's `npm run db:snapshot -- --compare` check around this migration, expect it to report that `events` gained
those two columns. That's this migration working, not a problem. Every other existing table should still be identical.

## What goes in the notification center
Only event activity: waitlists, host updates, cancellations, and reminders. These stay out, to keep it uncluttered:
- **DMs and group chats** will be phone notifications only. Phone push isn't built yet.
- **Friend requests**, including Accept and Decline, are handled on the profile page.
- **"A friend joined an event"** was left out on purpose.

`createNotification` rejects those types as unknown, so please don't add them to `TYPES`.

## Sending a notification
Everything goes through `server/src/notifications/notify.js`. You don't need to touch the notification screen.

```js
const { createNotification, notifyUsers } = require('../notifications/notify');

// After your change has committed. Failures are logged, never thrown, so they can't break your request.
await createNotification(userId, {
  type: 'event_updated',
  title: eventTitle,                  // bold first line
  body: 'The host updated the time.', // second line
  eventId,                            // tapping the card opens this event
});

// Several people at once
await notifyUsers(userIds, { type: 'event_updated', title: eventTitle, body, eventId });
```

- **`groupKey`** keeps one card per user. A repeat send updates that card, moves it to the top, and marks it unread.
- **Inside your own transaction?** Pass your client as the last argument. Then the notification saves or fails with your
  change: `createNotification(id, {...}, client)`.
- **New type?** Add one line to `TYPES` in `notify.js` (which filter tab it's under, and which setting can mute it), and
  optionally a look in `LOOK` in `mobile/src/components/notifications/notification-card.tsx`. No migration needed.

## Which notifications exist
Reports, blocks and other security events are **not** notifications; they go to the security log. See `docs/security-team-notes.md`.

| Type | Sent when | Can be muted? |
|---|---|---|
| `waitlist_offer` | A spot is reserved for you | No |
| `waitlist_expired` | Your reserved spot ran out | No |
| `waitlist_closed` | RSVPs closed, or the host turned the waitlist off, while you were in line | No |
| `event_cancelled` | The host cancelled a rally you're going to or in line for | No |
| `event_updated` | The host edited a rally you're going to or in line for (not for changing only the waitlist or reminder settings) | Yes: `event_updates` |
| `event_reminder` | Before a rally you're going to or hosting, at the times the host picked (below) | Yes: `reminders` |

## Reminders
The host picks when reminders go out in Create Event: **1 hour before** (the default), **1 day before**, or **both**. The
host and everyone going get them.
- Guests see "Starts at 5:30 PM at McComas Hall." (1 hour before) or "Starts tomorrow at 5:30 PM at McComas Hall." (1 day
  before). The host sees "An event you are hosting begins in 1 hour." (or "in 1 day").
- Someone who RSVPs (or a host who creates the event) after that point is skipped, since they already know it's soon.
- If there's less time left than the reminder says, for example because the host moved the start closer, it gives the
  real time instead. A day-before reminder isn't sent at all with under 2 hours left; the hour-before one covers that.
- Happening Right Now events start immediately, so they get none.

## Inbox API (`server/src/notifications/routes.js`)
| Route | What it does |
|---|---|
| `GET /notifications` | Newest 100, plus `unreadCount` |
| `GET /notifications/unread-count` | For the dot on the bell |
| `POST /notifications/:id/read`, `POST /notifications/read-all` | Mark read |
| `DELETE /notifications/:id` | Dismiss a card |
| `GET` / `PUT /notifications/preferences` | `{ muted: [...] }`: which settings are off |

The app checks every 30 seconds while a screen is open.

## How the waitlist works
1. A full event offers **Join Waitlist**. People are numbered in the order they joined. Leaving moves everyone behind up.
2. When a spot opens (someone cancels their RSVP, or the host raises or removes the capacity), it's **reserved for the next
   person only** for 15 minutes, and they get a `waitlist_offer`. Raising capacity by 3 offers 3 people.
3. A reserved spot counts as taken for everyone else: nobody can RSVP into it, whatever `goingCount` looks like. Use
   `spotsLeft()` in the app rather than `capacity - goingCount`.
4. **Claim** makes them going, and the card changes to "Spot Claimed". **Pass**, or letting the time run out, sends it to
   the next person and removes the offer card. Someone who passes or runs out is out of the line, and can rejoin at the back.
5. An offer never outlasts RSVPs: it ends at the RSVP deadline (or the event's end) if that comes first. When RSVPs close,
   everyone still waiting is told and removed.
6. **The host can turn the waitlist off** in Create Event ("Use a waitlist when full", on by default, only shown when
   there's a capacity). Then a full event just shows **Event Full**, and `POST /events/:id/waitlist` answers 409 with
   code `no-waitlist`. Turning it off on an existing event tells everyone waiting and removes them. Someone already holding
   a reserved spot keeps it until they claim it or it runs out, since it was promised to them.

The rules are all in `settleWaitlist()` in `server/src/events/waitlist.js`. It runs inside the event's row lock on every
change to an event, and once a minute from `server/src/notifications/scheduler.js`, which also sends reminders.

## Tests
`server/test/waitlist-real.test.js` needs a local Postgres with the migrations applied, because it proves things like two
people racing for one spot. It wipes that database's data, and refuses to run on anything that isn't local. It takes the
same lock as the groups tests, so `npm test` can run them all against one database.

```
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:55432/rally_test npm test
```

Don't leave a dev server running against that same database while the tests run: its once-a-minute scheduler can send
reminders in the middle of a test.
