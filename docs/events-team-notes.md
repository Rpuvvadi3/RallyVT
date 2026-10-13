# Events: notes for other parts of the app

The Events, Campus Map, My Events, and Event Details screens live in `mobile/src/app/events/`.
They run on mock data in `mobile/src/lib/events/mock-data.ts` until the API exists.
These are the rules those screens assume, which other features need to follow.

## Create Event
- Hosts set an optional **cancel deadline** (`events.cancel_deadline`). If it's empty, guests can cancel until the event starts. It can't be later than `starts_at`.
- Hosts can set when people **stop being able to join** (`rsvp_deadline`). If it's empty, people can join until the event ends. After the deadline, the event still shows in Happening Now (so attendees can check in), but it says "RSVPs closed".
- Hosts can set a capacity, which can be left blank for unlimited spots.

## Event chat / Messages
- When an event ends, its chat **closes**. After that it's read-only: no new messages, no edits, no deletes.
- People who attended can still open the chat history from the event's details page. The button there says "View History" and is a placeholder for now.
- Hosts don't get notified when someone joins or cancels.

## RSVPs (backend)
- An RSVP is just yes or no: one row in `event_rsvps` means the person is going. There is no "maybe". **Interested = saved** (`event_saves`).
- Once an event has ended, its RSVP rows are **attendance history**. The API must not delete them, and the app has no way to.
- Only people who RSVP'd can check in ("I'm Here").
- Capacity and deadlines need to be checked on the server too, not just in the app.
- Cancelling after the cancel deadline: the process isn't decided yet. For now the app allows it, with a warning.

## Friends
- "Friends going" uses placeholder data. It needs a friends/connections table that doesn't exist yet.

## Navigation
- The bottom tab bar inside the events screens (`components/events/bottom-nav.tsx`) is temporary. It should be replaced by the app-wide tabs when the home page is built.
- Create Event, Messages, Profile, and Notifications show "coming soon" until those screens are merged in.
