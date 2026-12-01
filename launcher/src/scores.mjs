// The team's own figures from the judge, told at the top of every session that works on its book: what judge.json
// says of its wallet (land/README.md, "judge.json"), what verdicts.jsonl says of its days, and its whole record so
// far, so that a session sees how the team's past decisions turned out. An unknown figure (no file, no team, not a
// number) is written "–", never 0. Pure: the files' content is given.

import { verdictOf, periodsOf } from '../../land/index.mjs';
import { usd } from './allowance.mjs';
import { wallClock } from './when.mjs';

const UNKNOWN = '–';
const known = (v, words) => (v === null ? UNKNOWN : words(v));
const figure = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** A return, a fraction, in words: 0.0042 is "+0.42 %". */
const pct = (x) => `${x < 0 ? '−' : '+'}${Math.abs(x * 100).toFixed(Math.abs(x * 100) < 0.1 ? 3 : 2)} %`;

/** What judge.json (parsed, or null) says of a team: { value, funded, valuedAt }, each null when unknown. */
export function judgeOf(judge, teamId) {
  const t = judge?.teams?.[teamId], at = typeof t?.valuedAt === 'string' && !Number.isNaN(Date.parse(t.valuedAt)) ? t.valuedAt : null;
  return { value: figure(t?.value), funded: figure(t?.funded), valuedAt: at };
}

/** The latest day before `day` the judge wrote a line of, or null. */
const dayBefore = (lines, teamId, day) => lines.reduce((last, l) => (l?.team === teamId && typeof l.day === 'string' && l.day < day && (last === null || l.day > last) ? l.day : last), null);

/** How many days the record looks back over for its recent stretch. */
const RECENT_DAYS = 7;
/** Returns one after the other, compounded: 1 % then 1 % is +2.01 %. */
const compounded = (returns) => returns.reduce((acc, r) => acc * (1 + r), 1) - 1;
const beaten = (periods) => periods.filter((p) => p.verdict === 'positive').length;

/** The deepest fall of a wallet's value from a high before it, over judge.json's hourly series, as a fraction; null with no two values. */
export function deepestFall(series) {
  const values = (Array.isArray(series) ? series : []).map((p) => figure(p?.value)).filter((v) => v !== null && v > 0);
  if (values.length < 2) return null;
  let high = values[0], fall = 0;
  for (const v of values) { high = Math.max(high, v); fall = Math.max(fall, (high - v) / high); }
  return fall;
}

/**
 * The team's record: the days and weeks the judge gave a verdict, how many beat the benchmark, the return against the
 * benchmark's over the last RECENT_DAYS judged days and since the first, and the deepest fall of the wallet's value
 * in judge.json's series (the last 14 days). Only days closed before `day` count.
 */
export function recordLine({ judge, verdicts, teamId, day }) {
  const judged = (p) => p.verdict !== null && p.return !== null && p.benchmark !== null;
  const days = periodsOf(verdicts, teamId, 'day').filter((d) => d.date < day && judged(d)), weeks = periodsOf(verdicts, teamId, 'week').filter(judged);
  const fall = deepestFall(judge?.teams?.[teamId]?.series), falls = `The deepest fall of the wallet's value from a high, over the last 14 days: ${known(fall, (f) => (f === 0 ? 'none' : pct(-f)))}.`;
  if (!days.length) return `Your record: no day has been judged yet. ${falls}`;
  const stretch = (list) => `${pct(compounded(list.map((d) => d.return)))} against ${pct(compounded(list.map((d) => d.benchmark)))}`;
  return `Your record: ${days.length} day${days.length === 1 ? '' : 's'} judged, ${beaten(days)} beat the benchmark; over the last ${Math.min(RECENT_DAYS, days.length)} judged the team returned ${stretch(days.slice(-RECENT_DAYS))}, and since the first ${stretch(days)}. ${weeks.length} week${weeks.length === 1 ? '' : 's'} judged, ${beaten(weeks)} beaten. ${falls}`;
}

/**
 * Three lines: the team's wallet as the judge last valued it, its days (today's running figures, and the last day
 * before it the judge wrote of), and its record. `judge` is judge.json parsed (or null), `verdicts` the lines of
 * verdicts.jsonl.
 */
export function scoreLines(facts, { judge, verdicts, teamId, day }) {
  const j = judgeOf(judge, teamId), before = dayBefore(verdicts, teamId, day);
  const when = (iso) => { const { date, hour } = wallClock(facts, Date.parse(iso)); return `${date} ${hour}`; };
  const dayWords = (date) => { const v = verdictOf(verdicts, teamId, 'day', date); return `${date}, return ${known(v.return, pct)} against ${known(v.benchmark, pct)} for the benchmark, verdict ${v.verdict ?? UNKNOWN}`; };
  return [
    `The judge values your team's wallet at ${known(j.value, usd)}, of ${known(j.funded, usd)} the Patron put in (valued ${known(j.valuedAt, when)}).`,
    `Today so far: ${dayWords(day)}. The last day before: ${before ? dayWords(before) : UNKNOWN}.`,
    recordLine({ judge, verdicts, teamId, day }),
  ].join('\n');
}
