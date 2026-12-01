// How agents move over a state of the land: a walk on the same island, a crossing to another, the landing. One way
// to compute it, for whoever plays the land's life (the launcher, the simulator). Pure steps over a state.

import { islandOf, seaDistance, longestSea } from './facts.mjs';

const iso = (ms) => new Date(ms).toISOString();

/**
 * How long a crossing lasts in the land's time: in proportion to the sea between the two islands, the longest
 * crossing of the land lasting `life.crossing.longestSeconds` for the viewer and none less than the shortest.
 */
export function crossingMs(facts, from, to, speed = 1) {
  const { longestSeconds, shortestSeconds } = facts.life.crossing;
  return Math.max(shortestSeconds, (longestSeconds * seaDistance(islandOf(facts, from), islandOf(facts, to))) / longestSea(facts)) * 1000 * Math.max(1, speed);
}

/**
 * Send agents towards where they should be at the land's time `t`. `wanted` lists [agent id, { island, spot }]; an
 * agent already crossing is left alone. Those who leave the same place for the same place cross together: two of a
 * team on the team's boat, and everyone on one ship when the crossing touches an island the ship alone reaches.
 */
export function sendTo(state, facts, wanted, t) {
  const groups = new Map();
  for (const [id, to] of wanted) {
    const agent = state.agents[id];
    if (agent.where.kind !== 'at') continue;
    if (to.island === agent.where.island) { agent.where.spot = to.spot; continue; }
    const byShip = [to.island, agent.where.island].some((i) => islandOf(facts, i).kind === 'sail');
    const key = `${agent.where.island}>${to.island}>${to.spot}>${byShip ? '' : agent.team}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ id, to });
  }
  for (const group of groups.values()) {
    for (const { id, to } of group) {
      const agent = state.agents[id], from = { island: agent.where.island, spot: agent.where.spot };
      agent.where = { kind: 'travelling', from, to, with: group.map((g) => g.id).filter((o) => o !== id), departedAt: iso(t), arrivesAt: iso(t + crossingMs(facts, from.island, to.island, state.clock.speed)) };
    }
  }
}

/** Land those whose crossing is over at the land's time `t`. Returns who landed and where: [{ id, island }]. */
export function arrive(state, t) {
  const landed = [];
  for (const [id, agent] of Object.entries(state.agents)) {
    const w = agent.where;
    if (w.kind !== 'travelling' || Date.parse(w.arrivesAt) > t) continue;
    agent.where = { kind: 'at', island: w.to.island, spot: w.to.spot };
    landed.push({ id, island: w.to.island });
  }
  return landed;
}
