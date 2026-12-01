/**
 * A team's return and its benchmark's over a day or a week, from the hourly readings kept, and the verdict. The return
 * is the desks' own (frozen packages/nav returns.ts dayReturn): Modified Dietz with the owner's flows at their times,
 * chained at each flow over the readings in between. A day whose ends were not read has no figures. Pure.
 */
import { addDays, closeOf, HOUR_MS } from './calendar.js';
import type { Clock } from './config.js';
import type { Kind, Point } from './benchmarks.js';
import type { Flow } from './flows.js';
import { dayReturn } from './frozen.js';

/** How far from a close the reading that stands for it may be: the hourly reading on either side, the nearest first. */
export const BOUNDARY_MS = HOUR_MS;
/** How far back a week may begin when the close before it was not read. */
const WEEK_LOOKBACK_DAYS = 7;

export type Verdict = 'positive' | 'negative';
/** `startUsd`: the wallet's value at the period's start, the base the land's salary turns a return into dollars on. */
export interface Figures { return: number | null; benchmark: number | null; verdict: Verdict | null; startUsd: number | null; problems: string[] }
export interface History { points: readonly Point[]; flows: readonly Flow[]; kind: Kind | null }

const unknown = (why: string): Figures => ({ return: null, benchmark: null, verdict: null, startUsd: null, problems: [why] });

/** The valued reading nearest to an instant, within BOUNDARY_MS of it. */
export function pointAt(points: readonly Point[], ms: number): Point | null {
  let best: Point | null = null;
  for (const p of points) if (p.value !== null && Math.abs(p.at - ms) <= BOUNDARY_MS && (!best || Math.abs(p.at - ms) < Math.abs(best.at - ms))) best = p;
  return best;
}

/** Positive when the return beats the benchmark's; unknown when either is. */
export const verdictOf = (ret: number | null, bench: number | null): Verdict | null => (ret === null || bench === null ? null : ret > bench ? 'positive' : 'negative');

/** The figures between two valued readings. */
export function figures(h: History, start: Point, end: Point): Figures {
  const problems: string[] = [], inside = h.flows.filter((f) => f.at > start.at && f.at <= end.at);
  let ret: number | null = null;
  if (inside.some((f) => f.usd === null)) problems.push('a flow of the owner has no price');
  else {
    const path = h.points.flatMap((p) => (p.at > start.at && p.at < end.at && p.value !== null ? [{ tsMs: p.at, usd: p.value }] : []));
    const r = dayReturn({ openUsd: start.value!, closeUsd: end.value!, flows: inside.map((f) => ({ tsMs: f.at, amountUsd: f.usd! })), startMs: start.at, endMs: end.at, path });
    ret = r.ret;
    if (ret === null) problems.push(r.warning ?? 'no capital at work');
  }
  const bench = h.kind ? h.kind.growth(start, end) : null;
  if (bench === null) problems.push(h.kind ? `the benchmark, ${h.kind.name}, could not be computed` : 'the team\'s benchmark is of a kind the judge does not know');
  return { return: ret, benchmark: bench, verdict: verdictOf(ret, bench), startUsd: start.value, problems };
}

/** The day of `date`, from the close before to its close. */
export function dayFigures(h: History, c: Clock, date: string): Figures {
  const start = pointAt(h.points, closeOf(c, addDays(date, -1))), end = pointAt(h.points, closeOf(c, date));
  if (!start || !end) return unknown(`the wallet was not valued at the ${start ? 'close' : 'start'} of ${date}`);
  return figures(h, start, end);
}

/** The day of `date` so far: from the close before to the last reading. No verdict: the day is not over. */
export function runningFigures(h: History, c: Clock, date: string): Figures | null {
  const start = pointAt(h.points, closeOf(c, addDays(date, -1))), end = h.points.findLast((p) => p.value !== null);
  if (!start || !end || end.at <= start.at) return null;
  return { ...figures(h, start, end), verdict: null };
}

/**
 * The week that closes with the day `end`: from the close of the same weekday a week before, or, when that close was
 * not read, of the last day before it that was, to the close of `end`.
 */
export function weekFigures(h: History, c: Clock, end: string): Figures {
  const last = pointAt(h.points, closeOf(c, end));
  let first: Point | null = null;
  for (let back = 7; !first && back <= 7 + WEEK_LOOKBACK_DAYS; back++) first = pointAt(h.points, closeOf(c, addDays(end, -back)));
  if (!first || !last) return unknown(`the wallet was not valued at the ${first ? 'close' : 'start'} of the week ending ${end}`);
  return figures(h, first, last);
}
