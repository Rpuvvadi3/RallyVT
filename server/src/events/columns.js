// Columns sent back from POST /events (skips the generated PostGIS "location" column). Shared by creating one event (routes.js)
// and creating a repeating series (series.js) so both answer in the same shape.
const EVENT_COLUMNS = `id, host_id, title, description, category, tags, bring_items, starts_at, ends_at, rsvp_deadline, cancel_deadline,
  location_name, location_details, latitude, longitude, capacity, waitlist_enabled, reminders, visibility, status, created_at,
  series_id, series_index`;

module.exports = { EVENT_COLUMNS };
