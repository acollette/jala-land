// The land's clock, as README.md states it: the land's time is the real time, unless the state gives an epoch, in
// which case it runs `speed` times faster from that epoch. Pure.

/** The land's time (ms) at a real instant. */
export function landTime(clock, realMs) {
  if (!clock?.epoch) return realMs;
  return Date.parse(clock.epoch.land) + (realMs - Date.parse(clock.epoch.real)) * (clock.speed ?? 1);
}

const formats = new Map();
const formatFor = (tz) => {
  if (!formats.has(tz)) formats.set(tz, new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' }));
  return formats.get(tz);
};
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** An instant as the wall clock of a time zone shows it. `weekday` is 0 for Monday; `date` is YYYY-MM-DD. */
export function zoned(ms, tz) {
  const p = {};
  for (const part of formatFor(tz).formatToParts(new Date(ms))) p[part.type] = part.value;
  const hour = Number(p.hour) % 24, minute = Number(p.minute);
  return { hour, minute, weekday: WEEKDAYS.indexOf(p.weekday), date: `${p.year}-${p.month}-${p.day}`, minutes: hour * 60 + minute };
}
/** The instant at which the wall clock of a time zone shows a date and a time. */
export function instantOf(date, hour, minute, tz) {
  const wanted = Date.parse(`${date}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00Z`);
  let guess = wanted;
  for (let k = 0; k < 3; k++) {
    const z = zoned(guess, tz);
    guess += wanted - Date.parse(`${z.date}T${String(z.hour).padStart(2, '0')}:${String(z.minute).padStart(2, '0')}:00Z`);
  }
  return guess;
}
/** The date `days` after a YYYY-MM-DD date. */
export const addDays = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
/** 0 for Monday. */
export const weekdayOf = (date) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
export const mondayOf = (date) => addDays(date, -weekdayOf(date));
/** "18:00" as minutes after midnight. */
export const minutesOf = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
