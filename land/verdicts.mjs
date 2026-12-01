// The judge's word on a day or a week, as it will write it in verdicts.jsonl: one JSON object per line,
// { team, day: "YYYY-MM-DD", return, benchmark, verdict } for a day and { team, week: <its Monday>, ... } for a week,
// the last line for a team and a period being the one that holds. Until the judge writes, nothing is known. Pure.

const VERDICTS = ['positive', 'negative'];
const figure = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
export const UNKNOWN = Object.freeze({ return: null, benchmark: null, verdict: null });

/** What the judge last said of a team's `period` (`day` or `week`) of that date: { return, benchmark, verdict }, each null when unknown. */
export function verdictOf(lines, team, period, date) {
  const line = lines.findLast((l) => l && l.team === team && l[period] === date);
  if (!line) return UNKNOWN;
  return { return: figure(line.return), benchmark: figure(line.benchmark), verdict: VERDICTS.includes(line.verdict) ? line.verdict : null };
}
