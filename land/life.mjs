// The hours of the land's life, as facts.json declares them (`life`, and the close in `clock`): when the day starts,
// the work turns, the night turns, when the night ends, the weekend. Whoever plays the land's life (the launcher, the
// simulator) reads them here. Pure.

import { zoned, instantOf, addDays, minutesOf } from './clock.mjs';

const moment = ({ weekday, at }) => ({ weekday, minutes: minutesOf(at) });

/** The facts of the land's life, the hours as minutes after midnight. */
export function lifeOf(facts) {
  const l = facts.life;
  return {
    dayStarts: minutesOf(l.dayStartsAt), close: minutesOf(facts.clock.dayClosesAt), nightEnds: minutesOf(l.nightEndsAt), talkOpens: minutesOf(l.talkOpensAt),
    workTurns: l.workTurns, nightTurns: l.nightTurns, talkRounds: l.talkRounds, weekEndsOn: l.weekEndsOn,
    weekend: { leaves: moment(l.weekend.leaves), returns: moment(l.weekend.returns) },
    contractDelayMs: l.contractUsableAfterHours * 3600000,
  };
}

/** The day an instant belongs to: a day of the land runs from one morning to the next and bears its morning's date. */
export function landDay(facts, ms) {
  const z = zoned(ms, facts.clock.timezone);
  return z.minutes >= minutesOf(facts.life.dayStartsAt) ? z.date : addDays(z.date, -1);
}

/** The instant of an hour ("14:00", "02:00") of a land day: an hour earlier than the morning's is after midnight. */
export function instantIn(facts, day, hhmm) {
  const m = minutesOf(hhmm);
  return instantOf(m >= minutesOf(facts.life.dayStartsAt) ? day : addDays(day, 1), Math.floor(m / 60), m % 60, facts.clock.timezone);
}

/** Among the declared hours of a land day, the one in force at an instant: the last already struck, or null. */
export function turnAt(facts, day, hours, ms) {
  let found = null;
  for (const hhmm of hours) if (instantIn(facts, day, hhmm) <= ms) found = hhmm;
  return found;
}
