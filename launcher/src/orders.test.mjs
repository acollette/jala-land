import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyLand, validateState, newPetition } from '../../land/index.mjs';
import { applyOrder } from './orders.mjs';
import { notebook, openTalk } from './conversation.mjs';
import { tableOf } from './schedule.mjs';
import { testFacts } from './testing.mjs';

const facts = testFacts(), patron = facts.patron.id, T = Date.parse('2026-12-01T10:00:00Z'), [team, other] = facts.teams.map((t) => t.id);
const land = () => { const state = emptyLand(facts, T); notebook(state); return state; };
let n = 0;
const give = (state, order, t = T) => applyOrder(state, { id: `o-${++n}`, ...order }, { facts, now: t });

test('a decree is recorded for its team; a pause and a resume change the team\'s status', () => {
  const state = land();
  assert.equal(give(state, { kind: 'decree', team, text: 'Hold.' }), `decree recorded for ${team}`);
  assert.deepEqual(state.decrees.map((d) => [d.team, d.text, d.readAt]), [[team, 'Hold.', null]]);
  give(state, { kind: 'team.pause', team });
  assert.equal(state.teams[team].status, 'paused');
  give(state, { kind: 'team.resume', team });
  assert.deepEqual([state.teams[team].status, state.orders.count, state.orders.lastCarriedOut], ['working', 3, `o-${n}`]);
  assert.deepEqual(validateState(state, facts), []);
});

test('a petition\'s answer changes its state and is told to the team by a decree; a contract\'s answer is only recorded', () => {
  const state = land();
  state.petitions.push(newPetition(facts, { id: 'p-funds', team, kind: 'funds', text: 'gas' }, T), newPetition(facts, { id: 'p-contract', team: other, kind: 'contract', text: 'a router' }, T));
  assert.equal(give(state, { kind: 'petition.answer', petition: 'p-funds', answer: 'refuse' }), 'petition p-funds refused');
  assert.equal(give(state, { kind: 'petition.answer', petition: 'p-contract', answer: 'grant' }), 'petition p-contract granted');
  assert.deepEqual(state.petitions.map((p) => [p.state, p.by]), [['refused', patron], ['granted', patron]]);
  assert.deepEqual(state.decrees.map((d) => [d.team, d.text]), [[team, 'Your petition (funds: gas) is refused.']]);
  assert.deepEqual(validateState(state, facts), []);
});

test('a summons is in force for the teams it names (all of them when it names none), with its topic; a dismissal ends it and tonight\'s table', () => {
  const state = land();
  assert.equal(give(state, { kind: 'tavern.summon', topic: 'gas' }), `summoned ${team} and ${other}`);
  assert.deepEqual(state.tavern.summons, { teams: [team, other], topic: 'gas', time: new Date(T).toISOString() });
  give(state, { kind: 'tavern.summon', teams: [other, 'nobody'] }, T + 1000);
  assert.deepEqual(state.tavern.summons, { teams: [other], topic: null, time: new Date(T + 1000).toISOString() });
  openTalk(state, facts, { id: 'tavern@2026-12-01', kind: 'tavern', place: tableOf(facts), speakers: facts.agents.map((a) => a.id), topic: null, until: T + 1, day: '2026-12-01' }, 1);
  assert.equal(give(state, { kind: 'tavern.say', text: 'Well done.' }), 'the Patron spoke');
  assert.deepEqual([state.tavern.conversation.map((l) => [l.who, l.text]), state.tavern.table], [[[patron, 'Well done.']], [patron]]);
  assert.equal(give(state, { kind: 'tavern.dismiss' }), 'everyone sent home');
  assert.deepEqual([state.tavern.summons, state.launcher.talk, state.launcher.sentHome, state.tavern.table], [null, null, '2026-12-01', []]);
  assert.deepEqual(validateState(state, facts), []);
});

test('a call to work waits in the launcher\'s notebook for its team (call.mjs)', () => {
  const state = land();
  assert.equal(give(state, { kind: 'team.call', team, text: 'Now.' }), `${team} called to work`);
  assert.deepEqual(state.launcher.calls[team], { slot: `call@o-${n}`, next: 0, text: 'Now.', at: new Date(T).toISOString() });
  assert.deepEqual(validateState(state, facts), []);
});

test('an order the launcher does not know, or that names nothing known, changes nothing but the count', () => {
  const state = land(), before = JSON.stringify({ ...state, orders: null });
  for (const order of [{ kind: 'funds.back', team }, { kind: 'team.pause', team: 'nobody' }, { kind: 'team.call', team: 'nobody' }, { kind: 'tavern.summon', teams: ['nobody'] }, { kind: 'tavern.say' }, { kind: 'petition.answer', petition: 'none', answer: 'grant' }, { kind: 'decree', team }, {}]) assert.equal(give(state, order), null);
  assert.equal(JSON.stringify({ ...state, orders: null }), before);
  assert.equal(state.orders.count, 8);
});
