// The facts of the land, read from facts.json: the islands with their kinds, shapes and spots, the teams, the agents,
// the roles, the clock's settings, the orders the Patron may give. This file is the one place they are written; the
// land's own code reads them through these few lookups, and the map receives the same file from its server.
// Nothing here knows an island or a team by its name: an island is found by its kind, a spot by its use.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const FACTS_PATH = fileURLToPath(new URL('./facts.json', import.meta.url));
export const loadFacts = (path = FACTS_PATH) => JSON.parse(readFileSync(path, 'utf8'));

export const islandOf = (facts, id) => facts.islands.find((i) => i.id === id);
export const islandsOfKind = (facts, kind) => facts.islands.filter((i) => i.kind === kind);
export const teamOf = (facts, id) => facts.teams.find((t) => t.id === id);
/** A team's agents, in the roster's order. */
export const agentsOf = (facts, teamId) => facts.agents.filter((a) => a.team === teamId);
/** The agent who answers for a team: the one whose role decides (it closes the day and writes to the Patron). */
export const deciderOf = (facts, teamId) => agentsOf(facts, teamId).find((a) => facts.roles[a.role]?.decides) ?? agentsOf(facts, teamId)[0];
export const spotNames = (island) => Object.keys(island?.spots ?? {});
/** The name of an island's spot for a use (and a role, for a work spot); with no such spot, the island's first. */
export function spotFor(island, use, role = null) {
  const found = Object.entries(island.spots).find(([, s]) => s.use === use && (role === null || s.role === role));
  return found ? found[0] : spotNames(island)[0];
}
/** The sea between two islands, centre to centre, in tiles. */
export const seaDistance = (a, b) => Math.hypot(a.cx - b.cx, a.cy - b.cy);
export const longestSea = (facts) => Math.max(...facts.islands.flatMap((a) => facts.islands.map((b) => seaDistance(a, b))));
