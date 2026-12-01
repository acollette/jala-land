import test from 'node:test';
import assert from 'node:assert/strict';
import { loadFacts, islandsOfKind, spotFor, agentsOf, longestSea, seaDistance, islandOf } from './facts.mjs';
import { emptyLand, validateState } from './state.mjs';
import { crossingMs, sendTo, arrive } from './travel.mjs';

const facts = loadFacts(), T = Date.parse('2026-12-01T10:00:00Z');
const hub = islandsOfKind(facts, 'tavern')[0], table = { island: hub.id, spot: spotFor(hub, 'table') }, reef = islandsOfKind(facts, 'sail')[0];
const [one, two] = facts.teams, crew = (team) => agentsOf(facts, team.id).map((a) => a.id);

test('a crossing lasts in proportion to the sea, the longest as the facts say, none shorter than the shortest', () => {
  const { longestSeconds, shortestSeconds } = facts.life.crossing, pairs = facts.islands.flatMap((a) => facts.islands.filter((b) => b !== a).map((b) => [a, b]));
  const [far] = pairs.filter(([a, b]) => seaDistance(a, b) === longestSea(facts));
  assert.equal(crossingMs(facts, far[0].id, far[1].id), longestSeconds * 1000);
  for (const [a, b] of pairs) assert.ok(crossingMs(facts, a.id, b.id) >= shortestSeconds * 1000 && crossingMs(facts, a.id, b.id) <= longestSeconds * 1000);
  assert.equal(crossingMs(facts, one.island, hub.id, 360), crossingMs(facts, one.island, hub.id) * 360); // a fast land's clock
  assert.equal(crossingMs(facts, one.island, hub.id, 0), crossingMs(facts, one.island, hub.id));
});

test('a team crosses together on its boat, a walk is no crossing, and they land when the crossing is over', () => {
  const state = emptyLand(facts, T), [a, b] = crew(one), [c] = crew(two), home = islandOf(facts, one.island);
  sendTo(state, facts, [[a, table], [b, table], [c, { island: two.island, spot: spotFor(islandOf(facts, two.island), 'meeting') }]], T);
  assert.deepEqual([state.agents[a].where.kind, state.agents[a].where.with, state.agents[b].where.with], ['travelling', [b], [a]]);
  assert.deepEqual(state.agents[a].where.from, { island: home.id, spot: spotFor(home, 'rest') });
  assert.equal(Date.parse(state.agents[a].where.arrivesAt) - T, Math.floor(crossingMs(facts, one.island, hub.id)));
  assert.deepEqual(state.agents[c].where, { kind: 'at', island: two.island, spot: spotFor(islandOf(facts, two.island), 'meeting') });
  assert.deepEqual(validateState(state, facts), []);
  sendTo(state, facts, [[a, { island: one.island, spot: spotFor(home, 'rest') }]], T + 1000); // already crossing: left alone
  assert.equal(state.agents[a].where.to.island, hub.id);
  assert.deepEqual(arrive(state, T + 1000), []);
  const landed = arrive(state, Date.parse(state.agents[a].where.arrivesAt));
  assert.deepEqual(landed, [{ id: a, island: hub.id }, { id: b, island: hub.id }]);
  assert.deepEqual(state.agents[a].where, { kind: 'at', ...table });
});

test('the ship takes everyone bound for the island it alone reaches, whatever their team', () => {
  const state = emptyLand(facts, T), [a] = crew(one), [c] = crew(two), there = { island: reef.id, spot: spotFor(reef, 'visit') };
  for (const id of [a, c]) state.agents[id].where = { kind: 'at', ...table };
  sendTo(state, facts, [[a, there], [c, there]], T);
  assert.deepEqual([state.agents[a].where.with, state.agents[c].where.with], [[c], [a]]);
});
