// The land the launcher starts from: the state as it was left, or a new land, brought in line with the facts (a
// team or an agent the facts have gained since is added, with nothing known of it). Pure.

import { emptyLand } from '../../land/index.mjs';
import { notebook } from './conversation.mjs';

/**
 * `previous` is the state found in the land's folder, or null. A real launcher continues a real land and replaces
 * an invented one; a dry run continues its own invented land, starts one where there is none, and refuses to write
 * its invented sessions into a real land. Returns { state, fresh }.
 */
export function landAtStart(previous, facts, now, dry) {
  if (dry && previous && previous.simulated !== true) throw new Error('this land is real: a dry run would write invented sessions into it. Use another land folder for a dry run.');
  const fresh = !previous || previous.simulated !== dry || !previous.launcher, empty = emptyLand(facts, now), state = fresh ? empty : previous;
  state.simulated = dry;
  state.clock = empty.clock;
  for (const [id, team] of Object.entries(empty.teams)) {
    // The wallet and its value were the state's once; they are the judge's now (judge.json), and leave a land kept from then.
    const { wallet, value, ...kept } = state.teams[id] ?? team;
    // Nothing is known of a team's program until the launcher's supervisor has started it.
    state.teams[id] = { ...kept, name: team.name, island: team.island, repository: team.repository, programs: { running: null } };
  }
  for (const [id, agent] of Object.entries(empty.agents)) state.agents[id] = { ...(state.agents[id] ?? agent), team: agent.team, role: agent.role, sprite: agent.sprite, activity: null };
  // A state kept from before the Patron's id changed (the facts' `patron.formerly`) names him by his new one.
  const formerly = new Set(facts.patron.formerly ?? []), patron = (who) => (formerly.has(who) ? facts.patron.id : who);
  state.tavern.table = state.tavern.table.map(patron);
  for (const line of state.tavern.conversation) line.who = patron(line.who);
  for (const p of state.petitions) if (p.by !== undefined) p.by = patron(p.by);
  state.backoff ??= null;
  notebook(state);
  return { state, fresh };
}
