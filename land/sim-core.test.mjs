import test from 'node:test';
import assert from 'node:assert/strict';
import { loadFacts, islandOf, islandsOfKind, seaDistance } from './facts.mjs';
import { validateState } from './state.mjs';
import { zoned } from './clock.mjs';
import { makeSim } from './sim-core.mjs';

const facts = loadFacts(), PATRON = facts.patron.id, sim = makeSim(facts), tz = facts.clock.timezone;
const REAL = Date.parse('2026-11-30T12:00:00Z'), MIN = 60000, SPEED = 360;
const hub = islandsOfKind(facts, 'tavern')[0], reef = islandsOfKind(facts, 'sail')[0];
const [first, second] = facts.teams.map((t) => t.id);
const land = (start, seed = 1) => { const at = sim.parseStart(start, REAL); return { at, state: sim.createLand({ realNow: REAL, landStart: at, speed: SPEED, seed }) }; };
const members = (state, team) => Object.entries(state.agents).filter(([, a]) => a.team === team);
const where = (state, team) => members(state, team).map(([, a]) => (a.where.kind === 'at' ? a.where.island : `to ${a.where.to.island}`));
const until = (state, from, when) => { for (let t = from; t < from + 9 * 1440 * MIN; t += MIN) { sim.advance(state, t); if (when(zoned(t, tz), t)) return t; } throw new Error('never happened'); };
const hour = (weekday, h, m = 0) => (z) => z.weekday === weekday && z.hour === h && z.minute === m;

test('a start is a weekday and an hour of the land, in the week of now', () => {
  const z = zoned(sim.parseStart('fri-17:30', REAL), tz);
  assert.deepEqual([z.weekday, z.hour, z.minute, z.date], [4, 17, 30, '2026-12-04']);
  assert.throws(() => sim.parseStart('someday', REAL), /looks like mon-15:00/);
});

test('a working day: everyone at a work spot of its own island, figures running, all of it marked simulated', () => {
  const { state } = land('mon-15:00');
  assert.deepEqual(validateState(state, facts), []);
  assert.equal(state.simulated, true);
  for (const [id, team] of Object.entries(state.teams)) {
    assert.deepEqual(where(state, id), members(state, id).map(() => team.island));
    for (const [, a] of members(state, id)) assert.equal(islandOf(facts, team.island).spots[a.where.spot].role, a.role);
    assert.ok(team.simulated && team.programs.running === true);
    assert.ok(Number.isFinite(team.day.return) && team.day.verdict === null);
  }
  assert.ok(state.petitions.length > 0 && state.petitions.every((p) => p.simulated && p.state === 'waiting'));
});

test('the close: a verdict and a recap for each team; the positive team sails to the tavern together, the other works the night', () => {
  const { at, state } = land('mon-15:00');
  const close = until(state, at, hour(0, 18));
  assert.equal(state.teams[first].day.verdict, 'positive'); assert.equal(state.teams[second].day.verdict, 'negative'); // the scripted first day
  for (const team of Object.values(state.teams)) {
    assert.ok((team.day.return > team.day.benchmark) === (team.day.verdict === 'positive'));
    const recap = team.recaps[team.recaps.length - 1];
    assert.deepEqual([recap.day, recap.simulated], ['2026-11-30', true]);
    assert.ok(recap.did && recap.discussed && recap.plan);
  }
  const [[a, one], [b, two]] = members(state, first);
  assert.equal(one.where.kind, 'travelling'); assert.equal(one.where.to.island, hub.id);
  assert.deepEqual(one.where.with, [b]); assert.deepEqual(two.where.with, [a]);
  assert.equal(one.where.departedAt, new Date(close).toISOString());
  assert.deepEqual(where(state, second), [state.teams[second].island, state.teams[second].island]);
  assert.deepEqual(validateState(state, facts), []);
});

test('a crossing lasts in proportion to the sea, the longest about 40 seconds of the viewer\'s time', () => {
  const { at, state } = land('mon-15:00');
  until(state, at, hour(0, 18));
  const w = members(state, first)[0][1].where, seconds = (Date.parse(w.arrivesAt) - Date.parse(w.departedAt)) / SPEED / 1000;
  const longest = Math.max(...facts.islands.flatMap((x) => facts.islands.map((y) => seaDistance(x, y))));
  const expected = (40 * seaDistance(islandOf(facts, w.from.island), islandOf(facts, w.to.island))) / longest;
  assert.ok(Math.abs(seconds - expected) < 1e-6 && seconds > 6 && seconds < 40);
});

test('the tavern night: the table fills, the talk comes a line at a time, and at dawn they sail home', () => {
  const { at, state } = land('mon-15:00');
  const seated = until(state, at, () => state.tavern.table.length === 2);
  assert.deepEqual(state.tavern.table.sort(), members(state, first).map(([id]) => id).sort());
  assert.ok(state.tavern.topic);
  let lines = state.tavern.conversation.length, grew = 0;
  for (let t = seated; t < seated + 240 * MIN; t += MIN) {
    sim.advance(state, t);
    const now = state.tavern.conversation.length;
    assert.ok(now - lines <= 1, 'two lines at once'); if (now > lines) grew++; lines = now;
  }
  assert.ok(grew >= 5, 'the conversation grows');
  for (const l of state.tavern.conversation) { assert.ok(state.tavern.table.includes(l.who)); assert.equal(l.simulated, true); }
  assert.equal(new Set(state.tavern.conversation.map((l) => l.text)).size, state.tavern.conversation.length, 'nobody repeats a line');
  until(state, seated, hour(1, 5, 30));
  assert.deepEqual(where(state, first), [`to ${state.teams[first].island}`, `to ${state.teams[first].island}`]);
  until(state, seated, hour(1, 7, 30));
  assert.deepEqual(where(state, first), [state.teams[first].island, state.teams[first].island]);
  assert.deepEqual(state.tavern.table, []);
  // The new day is on the plaque, unknown until the judge values it: null, never zero.
  assert.deepEqual(state.teams[first].day, { date: '2026-12-01', return: null, benchmark: null, verdict: null });
  until(state, seated, hour(1, 8));
  assert.ok(Number.isFinite(state.teams[first].day.return));
});

test('after a positive week: a weekend off, with visits and a sailing trip from the tavern to the reef and back', () => {
  const { at, state } = land('fri-17:00');
  until(state, at, hour(4, 18));
  for (const team of Object.values(state.teams)) assert.equal(team.week.verdict, 'positive');
  const trip = until(state, at, () => state.sim.trip?.stage === 'out');
  const sailors = state.sim.trip.members, others = Object.keys(state.agents).filter((id) => !sailors.includes(id));
  assert.equal(new Set(sailors.map((id) => state.agents[id].team)).size, facts.teams.length, 'one of each team');
  for (const id of sailors) { const w = state.agents[id].where; assert.deepEqual([w.kind, w.from.island, w.to.island], ['travelling', hub.id, reef.id]); assert.deepEqual(w.with, sailors.filter((o) => o !== id)); }
  until(state, trip, hour(5, 16));
  for (const id of sailors) assert.equal(state.agents[id].where.island, reef.id);
  for (const id of others) assert.equal(islandOf(facts, state.agents[id].where.island).kind, 'visit');
  assert.ok(state.postcards.length >= sailors.length && state.postcards.every((p) => p.simulated));
  until(state, trip, hour(0, 10));
  for (const [id, team] of Object.entries(state.teams)) { assert.deepEqual(where(state, id), [team.island, team.island]); assert.equal(team.week.verdict, null); }
});

test('every state of a simulated week is valid, and the same seed plays the same week', () => {
  const run = (seed) => { const { at, state } = land('mon-15:00', seed); for (let t = at; t < at + 8 * 1440 * MIN; t += 7 * MIN) { sim.advance(state, t); const bad = validateState(state, facts); assert.deepEqual(bad, [], new Date(t).toISOString()); } return state; };
  const a = run(7), b = run(7), c = run(8);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.teams[first].day, c.teams[first].day);
  for (const team of Object.values(a.teams)) assert.ok(team.recaps.length >= 7 && team.recaps.every((r) => r.simulated));
});

test('the Patron\'s orders are carried out as the launcher will', () => {
  const { at, state } = land('mon-10:00');
  const order = (o, t) => sim.applyOrder(state, { id: `o-${state.orders.count + 1}`, ...o }, t);
  let t = at + 5 * MIN; sim.advance(state, t);

  // A summons sends the agents to the tavern at once, with the Patron's topic.
  order({ kind: 'tavern.summon', teams: [second], topic: 'gas' }, t);
  assert.deepEqual(where(state, second), [`to ${hub.id}`, `to ${hub.id}`]);
  assert.deepEqual(where(state, first), [state.teams[first].island, state.teams[first].island]);
  assert.deepEqual([state.tavern.summons.teams, state.tavern.topic], [[second], 'gas']);
  assert.equal(state.orders.lastCarriedOut, 'o-1');

  // A line said by the Patron appears in the conversation, and he sits at the table.
  t = until(state, t, () => state.tavern.table.length === 2);
  order({ kind: 'tavern.say', text: 'What does gas cost you a day?' }, t);
  assert.deepEqual(state.tavern.conversation[state.tavern.conversation.length - 1], { who: PATRON, text: 'What does gas cost you a day?', time: new Date(t).toISOString() });
  assert.ok(state.tavern.table.includes(PATRON));
  t = until(state, t, () => state.tavern.conversation[state.tavern.conversation.length - 1].who !== PATRON); // someone answers

  // A pause stops a team's agents where they are; sending everyone home moves only those who work.
  order({ kind: 'team.pause', team: second }, t);
  order({ kind: 'tavern.dismiss' }, t);
  assert.equal(state.teams[second].status, 'paused');
  sim.advance(state, t + 30 * MIN);
  assert.deepEqual(where(state, second), [hub.id, hub.id]);
  assert.equal(state.tavern.summons, null); assert.ok(!state.tavern.table.includes(PATRON));
  order({ kind: 'team.resume', team: second }, t + 30 * MIN);
  assert.deepEqual(where(state, second), [`to ${state.teams[second].island}`, `to ${state.teams[second].island}`]);

  // A petition answered changes its state; a contract nobody answers is usable after its delay.
  const [p1, p2] = state.petitions, contract = state.petitions.find((p) => p.kind === 'contract'), other = contract === p1 ? p2 : p1;
  order({ kind: 'petition.answer', petition: other.id, answer: 'refuse' }, t + 31 * MIN);
  assert.deepEqual([other.state, other.by], ['refused', PATRON]);
  sim.advance(state, Date.parse(contract.usableAt) + MIN);
  assert.deepEqual([contract.state, contract.by], ['granted', 'delay']);

  // A decree is recorded for the team, and read at its next session.
  const later = Date.parse(contract.usableAt) + 2 * MIN;
  order({ kind: 'decree', team: first, text: 'Hold the hedge.' }, later);
  const decree = state.decrees[state.decrees.length - 1];
  assert.deepEqual([decree.team, decree.text, decree.readAt], [first, 'Hold the hedge.', null]);
  until(state, later, () => decree.readAt !== null);

  // An order that names nothing known changes nothing but the count.
  const before = JSON.stringify({ ...state, orders: null });
  assert.match(order({ kind: 'team.pause', team: 'nobody' }, later + 600 * MIN), /left alone/);
  sim.advance(state, later);
  assert.equal(JSON.stringify({ ...state, orders: null }), before);
  assert.deepEqual(validateState(state, facts), []);
});
