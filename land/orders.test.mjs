import test from 'node:test';
import assert from 'node:assert/strict';
import { loadFacts } from './facts.mjs';
import { emptyLand, validateState } from './state.mjs';
import { newPetition, grantByDelay, answerPetition } from './petitions.mjs';
import { carryOut, markCarriedOut } from './orders.mjs';
import { verdictOf, UNKNOWN } from './verdicts.mjs';

const facts = loadFacts(), T = Date.parse('2026-12-01T10:00:00Z'), HOUR = 3600000, [team] = facts.teams.map((t) => t.id);

test('a petition waits for the Patron; a contract is usable by itself after the declared delay unless refused', () => {
  const state = emptyLand(facts, T), delay = facts.life.contractUsableAfterHours * HOUR;
  state.petitions.push(newPetition(facts, { id: 'a', team, kind: 'contract', text: 'a router' }, T), newPetition(facts, { id: 'b', team, kind: 'contract', text: 'a vault' }, T), newPetition(facts, { id: 'c', team, kind: 'funds', text: 'gas' }, T));
  assert.deepEqual(state.petitions.map((p) => p.usableAt), [new Date(T + delay).toISOString(), new Date(T + delay).toISOString(), null]);
  assert.equal(answerPetition(state, 'b', 'refuse', T + HOUR, facts.patron.id).state, 'refused');
  assert.equal(answerPetition(state, 'nothing', 'grant', T, facts.patron.id), null);
  assert.equal(answerPetition(state, 'c', 'maybe', T, facts.patron.id), null);
  grantByDelay(state, T + delay - 1);
  assert.deepEqual(state.petitions.map((p) => p.state), ['waiting', 'refused', 'waiting']);
  grantByDelay(state, T + delay);
  assert.deepEqual(state.petitions.map((p) => [p.state, p.by ?? null]), [['granted', 'delay'], ['refused', facts.patron.id], ['waiting', null]]);
  assert.deepEqual(validateState(state, facts), []);
});

test('the Patron\'s plain orders change the record; anything else is left to whoever runs the table', () => {
  const state = emptyLand(facts, T);
  state.petitions.push(newPetition(facts, { id: 'p', team, kind: 'rpc', text: 'a node' }, T));
  assert.equal(carryOut(state, { id: 'o-1', kind: 'petition.answer', petition: 'p', answer: 'grant' }, T, facts), 'petition p granted');
  assert.equal(carryOut(state, { id: 'o-2', kind: 'decree', team, text: 'Hold.' }, T, facts), `decree recorded for ${team}`);
  assert.deepEqual(state.decrees, [{ id: 'o-2', team, text: 'Hold.', time: new Date(T).toISOString(), readAt: null }]);
  assert.equal(carryOut(state, { id: 'o-3', kind: 'team.pause', team }, T, facts), `${team} paused`);
  assert.equal(state.teams[team].status, 'paused');
  assert.equal(carryOut(state, { id: 'o-4', kind: 'team.resume', team }, T, facts), `${team} resumed`);
  for (const order of [{ kind: 'team.pause', team: 'nobody' }, { kind: 'tavern.dismiss' }, { kind: 'petition.answer', petition: 'none', answer: 'grant' }, { kind: 'decree', team }]) assert.equal(carryOut(state, { id: 'o-5', ...order }, T, facts), null);
  markCarriedOut(state, { id: 'o-5' });
  assert.deepEqual(state.orders, { lastCarriedOut: 'o-5', count: 1 });
  assert.deepEqual(validateState(state, facts), []);
});

test('the judge\'s last line for a team and a period holds; what it did not say is unknown, never zero', () => {
  const lines = [{ team, day: '2026-12-01', return: 0.001, benchmark: 0.002, verdict: null }, { team: 'other', day: '2026-12-01', return: 1, benchmark: 0, verdict: 'positive' }, { team, day: '2026-12-01', return: 0.004, benchmark: 0.002, verdict: 'positive' }, { team, week: '2026-11-30', return: '0.1', verdict: 'splendid' }, null];
  assert.deepEqual(verdictOf(lines, team, 'day', '2026-12-01'), { return: 0.004, benchmark: 0.002, verdict: 'positive' });
  assert.deepEqual(verdictOf(lines, team, 'week', '2026-11-30'), UNKNOWN);
  assert.deepEqual(verdictOf(lines, team, 'day', '2026-12-02'), UNKNOWN);
  assert.deepEqual(verdictOf([], team, 'day', '2026-12-01'), { return: null, benchmark: null, verdict: null });
});
