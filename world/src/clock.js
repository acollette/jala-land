// The land's clock as the map reads it. The state gives a time zone, the hour the day closes, and how the land's
// time runs against the real one: a real land runs on the real clock, a simulated land on a fast one. Pure.

/** The land's time (ms since the epoch) at a real instant. With no epoch the land's time is the real time. */
export function landTime(clock, realMs) {
  if (!clock?.epoch) return realMs;
  return Date.parse(clock.epoch.land) + (realMs - Date.parse(clock.epoch.real)) * (clock.speed ?? 1);
}
const formats = new Map();
const formatFor = (tz) => {
  if (!formats.has(tz)) formats.set(tz, new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short' }));
  return formats.get(tz);
};
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** An instant as the wall clock of a time zone shows it. `weekday` is 0 for Monday; `date` is YYYY-MM-DD. */
export function zoned(ms, tz) {
  const p = {};
  for (const part of formatFor(tz).formatToParts(new Date(ms))) p[part.type] = part.value;
  const hour = Number(p.hour) % 24, minute = Number(p.minute);
  return { year: Number(p.year), month: Number(p.month), day: Number(p.day), hour, minute, weekday: WEEKDAYS.indexOf(p.weekday), date: `${p.year}-${p.month}-${p.day}`, hours: hour + minute / 60 + Number(p.second) / 3600 };
}
/** The hour the day closes, as a number of hours: "18:30" is 18.5. */
export const closeHours = (clock) => { const [h, m] = clock.dayClosesAt.split(':').map(Number); return h + m / 60; };

/**
 * The light at an hour of the land's day. `dark` goes from 0 (day) to 1 (night); `warm` is the glow of dusk and
 * dawn. Dusk begins when the day closes and lasts two hours; dawn runs from 05:30 to 07:30.
 */
export function sky(hours, close = 18) {
  const h = ((hours % 24) + 24) % 24, smooth = (t) => t * t * (3 - 2 * t), hump = (t) => Math.sin(Math.PI * Math.min(1, Math.max(0, t)));
  const duskEnd = close + 2, dawnStart = 5.5, dawnEnd = 7.5;
  if (h >= dawnStart && h < dawnEnd) { const t = (h - dawnStart) / (dawnEnd - dawnStart); return { phase: 'dawn', dark: 1 - smooth(t), warm: 0.7 * hump(t) }; }
  if (h >= dawnEnd && h < close) return { phase: 'day', dark: 0, warm: 0 };
  if (h >= close && h < duskEnd) { const t = (h - close) / 2; return { phase: 'dusk', dark: smooth(t), warm: hump(t * 1.15) }; }
  return { phase: 'night', dark: 1, warm: 0 };
}

/** "Mon 15:20", as the HUD and the panel write a moment of the land. */
export const clockLabel = (z) => `${WEEKDAYS[z.weekday]} ${String(z.hour).padStart(2, '0')}:${String(z.minute).padStart(2, '0')}`;
export const dayTimeLabel = (ms, tz) => clockLabel(zoned(ms, tz));
