/**
 * What the judge keeps between readings, in its own folder (~/.jala-land-owner/judge/state.json), written whole and
 * atomically: per team the hourly readings of the last 15 days, every flow of the owner found, how far each chain's
 * logs were searched and the v4 NFTs found there; the last day whose verdict was written; and when it first ran, the
 * start of its watch unless the configuration sets one.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Point } from './benchmarks.js';
import { HOUR_MS } from './calendar.js';
import type { Flow, Native } from './flows.js';

/** A reading as kept: the figures the periods need, and each chain's gas coin for the next native inflow. */
export interface Kept extends Point { native: Record<string, Native> }

export interface TeamState {
  address: string;
  points: Kept[];
  flows: Flow[];
  /** By chain: the last block whose logs were searched. */
  scanned: Record<string, number>;
  /** By chain: the v4 position NFTs ever sent to the wallet. */
  v4: Record<string, string[]>;
  /** Whether the 75 % pause was asked since the value last stood above the line (pause.ts). */
  asked: boolean;
}

export interface State { version: 1; startedAt: string | null; lastClosed: string | null; teams: Record<string, TeamState> }

/** Fifteen days: the 14 of the series, and a week's start a week and a day back. */
export const KEEP_MS = 15 * 24 * HOUR_MS;

export const freshTeam = (address: string): TeamState => ({ address, points: [], flows: [], scanned: {}, v4: {}, asked: false });

export async function readState(path: string): Promise<State> {
  try {
    const s = JSON.parse(await readFile(path, 'utf8')) as State;
    if (s.version !== 1) throw new Error(`${path} is of version ${String(s.version)}`);
    return s;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, startedAt: null, lastClosed: null, teams: {} };
    throw e;
  }
}

let writes = 0;
export async function writeState(path: string, s: State): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const tmp = `${path}.${process.pid}.${++writes}.tmp`;
  await writeFile(tmp, `${JSON.stringify(s)}\n`, { encoding: 'utf8', mode: 0o600 });
  await rename(tmp, path);
}

/** The readings of the last KEEP_MS, oldest first. Pure. */
export const prune = (points: readonly Kept[], now: number): Kept[] => points.filter((p) => p.at > now - KEEP_MS).sort((a, b) => a.at - b.at);
