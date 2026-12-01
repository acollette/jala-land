import test from 'node:test';
import assert from 'node:assert/strict';
import { loadFacts } from './facts.mjs';
import { instantOf } from './clock.mjs';
import { lifeOf, landDay, instantIn, turnAt } from './life.mjs';

const facts = loadFacts(), tz = facts.clock.timezone, at = (date, h, m = 0) => instantOf(date, h, m, tz);

test('the hours of the land\'s life are read from the facts', () => {
  const life = lifeOf(facts);
  assert.ok(life.nightEnds < life.dayStarts && life.dayStarts < life.close && life.close <= life.talkOpens);
  assert.ok(life.workTurns.length > 0 && life.nightTurns.length > 0 && life.talkRounds > 0);
  assert.ok(life.weekend.leaves.weekday > life.weekEndsOn && life.weekend.returns.weekday >= life.weekend.leaves.weekday);
  assert.equal(life.contractDelayMs, facts.life.contractUsableAfterHours * 3600000);
});

test('a day of the land runs from one morning to the next and bears its morning\'s date', () => {
  const [h, m] = facts.life.dayStartsAt.split(':').map(Number);
  assert.equal(landDay(facts, at('2026-12-01', h, m)), '2026-12-01');
  assert.equal(landDay(facts, at('2026-12-01', h, m) - 60000), '2026-11-30');
  assert.equal(landDay(facts, at('2026-12-02', 2)), '2026-12-01'); // the small hours belong to the night before
});

test('an hour of a land day is after midnight when it is earlier than the morning\'s, and the turn in force is the last struck', () => {
  assert.equal(instantIn(facts, '2026-12-01', '14:00'), at('2026-12-01', 14));
  assert.equal(instantIn(facts, '2026-12-01', '02:00'), at('2026-12-02', 2));
  const hours = ['09:00', '14:00'];
  assert.equal(turnAt(facts, '2026-12-01', hours, at('2026-12-01', 8, 59)), null);
  assert.equal(turnAt(facts, '2026-12-01', hours, at('2026-12-01', 9)), '09:00');
  assert.equal(turnAt(facts, '2026-12-01', hours, at('2026-12-01', 15)), '14:00');
  assert.equal(turnAt(facts, '2026-12-01', ['22:00', '02:00'], at('2026-12-02', 3)), '02:00');
});
