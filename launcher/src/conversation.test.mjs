import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyLand, validateState } from '../../land/index.mjs';
import { notebook, openTalk, speakerAt, addLine, patronSpeaks, endTalk, sendHome, summonsTalk, LINE_MAX } from './conversation.mjs';
import { tableOf } from './schedule.mjs';
import { testFacts } from './testing.mjs';

const facts = testFacts(), patron = facts.patron.id, T = Date.parse('2026-12-01T19:00:00Z'), [a, b, c] = facts.agents.map((x) => x.id);
const talkOf = (more = {}) => ({ id: 'tavern@2026-12-01', kind: 'tavern', place: tableOf(facts), speakers: [a, b, c], topic: null, until: T + 3600000, day: '2026-12-01', ...more });

test('a talk has a declared number of rounds, and the speakers take turns in their order', () => {
  const state = emptyLand(facts, T);
  state.tavern.conversation = [{ who: a, text: 'Yesterday.', time: new Date(T - 86400000).toISOString() }];
  openTalk(state, facts, talkOf({ topic: 'gas' }), 2);
  const talk = notebook(state).talk;
  assert.deepEqual([talk.turn, talk.turns, talk.phase, talk.took, state.tavern.topic, state.tavern.conversation], [0, 6, 'talking', [], 'gas', []]); // yesterday's talk is cleared
  const order = [];
  for (; talk.turn < talk.turns; talk.turn++) order.push(speakerAt(talk));
  assert.deepEqual(order, [a, b, c, a, b, c]);
  assert.deepEqual(validateState(state, facts), []);
});

test('what the Patron said while the speakers were on their way is kept for the first of them', () => {
  const state = emptyLand(facts, T);
  addLine(state, a, 'An old line.', T - 5000);
  patronSpeaks(state, facts, 'Be brief.', T - 2000);
  patronSpeaks(state, facts, 'And honest.', T - 1000);
  openTalk(state, facts, talkOf(), 1);
  assert.deepEqual(state.tavern.conversation.map((l) => [l.who, l.text]), [[patron, 'Be brief.'], [patron, 'And honest.']]);
  assert.deepEqual(state.tavern.table, [patron]);
});

test('lines are kept as said, cut when too long, and the oldest leave; when the Patron speaks the talk lasts until someone has answered', () => {
  const state = emptyLand(facts, T);
  openTalk(state, facts, talkOf(), 1);
  const talk = notebook(state).talk;
  addLine(state, a, '  A line.  ', T); addLine(state, b, '   ', T); addLine(state, b, 'x'.repeat(5000), T + 1);
  assert.deepEqual(state.tavern.conversation.map((l) => [l.who, l.text.length, l.time]), [[a, 7, new Date(T).toISOString()], [b, LINE_MAX, new Date(T + 1).toISOString()]]);
  talk.turn = 3; // all the rounds are done
  patronSpeaks(state, facts, 'One more thing.', T + 2);
  assert.equal(talk.turns, 4);
  patronSpeaks(state, facts, 'And another.', T + 3);
  assert.deepEqual([talk.turns, state.tavern.table], [4, [patron]]); // one answer is owed, not two; he sits once
  talk.phase = 'closing';
  patronSpeaks(state, facts, 'Too late.', T + 4);
  assert.equal(talk.turns, 4);
  for (let k = 0; k < 80; k++) addLine(state, a, `line ${k}`, T + 10 + k);
  assert.deepEqual([state.tavern.conversation.length, state.tavern.conversation.at(-1).text], [60, 'line 79']);
  assert.deepEqual(validateState(state, facts), []);
});

test('a talk that ends is remembered as held; the summons that called it is over; sent home, the table empties for the night', () => {
  const state = emptyLand(facts, T), book = notebook(state);
  state.tavern.summons = { teams: [facts.teams[0].id], topic: 'gas', time: new Date(T).toISOString() };
  assert.equal(summonsTalk(state), `summons@${new Date(T).toISOString()}`);
  openTalk(state, facts, talkOf({ id: summonsTalk(state), kind: 'summons' }), 1);
  endTalk(state);
  assert.deepEqual([book.talk, book.talked, state.tavern.summons, summonsTalk(state)], [null, [`summons@${new Date(T).toISOString()}`], null, null]);
  endTalk(state); // nothing to end
  // A talk of the night ends without touching a summons that is another's.
  state.tavern.summons = { teams: [facts.teams[0].id], topic: null, time: new Date(T + 1).toISOString() };
  openTalk(state, facts, talkOf(), 1);
  endTalk(state);
  assert.notEqual(state.tavern.summons, null);
  openTalk(state, facts, talkOf({ id: 'tavern@2026-12-02' }), 1);
  patronSpeaks(state, facts, 'Go home.', T);
  sendHome(state, facts, '2026-12-02');
  assert.deepEqual([book.talk, state.tavern.summons, state.tavern.table, book.sentHome, book.talked.at(-1)], [null, null, [], '2026-12-02', 'tavern@2026-12-02']);
  assert.deepEqual(validateState(state, facts), []);
});
