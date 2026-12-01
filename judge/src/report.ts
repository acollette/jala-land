/**
 * A team's part of judge.json (land/README.md): the figures, the 14 days of hourly values, the signer's last sends.
 * Pure.
 */
import { HOUR_MS } from './calendar.js';
import type { Kind, Point } from './benchmarks.js';
import type { JournalLine } from './flows.js';
import type { PositionRow } from './holdings.js';

export const SERIES_DAYS = 14;
export const SENDS = 20;

export interface Send { time: string; chain: string | null; to: string | null; label: string | null; hash: string | null; ok: boolean; reason: string | null }
export interface TeamReport {
  address: string | null; paused: boolean | null; valuedAt: string | null; value: number | null; funded: number | null;
  positions: PositionRow[];
  /** How many of the positions are valued by Zerion, not by the judge's own reading. */
  fromZerion: number;
  series: { at: string; value: number | null }[];
  benchmark: { kind: string; name: string | null };
  sends: Send[]; problems: string[];
}

/** One value an hour over the last 14 days, oldest first: the last reading of each hour. */
export function seriesOf(points: readonly Point[], now: number): { at: string; value: number | null }[] {
  const byHour = new Map<number, Point>();
  for (const p of points) if (p.at > now - SERIES_DAYS * 24 * HOUR_MS) byHour.set(Math.floor(p.at / HOUR_MS), p);
  return [...byHour.values()].map((p) => ({ at: new Date(p.at).toISOString(), value: p.value }));
}

/** The journal's sends and withdrawals, newest first. `chainOf`: a chain id's name in the land. */
export function sendsOf(lines: readonly JournalLine[], labels: Readonly<Record<string, string>>, chainOf: (id: number) => string | null): Send[] {
  return lines.filter((l) => l.action === 'send' || l.action === 'withdraw').slice(-SENDS).reverse().map((l) => ({
    time: new Date(l.at * 1000).toISOString(),
    chain: l.call ? chainOf(l.call.chainId) : null,
    to: l.call?.to ?? null,
    label: l.call ? labels[`${l.call.chainId}:${l.call.to.toLowerCase()}`] ?? null : null,
    hash: l.hash ?? null,
    ok: l.verdict === 'sent',
    reason: l.reason ?? null,
  }));
}

export const emptyReport = (kind: string, k: Kind | null, problems: string[]): TeamReport => ({
  address: null, paused: null, valuedAt: null, value: null, funded: null, positions: [], fromZerion: 0, series: [],
  benchmark: { kind, name: k?.name ?? null }, sends: [], problems,
});
