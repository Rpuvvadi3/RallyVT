// Shapes the events API will return. Field names follow server/db/migrations/002_events.sql
// (snake_case columns -> camelCase) plus a few joined/computed fields noted below.

// When reminders go out: 1 hour before, 1 day before, or both (events.reminders)
export type ReminderChoice = '1h' | '1d' | 'both';

export type EventCategory ='sports' | 'study' | 'food' | 'social' | 'outdoors' | 'arts' | 'other';

export type EventHost = {
  id: string;
  fullName: string; // profiles.full_name
  year: string | null; // profiles.year
  major: string | null; // profiles.major
  photoUrl: string | null; // profiles.photo_url
  hostedCount: number; // computed: count of events where host_id = id
};

export type Person = {
  id: string;
  fullName: string;
  photoUrl: string | null;
  year?: string | null;
  major?: string | null;
};

export type RallyEvent = {
  id: string;
  title: string;
  description: string | null;
  category: EventCategory;
  tags: string[];
  seriesId: string | null; // set when this is one date of a repeating event
  seriesIndex: number | null; // which date of that series it is (0 = the first)
  seriesFrequency: 'daily' | 'weekly' | 'monthly' | null; // how the series repeats (null for an ordinary event)
  bringItems: string[]; // Recommended to Bring, as the host typed them (older events: read from their bring- tags by the server)
  coverImageUrl: string | null;
  startsAt: string; // ISO timestamp
  endsAt: string | null;
  rsvpDeadline: string | null; // null = can RSVP until starts_at
  cancelDeadline: string | null; // set by host; null = can cancel until starts_at
  locationName: string;
  locationDetails: string | null;
  latitude: number;
  longitude: number;
  capacity: number | null; // null = unlimited
  waitlistEnabled: boolean; // false = the host turned the waitlist off, so a full event is just full
  reminders: ReminderChoice; // when the host and everyone going are reminded
  visibility: 'public' | 'invite_only';
  status: 'active' | 'cancelled';
  host: EventHost; // joined from profiles
  goingCount: number; // computed: count of event_rsvps rows
  waitlistCount: number; // computed: people in line, including anyone holding a reserved spot
  heldCount: number; // computed: spots reserved for someone on the waitlist (taken for everyone else)
  waitlistPosition: number | null; // the current user's number in line, or null if they aren't in it
  waitlistOfferExpiresAt: string | null; // set while a spot is reserved for the current user
  savedCount: number; // computed: count of event_saves rows (for the host)
  friendsGoing: Person[]; // computed for the current user (placeholder until friends exist)
  isGoing: boolean; // current user has an event_rsvps row
  isSaved: boolean; // current user has an event_saves row
  isInvited: boolean; // current user has an event_invites row (invite-only events)
  invitedCount: number; // computed: event_invites rows (shown to the host)
  isHost: boolean; // the logged-in user is hosting this event
};
