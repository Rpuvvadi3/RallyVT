# Events: notes for other parts of the app

The Events, Campus Map, My Events, and Event Details screens live in `mobile/src/app/events/`.
They run on mock data in `mobile/src/lib/events/mock-data.ts` until the API exists.
These are the rules those screens assume, which other features need to follow.

## Create Event
- **Create / Edit Event is a teammate's screen.** Every Create and Edit button in the events screens goes through `mobile/src/lib/events/host-actions.ts`. When your screen is merged, change the two functions there to open it (pass the event id for edit) and every button works.
- Please include: cancel event (sets `status = 'cancelled'`; people going still see it as cancelled), and no editing once an event has ended. Capacity can't go below the number of people already going.
- Hosts set an optional **cancel deadline** (`events.cancel_deadline`). If it's empty, guests can cancel until the event starts. It can't be later than `starts_at`.
- Hosts can set when people **stop being able to join** (`rsvp_deadline`). If it's empty, people can join until the event ends. After the deadline, the event still shows in Happening Now, but it says "RSVPs closed".
- Hosts can set a capacity, which can be left blank for unlimited spots.

## Invite-only events
- Set with `visibility = 'invite_only'`; who's invited lives in `event_invites`. Picking invitees belongs in the Create / Edit Event form.
- Invite-only events **never** appear in Events or on the map. Invitations show at the top of the invitee's My Events → Upcoming with Accept / Decline.
- Accepting = RSVPing (same capacity and deadline rules). Declining deletes the invite row; the host isn't notified.
- Only the host can share an invite-only event. Guests can't save or share it.
- After the event, it moves to History like any other event. In the app it's shown with a purple accent plus a lock + "Invite only" label.

## Event chat / Messages
- When an event ends, its chat **closes**. After that it's read-only: no new messages, no edits, no deletes.
- People who attended can still open the chat history from the event's details page. The button there says "View History" and is a placeholder for now.
- Hosts don't get notified when someone joins or cancels.

## RSVPs (backend)
- An RSVP is just yes or no: one row in `event_rsvps` means the person is going. There is no "maybe". **Interested = saved** (`event_saves`).
- Once an event has ended, its RSVP rows are **attendance history**. The API must not delete them, and the app has no way to.
- There is no check-in. RSVP = attendance: if you were going and the event happened, it counts as attended.
- Capacity and deadlines need to be checked on the server too, not just in the app.
- Cancelling after the cancel deadline: the process isn't decided yet. For now the app allows it, with a warning.

## Friends
- "Friends going" uses placeholder data. It needs a friends/connections table that doesn't exist yet.

## Navigation
- The bottom tab bar inside the events screens (`components/events/bottom-nav.tsx`) is temporary. It should be replaced by the app-wide tabs when the home page is built.
- Create Event, Messages, Profile, and Notifications show "coming soon" until those screens are merged in.
