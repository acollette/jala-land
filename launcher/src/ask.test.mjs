import test from 'node:test';
import assert from 'node:assert/strict';
import { instantOf, agentsOf, validateState } from '../../land/index.mjs';
import { makeConfig } from './config.mjs';
import { landAtStart } from './land-start.mjs';
import { askEnded, askStep, askTaken } from './ask.mjs';
import { noticeOf } from './conversation.mjs';
import { testFacts } from './testing.mjs';

const facts = testFacts(), config = makeConfig(), DAY = '2026-12-01', TURN = `day@${DAY}/09:00`;
const [team] = facts.teams.map((t) => t.id), [asker, mate] = agentsOf(facts, team);
const land = () => landAtStart(null, facts, instantOf(DAY, 9, 0, facts.clock.timezone), false).state;
const work = (agent, sessionId, more = {}) => ({ team, agent: agent.id, kind: 'work', part: 'day', slot: TURN, day: DAY, sessionId, ...more });
const ask = (to, text = 'Is the hedge on?') => JSON.stringify({ to, text });
/** A session ended: well unless told otherwise, with what was taken off the desk. */
const ended = (state, spec, desk = {}, well = true) => askEnded(state, { facts, config }, spec, well, desk);
/** The exchange's next session, started as the tick starts it; it ends as `sessionId`. */
const started = (state, sessionId) => { const c = askStep(state, team, DAY); askTaken(state, team); return { team, agent: c.agent, kind: c.kind, part: c.part, slot: c.slot, day: DAY, ask: c.ask, resume: c.resume, sessionId: c.resume ?? sessionId }; };

test('a question goes to the teammate it names, who answers in a fresh session; then the asker is resumed with the answer', () => {
  const state = land();
  ended(state, work(asker, 's-asker'), { ask: ask(mate.role) });
  const answering = askStep(state, team, DAY);
  assert.deepEqual(answering, { agent: mate.id, kind: 'answer', part: 'answer', slot: `${TURN}/ask:${asker.id}#1`, resume: null, ask: { turn: TURN, day: DAY, part: 'answer', asker: asker.id, to: mate.id, question: 'Is the hedge on?', round: 1, answer: null } });
  assert.deepEqual(askStep(state, team, DAY), answering); // offered until it is taken
  const answer = started(state, 's-mate');
  assert.equal(askStep(state, team, DAY), null);
  ended(state, answer, { answer: '{ "text": "Yes, since noon." }' });
  const resume = askStep(state, team, DAY);
  assert.deepEqual([resume.agent, resume.part, resume.slot, resume.resume, resume.ask.answer], [asker.id, 'resume', `${TURN}/ask:${asker.id}#1/resume`, 's-asker', 'Yes, since noon.']);
  ended(state, started(state));
  assert.equal(askStep(state, team, DAY), null);
  assert.deepEqual(validateState(state, facts), []);
});

test('the teammate asked resumes its own session of this turn; an answer it did not write is none', () => {
  const state = land();
  ended(state, work(mate, 's-mate'));
  ended(state, work(asker, 's-asker'), { ask: ask(mate.id) });
  const answer = started(state);
  assert.equal(answer.resume, 's-mate');
  ended(state, answer, {}, false);
  assert.deepEqual([askStep(state, team, DAY).agent, askStep(state, team, DAY).ask.answer], [asker.id, null]);
});

test('a wake is a turn of its own: its question is passed on, and the asker resumed in it', () => {
  const state = land(), slot = `wake@${DAY}#1`;
  ended(state, { team, agent: mate.id, kind: 'wake', part: null, slot, day: DAY, sessionId: 's-wake' }, { ask: ask(asker.id) });
  const answering = askStep(state, team, DAY);
  assert.deepEqual([answering.agent, answering.slot], [asker.id, `${slot}/ask:${mate.id}#1`]);
  ended(state, started(state, 's-asker'));
  assert.deepEqual([askStep(state, team, DAY).agent, askStep(state, team, DAY).resume], [mate.id, 's-wake']);
});

test('a question that cannot be passed on is not, and its agent is told once, at its next session', () => {
  const state = land(), told = (agent) => noticeOf(state, agent.id);
  for (const [spec, taken, well, why] of [
    [work(asker, 's'), { ask: ask(asker.id) }, true, /to one of /], // not to itself
    [work(asker, 's'), { ask: ask('nobody') }, true, /to one of /],
    [work(asker, 's'), { ask: '{ half' }, true, /it must be \{ "to"/],
    [work(asker, 's'), { ask: ask(mate.id) }, false, /your session did not end well/],
    [work(asker, 's', { kind: 'close', part: null, slot: `close@${DAY}` }), { ask: ask(mate.id) }, true, /read only at the end of your own work in a work turn/],
    [work(asker, 's', { part: null, slot: 'once@x' }), { ask: ask(mate.id) }, true, /read only at the end/], // a session run alone is in no turn
  ]) {
    ended(state, spec, taken, well);
    assert.equal(askStep(state, team, DAY), null);
    assert.match(told(asker), why);
    assert.equal(told(asker), null);
  }
  // The one answering asks nothing: its question is not passed on, the answer goes back.
  ended(state, work(asker, 's'), { ask: ask(mate.id) });
  ended(state, started(state, 's-mate'), { ask: ask(asker.id), answer: '{ "text": "No." }' });
  assert.deepEqual([askStep(state, team, DAY).part, askStep(state, team, DAY).ask.answer], ['resume', 'No.']);
  assert.match(told(mate), /read only at the end of your own work/);
});

test('an agent asks `askRounds` questions a turn at most; a new turn counts afresh; a step of another day is dropped', () => {
  const state = land(), round = () => { ended(state, started(state, 's-mate')); };
  ended(state, work(asker, 's-asker'), { ask: ask(mate.id) });
  round();
  ended(state, started(state), { ask: ask(mate.id, 'And the gas?') }); // the asker, resumed, asks again
  assert.equal(askStep(state, team, DAY).ask.round, 2);
  round();
  ended(state, started(state), { ask: ask(mate.id, 'A third?') });
  assert.equal(askStep(state, team, DAY), null);
  assert.equal(noticeOf(state, asker.id), 'Your last question (desk/ask.json) was not passed on: you had asked 2 questions in this turn already.');
  // The teammate has its own questions in the same turn.
  ended(state, work(mate, 's-mate2'), { ask: ask(asker.id) });
  assert.deepEqual([askStep(state, team, DAY).agent, askStep(state, team, DAY).resume], [asker.id, 's-asker']);
  // The next turn counts afresh; a step left from yesterday is not given today.
  ended(state, work(asker, 's-2', { slot: `day@${DAY}/14:00` }), { ask: ask(mate.id) });
  assert.equal(askStep(state, team, DAY).ask.round, 1);
  assert.equal(askStep(state, team, '2026-12-02'), null);
  assert.equal(askStep(state, team, DAY), null);
});
