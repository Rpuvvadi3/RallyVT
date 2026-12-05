// Repeating events are many real events (one per date), so a list that shows "what's coming up" would show the same event over and over.
// nextPerSeries keeps ONE date of each series, the one that starts first, and every ordinary event as it is.
// The lists passed in are already limited to what the person may see and what is still coming (not cancelled, not over), so the
// date kept is always the next real one, and a series never reveals a date its viewer couldn't see.
// (The app does the same for the Browse feed: mobile/src/lib/events/series.ts.)

// events: shaped like toEvent's output ({ id, seriesId, seriesIndex, startsAt }). Order of the kept events is unchanged.
function nextPerSeries(events) {
  const best = new Map(); // seriesId -> the event to keep
  for (const e of events) {
    if (!e.seriesId) continue;
    const kept = best.get(e.seriesId);
    if (!kept || isEarlier(e, kept)) best.set(e.seriesId, e);
  }
  return events.filter((e) => !e.seriesId || best.get(e.seriesId) === e);
}

function isEarlier(a, b) {
  const byStart = new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime();
  if (byStart !== 0) return byStart < 0;
  if ((a.seriesIndex ?? 0) !== (b.seriesIndex ?? 0)) return (a.seriesIndex ?? 0) < (b.seriesIndex ?? 0);
  return String(a.id) < String(b.id);
}

module.exports = { nextPerSeries };
