// Shapes the events API will return. Field names follow server/db/migrations/002_events.sql
// (snake_case columns -> camelCase) plus a few joined/computed fields noted below.

export type EventCategory = 'sports' | 'study' | 'food' | 'social' | 'outdoors' | 'arts' | 'other';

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
  visibility: 'public' | 'invite_only';
  status: 'active' | 'cancelled';
  host: EventHost; // joined from profiles
  goingCount: number; // computed: count of event_rsvps rows
  checkedInCount: number; // computed: rsvps with checked_in_at set
  savedCount: number; // computed: count of event_saves rows (for the host)
  friendsGoing: Person[]; // computed for the current user (placeholder until friends exist)
  isGoing: boolean; // current user has an event_rsvps row
  myCheckedIn: boolean; // current user's checked_in_at is set
  isSaved: boolean; // current user has an event_saves row
};
