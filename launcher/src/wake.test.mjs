import test from 'node:test';
import assert from 'node:assert/strict';
import { instantOf, deciderOf, validateState } from '../../land/index.mjs';
import { makeConfig } from './config.mjs';
import { landAtStart } from './land-start.mjs';
import { noticeOf } from './conversation.mjs';
import { wakeAsked, wakeStep, wakeTaken } from './wake.mjs';
import { testFacts } from './testing.mjs';

const facts = testFacts(), config = makeConfig(), DAY = '2026-12-01', at = (h, m = 0, date = DAY) => instantOf(date, h, m, facts.clock.timezone);
const [team] = facts.teams.map((t) => t.id), decider = deciderOf(facts, team).id, OK = { ok: true }, call = (reason) => JSON.stringify({ reason });
const land = () => landAtStart(null, facts, at(9), false).state;
/** The program calls at `now`; the tick offers the wake and starts it (or `given` refuses it). Returns the candidate. */
const wake = (state, now, given = OK) => { wakeAsked(state, { facts, now }, team, call('Out of range.')); const c = wakeStep(state, { facts, config, now }, team); if (c) wakeTaken(state, { facts, now }, team, given); return c; };

test('a call becomes a wake of the team\'s decider, offered until it is taken, then counted', () => {
  const state = land();
  assert.equal(wakeStep(state, { facts, config, now: at(10) }, team), null); // nobody called
  wakeAsked(state, { facts, now: at(10) }, team, call('ETH moved 4 %.'));
  const c = wakeStep(state, { facts, config, now: at(10) }, team);
  assert.deepEqual(c, { agent: decider, kind: 'wake', slot: `wake@${DAY}#1`, wake: { reason: 'ETH moved 4 %.', at: new Date(at(10)).toISOString() } });
  assert.deepEqual(wakeStep(state, { facts, config, now: at(10, 1) }, team), c); // it waits while it cannot start (a session of the team runs)
  wakeTaken(state, { facts, now: at(10, 2) }, team, OK);
  assert.equal(wakeStep(state, { facts, config, now: at(10, 3) }, team), null);
  assert.deepEqual(state.launcher.wakes[team], { day: DAY, count: 1, last: new Date(at(10, 2)).toISOString(), waiting: null });
  assert.equal(noticeOf(state, decider), null);
  assert.deepEqual(validateState(state, facts), []);
});

test('the bounds: `perDay` a land day and `gapMinutes` apart; a new day counts afresh, the gap runs across it', () => {
  const state = land();
  for (const h of [9, 11, 13, 15]) assert.equal(wake(state, at(h)).slot, `wake@${DAY}#${(h - 7) / 2}`);
  assert.equal(wake(state, at(17)), null);
  assert.equal(noticeOf(state, decider), 'The last wake your team\'s program asked for (desk/wake.json, at 17:00) was dropped: your team had been woken 4 times today already.');
  // After midnight it is still the same land day; the next morning counts afresh, but not within the gap of the last one.
  assert.equal(wake(state, at(2, 0, '2026-12-02')), null);
  assert.match(noticeOf(state, decider), /woken 4 times today already/);
  const late = land();
  wake(late, at(6, 30, '2026-12-02'));
  assert.equal(wake(late, at(7, 10, '2026-12-02')), null);
  assert.match(noticeOf(late, decider), /at 07:10\) was dropped: the last wake started less than 60 minutes before\.$/);
  assert.equal(wake(late, at(7, 30, '2026-12-02')).slot, 'wake@2026-12-02#1');
});

test('never while the team is paused, in a back-off, or its decider away; a call not as described or one too many is dropped', () => {
  const refused = (prepare, why) => {
    const state = land();
    prepare(state);
    assert.equal(wake(state, at(10)), null);
    assert.equal(state.launcher.wakes[team].waiting, null);
    assert.match(noticeOf(state, decider), why);
  };
  refused((s) => { s.teams[team].status = 'paused'; }, /dropped: the team was paused\.$/);
  refused((s) => { s.backoff = { until: new Date(at(11)).toISOString(), reason: 'limit' }; }, /dropped: every session was stopped for a while\.$/);
  refused((s) => { s.agents[decider].where = { kind: 'at', island: 'nowhere', spot: 'x' }; }, /dropped: you were away from your island\.$/);
  const state = land();
  wakeAsked(state, { facts, now: at(10) }, team, '{ "why": "no reason" }');
  assert.match(noticeOf(state, decider), /dropped: it must be \{ "reason": "<text>" \}\.$/);
  wakeAsked(state, { facts, now: at(10) }, team, call('First.'));
  wakeAsked(state, { facts, now: at(10, 1) }, team, call('Second.'));
  assert.equal(state.launcher.wakes[team].waiting.reason, 'First.');
  assert.match(noticeOf(state, decider), /at 10:01\) was dropped: another wake was already waiting to start\.$/);
  // One that does not fit what is left of the day is dropped and not counted.
  assert.equal(wake(state, at(11), { ok: false, reason: '$0.50 is left of today\'s $15.00, and it may cost $1.00' }).agent, decider);
  assert.deepEqual([state.launcher.wakes[team].count, state.launcher.wakes[team].waiting], [0, null]);
  assert.match(noticeOf(state, decider), /dropped: \$0\.50 is left of today's \$15\.00, and it may cost \$1\.00\.$/);
});
