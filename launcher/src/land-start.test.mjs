import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyLand, validateState } from '../../land/index.mjs';
import { landAtStart } from './land-start.mjs';
import { testFacts } from './testing.mjs';

const facts = testFacts(), T = Date.parse('2026-12-01T10:00:00Z'), [agent] = facts.agents.map((a) => a.id), [team] = facts.teams.map((t) => t.id);

test('with no state the launcher starts a new land: nothing invented, nobody at work, on the real clock', () => {
  const { state, fresh } = landAtStart(null, facts, T, false);
  assert.deepEqual([fresh, state.simulated, state.backoff, state.launcher, state.clock.epoch], [true, false, null, { since: new Date(T).toISOString(), talk: null, talked: [], sentHome: null }, null]);
  assert.ok(Object.values(state.agents).every((a) => a.activity === null && a.session === null));
  assert.deepEqual(validateState(state, facts), []);
});

test('it goes on from the land it left, shows nobody at work, and takes in what the facts have gained', () => {
  const previous = landAtStart(null, facts, T, false).state;
  previous.agents[agent].activity = { tool: 'Bash', text: 'pnpm check', at: new Date(T).toISOString() };
  previous.agents[agent].session = 'abc';
  previous.teams[team].status = 'paused';
  previous.teams[team].programs.running = true;
  previous.orders = { lastCarriedOut: 'o-9', count: 9 };
  Object.assign(previous.teams[team], { wallet: null, value: 200 }); // what the state held before the judge held it
  const grown = structuredClone(facts);
  grown.islands.push({ ...facts.islands.find((i) => i.id === facts.teams[0].island), id: 'third', cx: 70, cy: 70 });
  grown.teams.push({ ...facts.teams[0], id: 'third', name: 'the third team', island: 'third', repository: '/somewhere/third' });
  grown.agents.push({ id: 'third-quant', team: 'third', role: facts.agents[0].role, sprite: 'fable' });
  const { state, fresh } = landAtStart(previous, grown, T + 1000, false);
  assert.deepEqual([fresh, state.agents[agent].activity, state.agents[agent].session, state.teams[team].status, state.orders.count, state.teams[team].programs.running], [false, null, 'abc', 'paused', 9, null]);
  assert.deepEqual([state.teams.third.name, state.teams.third.day.return, state.agents['third-quant'].where.island], ['the third team', null, 'third']); // one new entry in the facts, and nothing else
  assert.deepEqual(['wallet' in state.teams[team], 'value' in state.teams[team]], [false, false]);
  assert.deepEqual(validateState(state, grown), []);
});

test('an invented land is not continued by a real launcher, and a real land is never given to a dry run', () => {
  const simulated = { ...emptyLand(facts, T), simulated: true, sim: { seed: 1 } }, dry = landAtStart(null, facts, T, true).state, real = landAtStart(null, facts, T, false).state;
  assert.deepEqual([landAtStart(simulated, facts, T, false).fresh, landAtStart(simulated, facts, T, false).state.sim], [true, undefined]);
  assert.deepEqual([landAtStart(dry, facts, T, false).fresh, landAtStart(dry, facts, T, false).state.simulated], [true, false]);
  assert.deepEqual([dry.simulated, landAtStart(dry, facts, T, true).fresh, landAtStart(simulated, facts, T, true).fresh], [true, false, true]); // a dry run goes on from its own, not from the simulator's
  assert.throws(() => landAtStart(real, facts, T, true), /this land is real/);
});

test('a state kept from before the Patron\'s id changed names him by his new one', () => {
  const previous = landAtStart(null, facts, T, false).state, [old] = facts.patron.formerly;
  previous.tavern.table = [agent, old];
  previous.tavern.conversation = [{ who: old, text: 'Be brief.', time: new Date(T).toISOString() }, { who: agent, text: 'Yes.', time: new Date(T).toISOString() }];
  previous.petitions = [{ id: 'p-1', team, kind: 'rpc', text: 'x', time: new Date(T).toISOString(), usableAt: null, state: 'granted', by: old }, { id: 'p-2', team, kind: 'contract', text: 'y', time: new Date(T).toISOString(), usableAt: new Date(T).toISOString(), state: 'granted', by: 'delay' }];
  const { state } = landAtStart(previous, facts, T + 1000, false);
  assert.deepEqual([state.tavern.table, state.tavern.conversation.map((l) => l.who), state.petitions.map((p) => p.by)], [[agent, facts.patron.id], [facts.patron.id, agent], [facts.patron.id, 'delay']]);
  assert.deepEqual(validateState(state, facts), []);
});
