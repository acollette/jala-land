/**
 * The judge's days, in the land's time zone (land/README.md, verdicts.jsonl): the day of date D runs from the close of
 * D−1 (excluded) to the close of D (included); a week is named by its Monday and closes with the day `weekEndsOn`.
 * Pure: the land's own clock does the time-zone arithmetic.
 */
import { addDays, instantOf, minutesOf, mondayOf, weekdayOf, zoned } from '../../land/index.mjs';
import type { Clock } from './config.js';

export const HOUR_MS = 3_600_000;
export { addDays, mondayOf };

export function closeOf(c: Clock, date: string): number {
  const m = minutesOf(c.dayClosesAt);
  return instantOf(date, Math.floor(m / 60), m % 60, c.timezone);
}

/** The date of the day an instant belongs to. */
export function dayOf(c: Clock, ms: number): string {
  const d = zoned(ms, c.timezone).date;
  return ms > closeOf(c, d) ? addDays(d, 1) : d;
}

/** The last day closed at an instant (a day closes at its close, included). */
export function lastClosed(c: Clock, ms: number): string {
  const d = dayOf(c, ms);
  return ms >= closeOf(c, d) ? d : addDays(d, -1);
}

export const endsWeek = (c: Clock, date: string): boolean => weekdayOf(date) === c.weekEndsOn;

/** When the judge reads next: the next whole hour, or the next close if it comes first. */
export function nextRead(c: Clock, ms: number): number {
  const hour = (Math.floor(ms / HOUR_MS) + 1) * HOUR_MS;
  const today = closeOf(c, dayOf(c, ms)), close = today > ms ? today : closeOf(c, addDays(dayOf(c, ms), 1));
  return Math.min(hour, close);
}
