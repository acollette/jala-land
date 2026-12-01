// A team's program may ask for its team to be woken when something matters: it writes desk/wake.json ({ reason }),
// the launcher takes it off the desk at its tick, and the team's decider gets a short session of kind `wake` at once.
// A few a day at most (`wakes.perDay` a land day, `wakes.gapMinutes` apart), never while the team is paused, in a
// back-off or while its decider is away from the island; a wake asked while a session of the team runs waits for it
// to end. A wake refused is dropped, and the decider is told why at its next session. The counts and the wake that
// waits are in the launcher's notebook (state.launcher.wakes, by team). Pure steps over a state.

import { deciderOf, landDay } from '../../land/index.mjs';
import { notebook, tell } from './conversation.mjs';
import { parseWake, WAKE_FILE } from './desk-read.mjs';
import { wallClock } from './when.mjs';

const iso = (ms) => new Date(ms).toISOString();
const times = (n) => `${n} time${n === 1 ? '' : 's'}`;

/** A team's wakes at `now`: the land day they count for, how many started that day, when the last one started, the one waiting. */
function wakesOf(state, facts, teamId, now) {
  const wakes = (notebook(state).wakes ??= {}), w = wakes[teamId], day = landDay(facts, now);
  if (w?.day !== day) wakes[teamId] = { day, count: 0, last: w?.last ?? null, waiting: w?.waiting ?? null };
  return wakes[teamId];
}

/** A wake asked at `at` is dropped, and the decider is told why. */
const refuse = (state, facts, teamId, at, why) => tell(state, deciderOf(facts, teamId).id, 'wake', `The last wake your team's program asked for (${WAKE_FILE}, at ${wallClock(facts, Date.parse(at)).hour}) was dropped: ${why}.`);

/** The program left `text` in desk/wake.json, taken at `now`: the wake waits to start, unless it is not { reason } or another already waits. */
export function wakeAsked(state, { facts, now }, teamId, text) {
  const w = wakesOf(state, facts, teamId, now), reason = parseWake(text);
  if (!reason) return refuse(state, facts, teamId, iso(now), 'it must be { "reason": "<text>" }');
  if (w.waiting) return refuse(state, facts, teamId, iso(now), 'another wake was already waiting to start');
  w.waiting = { reason, at: iso(now) };
}

/**
 * The session a team's waiting wake calls for now, as a candidate of the tick ({ agent, kind, slot, wake }), or
 * null. A wake out of bounds is dropped here; one blocked only by a session of the team keeps waiting (tick.mjs).
 */
export function wakeStep(state, { facts, config, now }, teamId) {
  const w = wakesOf(state, facts, teamId, now), waiting = w.waiting;
  if (!waiting) return null;
  const team = state.teams[teamId], agent = deciderOf(facts, teamId).id, where = state.agents[agent].where, { perDay, gapMinutes } = config.wakes;
  const why = team.status === 'paused' ? 'the team was paused'
    : state.backoff ? 'every session was stopped for a while'
      : !(where.kind === 'at' && where.island === team.island) ? 'you were away from your island'
        : w.count >= perDay ? `your team had been woken ${times(perDay)} today already`
          : w.last !== null && now - Date.parse(w.last) < gapMinutes * 60000 ? `the last wake started less than ${gapMinutes} minutes before` : null;
  if (why) { w.waiting = null; refuse(state, facts, teamId, waiting.at, why); return null; }
  return { agent, kind: 'wake', slot: `wake@${w.day}#${w.count + 1}`, wake: waiting };
}

/** A wake's session was decided: it starts and counts (`given.ok`), or does not fit what is left of the day and is dropped. */
export function wakeTaken(state, { facts, now }, teamId, given) {
  const w = wakesOf(state, facts, teamId, now), waiting = w.waiting;
  w.waiting = null;
  if (given.ok) { w.count += 1; w.last = iso(now); } else refuse(state, facts, teamId, waiting.at, given.reason);
}
