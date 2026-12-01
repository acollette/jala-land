import test from 'node:test';
import assert from 'node:assert/strict';
import { facts } from './facts.for-tests.mjs';
import { ISLANDS, isLand, isSea, mooring, shoreOf, allStands, standAt, tablePlace } from './geo.js';
import { seaRoute, walkPath, pointAt, polyline, planJourney, memberPose, boatPose, boatFor } from './route.js';

const samples = (line, n = 200) => Array.from({ length: n + 1 }, (_, k) => pointAt(line, k / n));
const teamIsland = facts.teams[0].island, table = tablePlace(), sail = ISLANDS.find((i) => i.kind === 'sail');

test('a boat\'s route between any two islands stays on the water and is no ruler line', () => {
  for (const a of ISLANDS) for (const b of ISLANDS) {
    if (a === b) continue;
    for (const slot of [0, 1]) {
      const from = mooring(a.id, b.id, slot), to = mooring(b.id, a.id, slot), route = seaRoute(from, to);
      for (const p of samples(route)) assert.ok(isSea(p.x, p.y), `${a.id} to ${b.id} crosses land`);
      assert.deepEqual(route.pts[0], from); assert.deepEqual(route.pts[route.pts.length - 1], to);
      const straight = polyline([from, to]).length;
      assert.ok(route.length > straight * 1.0005, `${a.id} to ${b.id} is straight`);
      assert.ok(route.length < straight * 1.5, `${a.id} to ${b.id} wanders`);
    }
  }
});

test('a walk from any standing place to the shore stays on land', () => {
  for (const i of ISLANDS) {
    const shore = shoreOf(i.id, mooring(i.id, i.id));
    for (const s of allStands().filter((x) => x.island === i.id)) for (const p of samples(walkPath(s.at, shore), 60)) assert.ok(isLand(p.x, p.y), `${i.id}/${s.spot}`);
  }
});

test('the point at a share of a line moves along it at one pace on the screen', () => {
  const line = polyline([[0, 0], [4, 0], [4, 4]]);
  assert.deepEqual([pointAt(line, 0).x, pointAt(line, 0).y], [0, 0]);
  assert.deepEqual([pointAt(line, 1).x, pointAt(line, 1).y], [4, 4]);
  const half = pointAt(line, 0.5);
  assert.ok(Math.abs(half.x - 4) < 1e-9 && Math.abs(half.y) < 1e-9);
  assert.ok(half.vx !== 0 || half.vy !== 0);
});

function journey(seconds) {
  const spots = Object.keys(ISLANDS.find((i) => i.id === teamIsland).spots);
  const members = [0, 1].map((k) => ({ id: `a${k}`, from: standAt(teamIsland, spots[k], 0), to: standAt(table.island, table.spot, k) }));
  return { members, plan: planJourney({ members, fromIsland: teamIsland, toIsland: table.island, boat: 'team', seconds }) };
}

test('a journey is a walk to the boat, a crossing and a walk to the spot, in the time the state gives', () => {
  const { members, plan } = journey(20);
  assert.equal(plan.seconds, 20);
  assert.ok(plan.sailEnd - plan.sailStart >= 0.55 * 20 - 1e-9, 'the crossing has most of the time');
  for (const [k, m] of members.entries()) {
    const start = memberPose(plan, k, 0), end = memberPose(plan, k, 20);
    assert.deepEqual([start.x, start.y], m.from); assert.equal(start.doing, 'walk');
    assert.ok(Math.hypot(end.x - m.to[0], end.y - m.to[1]) < 1e-9); assert.equal(end.doing, 'arrived');
    const mid = memberPose(plan, k, (plan.sailStart + plan.sailEnd) / 2);
    assert.equal(mid.doing, 'aboard'); assert.equal(mid.lift, 1); assert.ok(isSea(mid.x, mid.y));
    // In order: walk, board, aboard, land, walk, arrived; on land whenever on foot.
    const order = ['walk', 'board', 'aboard', 'land', 'walk', 'arrived'];
    let stage = 0;
    for (let t = 0; t <= 20; t += 0.05) {
      const p = memberPose(plan, k, t);
      while (order[stage] !== p.doing) { stage++; assert.ok(stage < order.length, `out of order at ${t}: ${p.doing}`); }
      if (p.doing === 'walk') assert.ok(isLand(p.x, p.y));
    }
  }
  assert.equal(boatPose(plan, 0).sailing, false);
  assert.equal(boatPose(plan, 10).sailing, true);
  assert.equal(boatPose(plan, 20).share, 1);
});

test('with no time given a journey takes the boat\'s usual pace; a hurried one keeps its walks short', () => {
  const usual = journey(null).plan;
  assert.ok(usual.seconds > 5 && usual.seconds < 60);
  const hurried = journey(2).plan;
  assert.ok(hurried.sailStart + (2 - hurried.sailEnd) <= 0.45 * 2 + 1e-9);
});

test('a move on one island is a walk', () => {
  const spots = Object.keys(ISLANDS.find((i) => i.id === teamIsland).spots);
  const plan = planJourney({ members: [{ id: 'a', from: standAt(teamIsland, spots[0], 0), to: standAt(teamIsland, spots[1], 0) }], fromIsland: teamIsland, toIsland: teamIsland });
  assert.equal(plan.walk, true); assert.equal(boatPose(plan, 1), null);
  assert.equal(memberPose(plan, 0, plan.seconds).doing, 'arrived');
});

test('two of a team take the team\'s boat, one alone a skiff, a sailing trip or a mixed company the ship', () => {
  const [a, b] = facts.teams.map((t) => t.id);
  assert.equal(boatFor([{ team: a }, { team: a }], teamIsland, table.island), 'team');
  assert.equal(boatFor([{ team: a }], teamIsland, table.island), 'skiff');
  assert.equal(boatFor([{ team: a }, { team: b }], table.island, teamIsland), 'ship');
  assert.equal(boatFor([{ team: a }], table.island, sail.id), 'ship');
});
