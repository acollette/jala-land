import test from 'node:test';
import assert from 'node:assert/strict';
import { facts } from './facts.for-tests.mjs';
import { ISLANDS, island, isLand, isSea, islandAt, allStands, seatsOf, seatIndex, standAt, mooring, quay, shoreOf, tablePlace, spotFor, isPlace, iso, uniso } from './geo.js';

const hub = ISLANDS.find((i) => i.kind === 'tavern');

test('every standing place of every spot is on firm ground, and no two of a spot coincide', () => {
  for (const s of allStands()) assert.ok(isLand(...s.at), `${s.island}/${s.spot} seat ${s.seat}`);
  for (const i of ISLANDS) for (const spot of Object.keys(i.spots)) {
    const seats = seatsOf(i.id, spot);
    assert.equal(seats.length, facts.agents.length + 1);
    assert.equal(new Set(seats.map(String)).size, seats.length, `${i.id}/${spot}`);
  }
});

test('at a spot kept for a role, the island\'s own agent of that role stands at the spot itself', () => {
  for (const team of facts.teams) for (const [rank, agent] of facts.agents.entries()) {
    if (agent.team !== team.id) continue;
    const i = island(team.island), [name, spot] = Object.entries(i.spots).find(([, s]) => s.role === agent.role);
    assert.deepEqual(standAt(i.id, name, seatIndex(i.id, name, { rank, role: agent.role, home: true })), [i.cx + spot.at[0], i.cy + spot.at[1]]);
    assert.equal(seatIndex(i.id, name, { rank, role: agent.role, home: false }), 1 + rank);
  }
  const table = tablePlace();
  assert.equal(seatIndex(table.island, table.spot, { rank: 2, role: 'quant' }), 2);
});

test('a boat lies on the water at every island, at the draft\'s quay when the water is open there', () => {
  for (const i of ISLANDS) for (const j of ISLANDS) for (let slot = 0; slot <= facts.agents.length; slot++) {
    const m = mooring(i.id, j.id, slot);
    assert.ok(isSea(...m), `${i.id} towards ${j.id}, slot ${slot}`);
    assert.ok(isLand(...shoreOf(i.id, m)));
  }
  for (const team of facts.teams) assert.deepEqual(mooring(team.island, hub.id), quay(team.island, hub.id));
  for (const team of facts.teams) assert.deepEqual(mooring(hub.id, team.island), quay(hub.id, team.island));
});

test('a click finds the island under it, and nothing in the open sea', () => {
  for (const i of ISLANDS) assert.equal(islandAt(i.cx, i.cy).id, i.id);
  assert.equal(islandAt(0, 0), null);
  const [x, y] = uniso(...iso(12.5, 40.25));
  assert.ok(Math.abs(x - 12.5) < 1e-9 && Math.abs(y - 40.25) < 1e-9);
});

test('a place is an island and one of its spots', () => {
  const table = tablePlace();
  assert.equal(island(table.island).spots[table.spot].use, 'table');
  assert.ok(isPlace(table));
  assert.ok(!isPlace({ island: table.island, spot: 'nowhere' }));
  assert.ok(!isPlace({ island: 'atlantis', spot: 'table' }));
  assert.equal(spotFor(hub, 'no such use'), Object.keys(hub.spots)[0]);
});
