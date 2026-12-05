// Server-side checks for POST /events. The mobile form checks the same rules, but the server never trusts it.
const { validateBringItems } = require('./bring');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CATEGORIES = ['sports', 'study', 'food', 'social', 'outdoors', 'arts', 'other'];
const VISIBILITIES = ['public', 'invite_only'];
const REMINDER_CHOICES = ['1h', '1d', 'both']; // 1 hour before, 1 day before, or both
const TAG_RE = /^[a-z0-9-]{1,30}$/;
const VT_EMAIL_RE = /^[a-z0-9._-]+@vt\.edu$/;

// The contiguous United States. Only a sanity bound: locations come from Google Places search or the campus quick-picks
// (both of which hand the app real coordinates), so this just rejects nonsense such as 0,0 or another continent.
const BOUNDS = { minLat: 24, maxLat: 50, minLon: -125, maxLon: -66 };
const TWO_HOURS_MS = 2 * 60 * 60 * 1000;

const TITLE_MAX = 60;
const DESCRIPTION_MAX = 1000;
const LOCATION_NAME_MAX = 100;
const LOCATION_DETAILS_MAX = 200;
const CAPACITY_MAX = 500;
const MAX_TAGS = 10;
const MAX_INVITES = 50;
const MAX_DURATION_MS = 24 * 60 * 60 * 1000;
const CLOCK_SKEW_MS = 5 * 60 * 1000;
const MAX_AHEAD_MS = 366 * 24 * 60 * 60 * 1000;

function text(value) {
  return typeof value === 'string' ? value.trim() : null;
}

function parseDate(value) {
  if (typeof value !== 'string') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

// "alex" and "Alex@VT.edu" both become "alex@vt.edu"; anything else is rejected by VT_EMAIL_RE
function normalizeInvite(raw) {
  const value = String(raw).trim().toLowerCase();
  return value.includes('@') ? value : `${value}@vt.edu`;
}

// "Already started" is checked separately (see startIsPast) so the route can first recognize a retry of an
// event that was already saved; a retry that arrives after the start time must still get its 200.
function startIsPast(startsAt, now = new Date()) {
  return startsAt.getTime() < now.getTime() - CLOCK_SKEW_MS;
}

// Returns { errors, value }. `errors` maps field name -> message; `value` is only meaningful when errors is empty.
function validateEvent(body, now = new Date()) {
  const b = body && typeof body === 'object' ? body : {};
  const errors = {};

  const id = typeof b.id === 'string' && UUID_RE.test(b.id) ? b.id.toLowerCase() : null;
  if (!id) errors.id = 'A valid request id is required.';

  const title = text(b.title);
  if (!title) errors.title = 'Add a title.';
  else if (title.length > TITLE_MAX) errors.title = `Title must be ${TITLE_MAX} characters or fewer.`;

  let description = null;
  if (b.description != null && b.description !== '') {
    description = text(b.description);
    if (description === null) errors.description = 'Description must be text.';
    else if (description.length > DESCRIPTION_MAX) {
      errors.description = `Description must be ${DESCRIPTION_MAX} characters or fewer.`;
    }
  }

  if (!CATEGORIES.includes(b.category)) errors.category = 'Pick a category.';

  let tags = [];
  if (b.tags != null) {
    if (!Array.isArray(b.tags) || b.tags.length > MAX_TAGS || !b.tags.every((t) => typeof t === 'string' && TAG_RE.test(t))) {
      errors.tags = 'Tags are invalid.';
    } else {
      tags = [...new Set(b.tags)];
    }
  }

  // Recommended to Bring: left out = not provided (an edit keeps the saved list; a new event gets none)
  const bring = validateBringItems(b.bringItems);
  if (bring.error) errors.bringItems = bring.error;

  const startsAt = parseDate(b.startsAt);
  const endsAt = b.endsAt == null ? null : parseDate(b.endsAt);
  if (!startsAt) {
    errors.startsAt = 'Choose a start date and time.';
  } else if (startsAt.getTime() > now.getTime() + MAX_AHEAD_MS) {
    errors.startsAt = 'The start time is too far in the future.';
  }
  if (b.endsAt != null && !endsAt) {
    errors.endsAt = 'Choose a valid end time.';
  } else if (startsAt && endsAt) {
    if (endsAt.getTime() <= startsAt.getTime()) errors.endsAt = 'The end time must be after the start time.';
    else if (endsAt.getTime() - startsAt.getTime() > MAX_DURATION_MS) errors.endsAt = 'Events can last at most 24 hours.';
  }

  // Optional sign-up and cancellation deadlines. null means the defaults: RSVPs stay open until the event ends and
  // guests can cancel until it starts. The DB also enforces cancel_deadline <= starts_at.
  const deadlinesProvided = 'rsvpDeadline' in b || 'cancelDeadline' in b;
  const rsvpDeadline = b.rsvpDeadline == null ? null : parseDate(b.rsvpDeadline);
  const cancelDeadline = b.cancelDeadline == null ? null : parseDate(b.cancelDeadline);
  if (b.rsvpDeadline != null && !rsvpDeadline) {
    errors.rsvpDeadline = 'Choose a valid RSVP deadline.';
  } else if (rsvpDeadline && startsAt) {
    const eventEnd = endsAt || new Date(startsAt.getTime() + TWO_HOURS_MS); // same end rule the join/RSVP route uses
    if (rsvpDeadline.getTime() > eventEnd.getTime()) errors.rsvpDeadline = 'RSVPs must close before the event ends.';
  }
  if (b.cancelDeadline != null && !cancelDeadline) {
    errors.cancelDeadline = 'Choose a valid cancellation deadline.';
  } else if (cancelDeadline && startsAt && cancelDeadline.getTime() > startsAt.getTime()) {
    errors.cancelDeadline = 'The cancellation deadline must be before the event starts.';
  }

  const locationName = text(b.locationName);
  if (!locationName) errors.location = 'Pick a location.';
  else if (locationName.length > LOCATION_NAME_MAX) errors.location = 'Location name is too long.';

  const latitude = b.latitude;
  const longitude = b.longitude;
  if (
    typeof latitude !== 'number' || typeof longitude !== 'number' ||
    !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
    latitude < BOUNDS.minLat || latitude > BOUNDS.maxLat ||
    longitude < BOUNDS.minLon || longitude > BOUNDS.maxLon
  ) {
    errors.location = 'Pick a location with valid coordinates.';
  }

  let locationDetails = null;
  if (b.locationDetails != null && b.locationDetails !== '') {
    locationDetails = text(b.locationDetails);
    if (locationDetails === null) errors.locationDetails = 'Meeting spot must be text.';
    else if (locationDetails.length > LOCATION_DETAILS_MAX) {
      errors.locationDetails = `Meeting spot must be ${LOCATION_DETAILS_MAX} characters or fewer.`;
    }
  }

  let capacity = null;
  if (b.capacity != null) {
    if (!Number.isInteger(b.capacity) || b.capacity < 1 || b.capacity > CAPACITY_MAX) {
      errors.capacity = `Capacity must be a whole number from 1 to ${CAPACITY_MAX}, or unlimited.`;
    } else {
      capacity = b.capacity;
    }
  }

  // The host's waitlist and reminder choices. Left out = undefined: a new event gets the defaults (waitlist on, 1 hour
  // before), and an edit keeps what was saved.
  let waitlistEnabled;
  if (b.waitlistEnabled !== undefined) {
    if (typeof b.waitlistEnabled !== 'boolean') errors.waitlistEnabled = 'Choose whether to use a waitlist.';
    else waitlistEnabled = b.waitlistEnabled;
  }
  let reminders;
  if (b.reminders !== undefined) {
    if (!REMINDER_CHOICES.includes(b.reminders)) errors.reminders = 'Choose when reminders go out.';
    else reminders = b.reminders;
  }

  const visibility = b.visibility;
  if (!VISIBILITIES.includes(visibility)) errors.visibility = 'Choose public or invite-only.';

  let invites = [];
  const rawInvites = b.invites == null ? [] : b.invites;
  if (!Array.isArray(rawInvites) || rawInvites.length > MAX_INVITES) {
    errors.invites = `You can invite up to ${MAX_INVITES} people.`;
  } else {
    invites = [...new Set(rawInvites.map((item) => (typeof item === 'string' ? normalizeInvite(item) : '')))];
    if (!invites.every((email) => VT_EMAIL_RE.test(email))) {
      errors.invites = 'Invitees must be @vt.edu emails or PIDs.';
    } else if (visibility === 'public' && invites.length > 0) {
      errors.invites = 'Public events do not have an invite list.';
    } else if (visibility === 'invite_only' && invites.length === 0) {
      errors.invites = 'Invite at least one person for an invite-only event.';
    }
  }

  return {
    errors,
    value: {
      id,
      title,
      description,
      category: b.category,
      tags,
      bringItems: bring.items,
      startsAt,
      endsAt,
      rsvpDeadline,
      cancelDeadline,
      deadlinesProvided,
      locationName,
      locationDetails,
      latitude,
      longitude,
      capacity,
      waitlistEnabled,
      reminders,
      visibility,
      invites,
    },
  };
}

module.exports = { validateEvent, startIsPast, normalizeInvite, BOUNDS, REMINDER_CHOICES };
