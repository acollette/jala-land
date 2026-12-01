import test from 'node:test';
import assert from 'node:assert/strict';
import { instantOf, agentsOf, deciderOf, islandOf, islandsOfKind, spotFor, mondayOf } from '../../land/index.mjs';
import { makeConfig } from './config.mjs';
import { landAtStart } from './land-start.mjs';
import { teamNow, tableOf, houseOf, workSpotOf, weekendOf, firstFor, upcoming } from './schedule.mjs';
import { testFacts } from './testing.mjs';

const facts = testFacts(), config = makeConfig(), tz = facts.clock.timezone, at = (date, h, m = 0) => instantOf(date, h, m, tz);
const TUE = '2026-12-01', SAT = '2026-12-05', [team, other] = facts.teams.map((t) => t.id), roster = agentsOf(facts, team).map((a) => a.id), closer = deciderOf(facts, team).id;
/** The team at an instant, with a wish, a day's and a week's verdict, and the turns already given. */
function seen(now, { wish = {}, verdict = null, week = null, given = [], change = () => {}, sentHome = null, since = 0 } = {}) {
  const state = landAtStart(null, facts, now, false).state, day = now < at(TUE, 7) ? '2026-11-30' : now >= at(SAT, 7) ? (now >= at('2026-12-06', 7) ? '2026-12-06' : SAT) : now >= at('2026-12-02', 7) ? '2026-12-02' : TUE;
  state.teams[team].day = { date: day, return: null, benchmark: null, verdict };
  state.teams[team].week = { start: mondayOf(day), return: null, benchmark: null, verdict: week };
  change(state);
  return teamNow({ facts, config, state, now, day, wish: { model: null, effort: null, tonight: 'rest', note: '', ...wish }, done: (slot, agent) => given.includes(`${slot}|${agent}`), sentHome, since }, team);
}
const house = houseOf(facts, { island: facts.teams[0].island }), table = tableOf(facts);

test('the places of a team are found by their use, never by a name', () => {
  const home = islandOf(facts, facts.teams[0].island), hub = islandsOfKind(facts, 'tavern')[0];
  assert.deepEqual(table, { island: hub.id, spot: spotFor(hub, 'table') });
  assert.equal(home.spots[house.spot].use, 'rest');
  for (const a of agentsOf(facts, team)) assert.equal(home.spots[workSpotOf(facts, { island: home.id }, a.role).spot].role, a.role);
  assert.deepEqual([firstFor(facts, team, 'work'), firstFor(facts, team, 'close')], [roster[0], closer]);
});

test('by day: nothing before the first turn; then each of the roster once, in its order; a later turn replaces a missed one', () => {
  assert.deepEqual(seen(at(TUE, 8, 59)), { team, mode: 'day', place: house, due: null, waiting: null });
  const first = `day@${TUE}/09:00`, second = `day@${TUE}/14:00`;
  assert.deepEqual(seen(at(TUE, 9)).due, { agent: roster[0], kind: 'work', part: 'day', slot: first });
  assert.deepEqual(seen(at(TUE, 13, 59), { given: [`${first}|${roster[0]}`] }).due, { agent: roster[1], kind: 'work', part: 'day', slot: first });
  assert.equal(seen(at(TUE, 13, 59), { given: roster.map((id) => `${first}|${id}`) }).due, null);
  assert.deepEqual(seen(at(TUE, 14)).due, { agent: roster[0], kind: 'work', part: 'day', slot: second }); // the 09:00 turn nobody took is gone
});

test('what struck before the launcher began to run the land is not owed: neither a turn nor a close', () => {
  assert.equal(seen(at(TUE, 10, 30), { since: at(TUE, 10, 30) }).due, null); // started at 10:30: the 09:00 turn was never the launcher's
  assert.equal(seen(at(TUE, 10, 30), { since: at(TUE, 9) }).due.slot, `day@${TUE}/09:00`);
  assert.equal(seen(at(TUE, 14), { since: at(TUE, 10, 30) }).due.slot, `day@${TUE}/14:00`);
  assert.deepEqual(seen(at(TUE, 23), { since: at(TUE, 23), wish: { tonight: 'work' } }), { team, mode: 'rest', place: house, due: null, waiting: null }); // started in the night: no close of a day it did not see
  assert.equal(seen(at(TUE, 23), { since: at(TUE, 18), wish: { tonight: 'work' } }).due.kind, 'close');
});

test('a paused team stays where it is and gets nothing; a summoned team goes to the table', () => {
  assert.deepEqual(seen(at(TUE, 9), { change: (s) => { s.teams[team].status = 'paused'; } }), { team, mode: 'paused', place: null, due: null, waiting: null });
  const summoned = seen(at(TUE, 9), { change: (s) => { s.tavern.summons = { teams: [team], topic: null, time: new Date(at(TUE, 9)).toISOString() }; } });
  assert.deepEqual([summoned.mode, summoned.place, summoned.due], ['summoned', table, null]);
  assert.equal(seen(at(TUE, 9), { change: (s) => { s.tavern.summons = { teams: [other], topic: null, time: new Date(at(TUE, 9)).toISOString() }; } }).mode, 'day');
});

test('the close: it waits for the judge, not for ever; it is the decider\'s; then the night is what the team asked and earned', () => {
  const slot = `close@${TUE}`, closed = [`${slot}|${closer}`];
  assert.deepEqual(seen(at(TUE, 18)), { team, mode: 'close', place: house, due: null, waiting: 'waiting for the judge\'s verdict before the close' });
  assert.deepEqual(seen(at(TUE, 18), { verdict: 'negative' }).due, { agent: closer, kind: 'close', slot });
  assert.deepEqual(seen(at(TUE, 18, config.verdictWaitMinutes)).due, { agent: closer, kind: 'close', slot });
  assert.deepEqual(seen(at('2026-12-02', 3)).due, { agent: closer, kind: 'close', slot }); // a close not yet made is still due in the night
  // The tavern only after a positive day.
  assert.deepEqual([seen(at(TUE, 19), { given: closed, verdict: 'positive', wish: { tonight: 'tavern' } }).mode, seen(at(TUE, 19), { given: closed, verdict: 'positive', wish: { tonight: 'tavern' } }).place], ['tavern', table]);
  for (const verdict of ['negative', null]) assert.deepEqual(seen(at(TUE, 19), { given: closed, verdict, wish: { tonight: 'tavern' } }), { team, mode: 'rest', place: house, due: null, waiting: 'the tavern is for the night of a positive day: the team rests' });
  assert.equal(seen(at(TUE, 19), { given: closed, verdict: 'positive', wish: { tonight: 'tavern' }, sentHome: TUE }).mode, 'rest'); // the Patron emptied the tavern tonight
  // A night of work: the night turns, the second after midnight; anything else is rest; at the night's end everyone rests.
  assert.equal(seen(at(TUE, 21, 59), { given: closed, wish: { tonight: 'work' } }).due, null);
  assert.deepEqual(seen(at(TUE, 22), { given: closed, wish: { tonight: 'work' } }).due, { agent: roster[0], kind: 'work', part: 'night', slot: `night@${TUE}/22:00` });
  assert.deepEqual(seen(at('2026-12-02', 2), { given: closed, wish: { tonight: 'work' } }).due, { agent: roster[0], kind: 'work', part: 'night', slot: `night@${TUE}/02:00` });
  for (const tonight of ['rest', 'party', 'sail', `visit:${islandsOfKind(facts, 'visit')[0].id}`]) assert.deepEqual(seen(at(TUE, 22), { given: closed, verdict: 'positive', wish: { tonight } }), { team, mode: 'rest', place: house, due: null, waiting: null });
  for (const tonight of ['work', 'tavern']) assert.deepEqual([seen(at('2026-12-02', 5, 30), { given: closed, verdict: 'positive', wish: { tonight } }).mode, seen(at('2026-12-02', 5, 30), { given: closed, verdict: 'positive', wish: { tonight } }).due], ['rest', null]);
});

test('the weekend after a positive week: a visit, a sailing trip, or the tavern at night; otherwise the team works', () => {
  const [leaves, returns] = weekendOf(facts, '2026-11-30'), scrolls = islandsOfKind(facts, 'visit')[0], reef = islandsOfKind(facts, 'sail')[0];
  assert.deepEqual([leaves, returns], [at(SAT, 8), at('2026-12-06', 15, 30)]);
  const visit = seen(at(SAT, 9), { week: 'positive', wish: { tonight: `visit:${scrolls.id}` } });
  assert.deepEqual([visit.mode, visit.place, visit.due], ['visit', { island: scrolls.id, spot: spotFor(scrolls, 'visit') }, null]); // nobody has landed yet
  const landed = (s) => { for (const id of roster) s.agents[id].where = { kind: 'at', island: scrolls.id, spot: spotFor(scrolls, 'visit') }; }, slot = `postcard@2026-11-30/${scrolls.id}`;
  assert.deepEqual(seen(at(SAT, 9), { week: 'positive', wish: { tonight: `visit:${scrolls.id}` }, change: landed }).due, { agent: roster[0], kind: 'postcard', slot, island: scrolls.id });
  assert.equal(seen(at(SAT, 9), { week: 'positive', wish: { tonight: `visit:${scrolls.id}` }, change: landed, given: roster.map((id) => `${slot}|${id}`) }).due, null);
  assert.deepEqual([seen(at(SAT, 18, 30), { week: 'positive', wish: { tonight: 'sail' } }).mode, seen(at(SAT, 18, 30), { week: 'positive', wish: { tonight: 'sail' } }).place.island], ['sail', reef.id]); // no close while it is off
  // Not before the hour, not after the return, not after a week that was not positive, not to an island that is not for visits.
  assert.equal(seen(at(SAT, 7, 59), { week: 'positive', wish: { tonight: 'sail' } }).mode, 'day');
  assert.equal(seen(at('2026-12-06', 15, 30), { week: 'positive', wish: { tonight: 'sail' } }).mode, 'day');
  for (const week of ['negative', null]) assert.equal(seen(at(SAT, 9), { week, wish: { tonight: 'sail' } }).mode, 'day');
  for (const tonight of ['visit:atlantis', `visit:${reef.id}`, `visit:${facts.teams[0].island}`, 'visit:']) assert.equal(seen(at(SAT, 9), { week: 'positive', wish: { tonight } }).mode, 'day');
  // The tavern on a weekend night of a positive week, whatever the day was.
  assert.equal(seen(at(SAT, 19), { week: 'positive', wish: { tonight: 'tavern' }, given: [`close@${SAT}|${closer}`] }).mode, 'tavern');
});

test('the hours to come are told soonest first', () => {
  const next = upcoming(facts, at(TUE, 13));
  assert.deepEqual(next.slice(0, 4).map((h) => [h.what.split(',')[0], h.at]), [['a work turn', at(TUE, 14)], ['the close', at(TUE, 18)], ['a night turn', at(TUE, 22)], ['a night turn', at('2026-12-02', 2)]]);
});
