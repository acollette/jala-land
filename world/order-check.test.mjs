import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkOrder, orderId } from './order-check.mjs';

const facts = JSON.parse(readFileSync(new URL('../land/facts.json', import.meta.url), 'utf8'));
const teams = facts.teams.map((t) => t.id), [team] = teams;
const check = (body) => checkOrder(body, facts.orders, teams);

test('each kind of order the land declares is accepted with its own fields and nothing else', () => {
  assert.deepEqual(check({ kind: 'petition.answer', petition: 'p-1', answer: 'grant', extra: 1 }), { ok: true, order: { kind: 'petition.answer', petition: 'p-1', answer: 'grant' } });
  assert.deepEqual(check({ kind: 'decree', team, text: '  Hold the hedge.\u0007 ' }).order, { kind: 'decree', team, text: 'Hold the hedge.' });
  assert.deepEqual(check({ kind: 'team.pause', team }).order, { kind: 'team.pause', team });
  assert.deepEqual(check({ kind: 'team.resume', team }).order, { kind: 'team.resume', team });
  assert.deepEqual(check({ kind: 'team.call', team }).order, { kind: 'team.call', team }); // no words: a plain call
  assert.deepEqual(check({ kind: 'team.call', team, text: ' Look at the hedge. ' }).order, { kind: 'team.call', team, text: 'Look at the hedge.' });
  assert.deepEqual(check({ kind: 'tavern.summon' }).order, { kind: 'tavern.summon' }); // no teams: all of them
  assert.deepEqual(check({ kind: 'tavern.summon', teams: [team, team], topic: ' gas ' }).order, { kind: 'tavern.summon', teams: [team], topic: 'gas' });
  assert.deepEqual(check({ kind: 'tavern.summon', teams, topic: '   ' }).order, { kind: 'tavern.summon', teams });
  assert.deepEqual(check({ kind: 'tavern.dismiss', team }).order, { kind: 'tavern.dismiss' });
  assert.deepEqual(check({ kind: 'tavern.say', text: 'Well done.' }).order, { kind: 'tavern.say', text: 'Well done.' });
});

test('what is not an order is refused, with the reason', () => {
  for (const body of [null, [], 'decree', 3]) assert.equal(check(body).ok, false);
  assert.match(check({ kind: 'funds.back' }).problems[0], /kind must be one of/);
  assert.match(check({ kind: 'constructor' }).problems[0], /kind must be one of/);
  assert.deepEqual(check({ kind: 'decree', team: 'nobody' }).problems, [`team must be one of: ${teams.join(', ')}`, 'text must be a text']);
  assert.equal(check({ kind: 'decree', team, text: 'x'.repeat(facts.orders.decree.text.max + 1) }).ok, false);
  assert.equal(check({ kind: 'team.call', team, text: 'x'.repeat(facts.orders['team.call'].text.max + 1) }).ok, false);
  assert.equal(check({ kind: 'team.call', team: 'nobody' }).ok, false);
  assert.equal(check({ kind: 'petition.answer', petition: 'p-1', answer: 'maybe' }).ok, false);
  assert.equal(check({ kind: 'petition.answer', petition: '', answer: 'grant' }).ok, false);
  assert.equal(check({ kind: 'tavern.summon', teams: [] }).ok, false);
  assert.equal(check({ kind: 'tavern.summon', teams: ['nobody'] }).ok, false);
  assert.equal(check({ kind: 'tavern.say', text: 42 }).ok, false);
});

test('ids sort in the order the orders were given', () => {
  const ids = [orderId(1000, 0), orderId(1000, 1), orderId(1001, 2), orderId(99999999, 3)];
  assert.deepEqual([...ids].sort(), ids);
});
