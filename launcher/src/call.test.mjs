import test from 'node:test';
import assert from 'node:assert/strict';
import { instantOf, agentsOf, validateState } from '../../land/index.mjs';
import { landAtStart } from './land-start.mjs';
import { noticeOf } from './conversation.mjs';
import { callGiven, callStep, callTaken } from './call.mjs';
import { testFacts } from './testing.mjs';

const facts = testFacts(), DAY = '2026-12-01', at = (h, m = 0) => instantOf(DAY, h, m, facts.clock.timezone), OK = { ok: true };
const [team] = facts.teams.map((t) => t.id), roster = agentsOf(facts, team).map((a) => a.id);
const land = () => landAtStart(null, facts, at(9), false).state;
const home = (state) => ({ team, place: { island: state.teams[team].island, spot: 'any' } });
const ctx = () => ({ facts, log: [] });

test('a call is one turn of the roster, in its order, with the Patron\'s words; another given while it waits replaces them', () => {
  const state = land(), c = ctx();
  assert.equal(callStep(state, c, home(state)), null); // nobody was called
  assert.equal(callGiven(state, { id: 'o-1', team, text: 'Look at the hedge.' }, at(10)), `${team} called to work`);
  const first = callStep(state, c, home(state));
  assert.deepEqual(first, { agent: roster[0], kind: 'work', part: 'call', slot: 'call@o-1', call: { text: 'Look at the hedge.' } });
  assert.deepEqual(callStep(state, c, { team, place: null }), first); // offered until it is taken (a paused team's plan places nobody)
  callTaken(state, c, team, OK);
  assert.equal(callGiven(state, { id: 'o-2', team }, at(10, 5)), `${team}'s call to work still waits, with the new words`);
  assert.deepEqual(callStep(state, c, home(state)), { agent: roster[1], kind: 'work', part: 'call', slot: 'call@o-1', call: { text: null } });
  callTaken(state, c, team, OK);
  assert.equal(callStep(state, c, home(state)), null); // the last of the roster has started: the call is over
  assert.equal(callGiven(state, { id: 'o-3', team }, at(11)), `${team} called to work`);
  assert.equal(callStep(state, c, home(state)).slot, 'call@o-3');
  assert.deepEqual([c.log, noticeOf(state, roster[0])], [[], null]);
  assert.deepEqual(validateState(state, facts), []);
});

test('a call is dropped while the team is away from its island, or when its session cannot be paid; every agent is told why, and the log says it', () => {
  const away = land(), c = ctx();
  callGiven(away, { id: 'o-1', team }, at(10));
  assert.equal(callStep(away, c, { team, place: { island: 'elsewhere', spot: 'visit' } }), null);
  assert.equal(callStep(away, c, home(away)), null);
  for (const id of roster) assert.equal(noticeOf(away, id), 'The Patron\'s call to work (at 10:00) was dropped: your team was away from its island.');
  const broke = land();
  callGiven(broke, { id: 'o-1', team, text: 'Now.' }, at(10));
  callTaken(broke, c, team, { ok: false, reason: '$0.50 is left of today\'s $15.00, and it may cost $2.50' });
  assert.equal(callStep(broke, c, home(broke)), null);
  assert.match(noticeOf(broke, roster[1]), /\(at 10:00\) was dropped: \$0\.50 is left of today's \$15\.00, and it may cost \$2\.50\.$/);
  assert.deepEqual(c.log, [`${team}: the Patron's call to work was dropped: your team was away from its island`, `${team}: the Patron's call to work was dropped: $0.50 is left of today's $15.00, and it may cost $2.50`]);
});
