// The Patron calls a team to work now (the order `team.call`, given on the map): one more work turn, each agent of the
// roster in its order, as a turn of the schedule is (the same prompt, the same question to a teammate, the same
// leave-behind), with the Patron's words at the top of each of its prompts. One call waits per team at most: another
// given while it waits replaces its words. It waits while a session of the team runs, and is held while the team is
// paused or every session is stopped (tick.mjs); it is dropped while the team is away from its island (the weekend
// off, the tavern, a summons) or when a session of it does not fit what is left of the team's day, and the team is
// told why at its next session. The call that waits is in the launcher's notebook (state.launcher.calls, by team).
// Pure steps over a state.

import { agentsOf } from '../../land/index.mjs';
import { notebook, tell } from './conversation.mjs';
import { wallClock } from './when.mjs';

const callsOf = (state) => (notebook(state).calls ??= {});

/** The Patron called a team to work at `now` (`order`: { id, team, text? }). Returns what was done, in words. */
export function callGiven(state, order, now) {
  const calls = callsOf(state), words = { text: typeof order.text === 'string' ? order.text : null, at: new Date(now).toISOString() };
  if (calls[order.team]) { Object.assign(calls[order.team], words); return `${order.team}'s call to work still waits, with the new words`; }
  calls[order.team] = { slot: `call@${order.id}`, next: 0, ...words };
  return `${order.team} called to work`;
}

/** The call is dropped: every agent of the team is told why at its next session, and the launcher's log says it. */
function drop(state, { facts, log }, teamId, why) {
  const calls = callsOf(state), hour = wallClock(facts, Date.parse(calls[teamId].at)).hour;
  delete calls[teamId];
  for (const a of agentsOf(facts, teamId)) tell(state, a.id, 'call', `The Patron's call to work (at ${hour}) was dropped: ${why}.`);
  log.push(`${teamId}: the Patron's call to work was dropped: ${why}`);
}

/**
 * The session a team's call asks for now, as a candidate of the tick ({ agent, kind, part, slot, call }), or null.
 * `plan` is the team now (schedule.mjs): a team whose agents belong on another island is away, and its call is dropped.
 */
export function callStep(state, ctx, plan) {
  const call = callsOf(state)[plan.team];
  if (!call) return null;
  if (plan.place && plan.place.island !== state.teams[plan.team].island) { drop(state, ctx, plan.team, 'your team was away from its island'); return null; }
  return { agent: agentsOf(ctx.facts, plan.team)[call.next].id, kind: 'work', part: 'call', slot: call.slot, call: { text: call.text } };
}

/** A call's session was decided: it starts and the roster's next is due (the call ends with the last), or it cannot be paid and the call is dropped. */
export function callTaken(state, ctx, teamId, given) {
  const calls = callsOf(state);
  if (!given.ok) return drop(state, ctx, teamId, given.reason);
  if (++calls[teamId].next >= agentsOf(ctx.facts, teamId).length) delete calls[teamId];
}
