// The judge's word on a day or a week, as it writes it in verdicts.jsonl: one JSON object per line,
// { team, day: "YYYY-MM-DD", return, benchmark, verdict, startUsd } for a day and { team, week: <its Monday>, ... } for
// a week, the last line for a team and a period being the one that holds. Until the judge writes, nothing is known.
// Pure.

const VERDICTS = ['positive', 'negative'];
const figure = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
export const UNKNOWN = Object.freeze({ return: null, benchmark: null, verdict: null });

/** What the judge last said of a team's `period` (`day` or `week`) of that date: { return, benchmark, verdict }, each null when unknown. */
export function verdictOf(lines, team, period, date) {
  const line = lines.findLast((l) => l && l.team === team && l[period] === date);
  if (!line) return UNKNOWN;
  return { return: figure(line.return), benchmark: figure(line.benchmark), verdict: VERDICTS.includes(line.verdict) ? line.verdict : null };
}

/**
 * Every `period` (`day` or `week`) of a team the judge wrote of, oldest first, each as its last line says it:
 * { date, return, benchmark, verdict, startUsd }, each figure null when unknown. `startUsd` is the wallet's value at
 * the period's start.
 */
export function periodsOf(lines, team, period) {
  const last = new Map();
  for (const l of lines) if (l && l.team === team && typeof l[period] === 'string') last.set(l[period], l);
  return [...last.keys()].sort().map((date) => ({ date, ...verdictOf(lines, team, period, date), startUsd: figure(last.get(date).startUsd) }));
}
