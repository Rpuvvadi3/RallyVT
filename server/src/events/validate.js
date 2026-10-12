// Server-side checks for POST /events. The mobile form checks the same rules, but the server never trusts it.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CATEGORIES = ['sports', 'study', 'food', 'social', 'outdoors', 'arts', 'other'];
const VISIBILITIES = ['public', 'invite_only'];
const TAG_RE = /^[a-z0-9-]{1,30}$/;
const VT_EMAIL_RE = /^[a-z0-9._-]+@vt\.edu$/;

// Blacksburg area (town, campus, nearby trails). Only a sanity bound: the app picks from a fixed location list.
const BOUNDS = { minLat: 37.17, maxLat: 37.3, minLon: -80.5, maxLon: -80.36 };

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
    errors.location = 'Pick one of the supported Blacksburg locations.';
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
      startsAt,
      endsAt,
      locationName,
      locationDetails,
      latitude,
      longitude,
      capacity,
      visibility,
      invites,
    },
  };
}

module.exports = { validateEvent, startIsPast, normalizeInvite, BOUNDS };
