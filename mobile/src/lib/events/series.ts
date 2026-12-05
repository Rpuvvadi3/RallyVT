// Repeating events in lists. Every date of a repeating event is a real event, so a list of "what's coming up" would show the same
// event over and over. These helpers keep ONE card per series (its next date) and list the other dates on request.
// Pure functions with no imports, so they can be unit tested; callers pass in the app's own "is it over?" / "is it live?" rules.
//
// Visibility needs nothing special here: the events the app is given are only the ones this person may see (the server decides),
// so a series never shows a date its viewer couldn't see, and an invite-only series stays invite-only.

export type SeriesFrequency = 'daily' | 'weekly' | 'monthly';

// What these helpers need from an event (RallyEvent has all of it)
export interface SeriesEvent {
  id: string;
  startsAt: string;
  status: 'active' | 'cancelled';
  seriesId: string | null;
  seriesIndex: number | null;
}

export function repeatLabel(frequency: SeriesFrequency | null | undefined): string | null {
  return frequency === 'daily' ? 'Repeats daily' : frequency === 'weekly' ? 'Repeats weekly' : frequency === 'monthly' ? 'Repeats monthly' : null;
}

const startOf = (e: Pick<SeriesEvent, 'startsAt'>) => new Date(e.startsAt).getTime();

// true when a comes before b: earlier start, then lower position in the series, then id (so the answer never depends on list order)
function comesFirst(a: SeriesEvent, b: SeriesEvent): boolean {
  const byStart = startOf(a) - startOf(b);
  if (byStart !== 0) return byStart < 0;
  const byIndex = (a.seriesIndex ?? 0) - (b.seriesIndex ?? 0);
  if (byIndex !== 0) return byIndex < 0;
  return a.id < b.id;
}

// One entry per series: the date that starts first. Ordinary events pass through untouched, and the order of what is kept is unchanged.
// Give it only what should be on offer (not cancelled, not over, matching the filters): the date it keeps is then the NEXT one that is.
export function collapseSeries<T extends SeriesEvent>(events: T[]): T[] {
  const first = new Map<string, T>();
  for (const e of events) {
    if (!e.seriesId) continue;
    const kept = first.get(e.seriesId);
    if (!kept || comesFirst(e, kept)) first.set(e.seriesId, e);
  }
  return events.filter((e) => !e.seriesId || first.get(e.seriesId) === e);
}

// The Browse feed's two lists (Happening Now, and everything else) from the events that passed the filters.
// A series is one entry in total: its ongoing date if one is going on, otherwise its next date. When "hide live" is on, ongoing dates
// are set aside first, so the series still shows its next date instead of disappearing.
export function collapseForFeed<T extends SeriesEvent>(candidates: T[], { hideLive, isLive }: { hideLive: boolean; isLive: (e: T) => boolean }) {
  const pool = hideLive ? candidates.filter((e) => !isLive(e)) : candidates;
  const kept = collapseSeries(pool);
  return { live: kept.filter((e) => isLive(e)), rest: kept.filter((e) => !isLive(e)) };
}

// Every date of a series that hasn't finished, in order: for the "all dates" list. Cancelled dates are included (so people can see
// what happened to them); isOver says which dates are finished. Returns [] for an ordinary event.
export function upcomingDates<T extends SeriesEvent>(events: T[], seriesId: string | null | undefined, isOver: (e: T) => boolean): T[] {
  if (!seriesId) return [];
  return events
    .filter((e) => e.seriesId === seriesId && !isOver(e))
    .sort((a, b) => (comesFirst(a, b) ? -1 : comesFirst(b, a) ? 1 : 0));
}

// How many OTHER dates of this event's series can still be joined (not cancelled, not over)
export function moreDatesCount<T extends SeriesEvent>(events: T[], event: T, isOver: (e: T) => boolean): number {
  if (!event.seriesId) return 0;
  return events.filter((e) => e.seriesId === event.seriesId && e.id !== event.id && e.status === 'active' && !isOver(e)).length;
}
