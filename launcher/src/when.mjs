// An instant of the land's time as the launcher writes it for people: in its prompts, its notes, its log, its status. Pure.

import { zoned } from '../../land/index.mjs';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const pad = (n) => String(n).padStart(2, '0');

/** { weekday: "Tuesday", date: "2026-12-01", hour: "14:02" } on the land's wall clock. */
export function wallClock(facts, ms) {
  const z = zoned(ms, facts.clock.timezone);
  return { weekday: WEEKDAYS[z.weekday], date: z.date, hour: `${pad(z.hour)}:${pad(z.minute)}` };
}
