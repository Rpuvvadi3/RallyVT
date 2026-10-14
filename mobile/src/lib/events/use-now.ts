import { useEffect, useState } from 'react';

// Current time that refreshes on an interval, so "happening now" / "ended" labels update while
// a screen stays open. (Reading Date.now() directly during render isn't allowed by the React rules.)
export function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
