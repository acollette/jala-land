// The team's own figures from the judge, told at the top of every session that works on its book: what judge.json
// says of its wallet (land/README.md, "judge.json") and what verdicts.jsonl says of its days. An unknown figure (no
// file, no team, not a number) is written "–", never 0. Pure: the files' content is given.

import { verdictOf } from '../../land/index.mjs';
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

/**
 * Two lines: the team's wallet as the judge last valued it, and its days (today's running figures, and the last day
 * before it the judge wrote of). `judge` is judge.json parsed (or null), `verdicts` the lines of verdicts.jsonl.
 */
export function scoreLines(facts, { judge, verdicts, teamId, day }) {
  const j = judgeOf(judge, teamId), before = dayBefore(verdicts, teamId, day);
  const when = (iso) => { const { date, hour } = wallClock(facts, Date.parse(iso)); return `${date} ${hour}`; };
  const dayWords = (date) => { const v = verdictOf(verdicts, teamId, 'day', date); return `${date}, return ${known(v.return, pct)} against ${known(v.benchmark, pct)} for the benchmark, verdict ${v.verdict ?? UNKNOWN}`; };
  return [
    `The judge values your team's wallet at ${known(j.value, usd)}, of ${known(j.funded, usd)} the king put in (valued ${known(j.valuedAt, when)}).`,
    `Today so far: ${dayWords(day)}. The last day before: ${before ? dayWords(before) : UNKNOWN}.`,
  ].join('\n');
}
