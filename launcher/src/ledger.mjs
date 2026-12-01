// The ledger: one JSON line for every session that was started, with what it was and what it cost. It is the
// launcher's memory of what has been done (a turn is never run twice) and of what each team has spent today.

import { readFile, appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

/** The lines of the ledger; no file is an empty ledger, and a line that is not JSON is passed over. */
export async function readLedger(file) {
  let text;
  try { text = await readFile(file, 'utf8'); } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  return text.split('\n').flatMap((line) => { try { return line.trim() ? [JSON.parse(line)] : []; } catch { return []; } });
}

export async function appendLedger(file, entry) {
  await mkdir(path.dirname(file), { recursive: true });
  await appendFile(file, `${JSON.stringify(entry)}\n`, 'utf8');
}

/** Why a session did not end by itself, or null: what the stream said, else what the launcher did to it. */
export const stopOf = (outcome) => outcome.summary.stop ?? (outcome.spawnError ? 'spawn' : outcome.timedOut ? 'limit' : outcome.stopped ? 'stopped' : null);

/** The ledger's line for a session (`spec`, as the tick decided it) that ended at `at` with `outcome`. Pure. */
export function entryOf(spec, outcome, at) {
  const r = outcome.summary.result, stop = stopOf(outcome);
  return {
    time: new Date(at).toISOString(), day: spec.day, team: spec.team, agent: spec.agent, kind: spec.kind, slot: spec.slot,
    model: spec.grant.model, effort: spec.grant.effort, capUsd: spec.grant.capUsd, bought: spec.grant.bought ?? false, sessionId: spec.sessionId,
    subtype: r?.subtype ?? null, isError: r ? r.isError : null, stop, exitCode: outcome.exitCode,
    numTurns: r?.numTurns ?? null, durationMs: r?.durationMs ?? null, costUsd: r?.costUsd ?? null,
    inputTokens: r?.inputTokens ?? null, outputTokens: r?.outputTokens ?? null, cacheReadTokens: r?.cacheReadTokens ?? null, cacheCreationTokens: r?.cacheCreationTokens ?? null,
    modelUsage: r?.modelUsage ?? null, messages: outcome.summary.messages, toolUses: outcome.summary.toolUses,
  };
}

/** A session ended well when its stream closed with a result that is not an error. */
export const endedWell = (entry) => entry.isError === false && entry.stop === null;

/**
 * What a session counts for against the day's allowance: its cost, or, when the cost is unknown (it was ended
 * before its result), its whole cap: an unknown cost is not zero.
 */
export const countedUsd = (entry) => entry.costUsd ?? entry.capUsd;

/** The ledger as the tick reads it. Pure. */
export function readingOf(entries) {
  const done = new Set(entries.map((e) => `${e.slot}|${e.agent}`));
  return {
    /** Was this turn already given to this agent? */
    done: (slot, agent) => done.has(`${slot}|${agent}`),
    /** What a team's sessions of a land day count for, in dollars; a session it bought with its coins is beyond the allowance. */
    spent: (team, day) => entries.reduce((sum, e) => (e.team === team && e.day === day && !e.bought ? sum + countedUsd(e) : sum), 0),
  };
}
