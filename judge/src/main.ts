/**
 * The judge's command, run under the owner's account: `tsx src/main.ts run|once|status [--owner-dir <dir>] [--land <dir>]`.
 *   run     a reading now, then at every whole hour and at every close, until stopped
 *   once    one reading, written, and out
 *   status  what the last readings said, from judge.json and the state
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { brief } from './brief.js';
import { HOUR_MS, nextRead } from './calendar.js';
import { filesOf, placesFrom, type Places } from './config.js';
import { readFacts } from './land.js';
import { readState } from './state.js';
import { tick, type Done } from './tick.js';

const usd = (x: number | null): string => (x === null ? '–' : `$${x.toFixed(2)}`);
/** After the hour, a few seconds for the chains' head to pass it. */
const SETTLE_MS = 5_000;

function say(done: Done): void {
  const teams = Object.entries(done.teams).map(([id, t]) => `${id} ${usd(t.value)} of ${usd(t.funded)} put in${t.problems ? ` (${t.problems} problems)` : ''}`);
  console.log(`${new Date(done.at).toISOString()} ${teams.join('; ') || 'no team valued'}; ${done.lines} verdict lines`);
}

async function run(places: Places): Promise<void> {
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => process.exit(0));
  for (;;) {
    try { say(await tick({ places })); } catch (e) { console.error(`${new Date().toISOString()} no reading: ${brief(e)}`); }
    let next: number;
    try { next = nextRead(readFacts(places.landDir).clock, Date.now()); } catch { next = (Math.floor(Date.now() / HOUR_MS) + 1) * HOUR_MS; }
    await new Promise((r) => setTimeout(r, Math.max(1_000, next - Date.now() + SETTLE_MS)));
  }
}

async function status(places: Places): Promise<void> {
  const state = await readState(filesOf(places).state);
  console.log(`last day judged: ${state.lastClosed ?? 'none yet'}`);
  const doc = JSON.parse(await readFile(join(places.landDir, 'judge.json'), 'utf8').catch(() => '{}')) as { updatedAt?: string; teams?: Record<string, { address: string | null; paused: boolean | null; valuedAt: string | null; value: number | null; funded: number | null; problems: string[] }> };
  console.log(`judge.json written: ${doc.updatedAt ?? 'never'}`);
  for (const [id, t] of Object.entries(doc.teams ?? {})) {
    console.log(`${id}: ${t.address ?? 'no address'}, ${t.paused === null ? 'pause unknown' : t.paused ? 'paused' : 'working'}, ${usd(t.value)} of ${usd(t.funded)} put in, valued ${t.valuedAt ?? 'never'}`);
    for (const p of t.problems) console.log(`  ${p}`);
  }
}

try {
  const { places, rest } = placesFrom(process.argv.slice(2));
  const [command, ...extra] = rest;
  if (extra.length || !['run', 'once', 'status'].includes(command ?? '')) throw new Error('usage: main.ts run|once|status [--owner-dir <dir>] [--land <dir>]');
  if (command === 'run') await run(places);
  else if (command === 'once') say(await tick({ places }));
  else await status(places);
} catch (e) {
  console.error(`the judge stopped: ${brief(e)}`);
  process.exit(1);
}
