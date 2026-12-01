import test from 'node:test';
import assert from 'node:assert/strict';
import { instantOf } from '../../land/index.mjs';
import { makeConfig } from './config.mjs';
import { landAtStart } from './land-start.mjs';
import { statusLines } from './status.mjs';
import { testFacts } from './testing.mjs';

const facts = testFacts(), config = makeConfig(), DAY = '2026-12-01', at = (h, m = 0) => instantOf(DAY, h, m, facts.clock.timezone), [one, two] = facts.teams.map((t) => t.id);

test('status says, for each team, what it did today, what it spent and has left, and what is due', () => {
  const state = landAtStart(null, facts, at(8), false).state, quant = facts.agents.find((a) => a.team === one).id;
  state.teams[two].status = 'paused';
  state.backoff = { until: new Date(at(13, 30)).toISOString(), reason: 'the subscription\'s limit was reached' };
  const entries = [
    { time: new Date(at(9, 2)).toISOString(), day: DAY, team: one, agent: quant, kind: 'work', slot: `day@${DAY}/09:00`, model: 'opus', effort: 'high', capUsd: 2.5, costUsd: 0.52, isError: false, stop: null, subtype: 'success' },
    { time: new Date(at(9, 40)).toISOString(), day: DAY, team: one, agent: 'someone', kind: 'work', slot: 'x', model: 'opus', effort: 'high', capUsd: 2.5, costUsd: null, isError: null, stop: 'limit', subtype: null },
    { time: '2026-11-30T09:00:00Z', day: '2026-11-30', team: one, agent: quant, kind: 'work', slot: 'old', model: 'sonnet', effort: 'low', capUsd: 2.5, costUsd: 5, isError: false, stop: null },
  ];
  const lines = statusLines({ facts, config, state, entries, wishes: { [one]: { model: 'opus', effort: 'high', tonight: 'tavern', note: '' } }, now: at(13) });
  assert.equal(lines[0], 'Tuesday 2026-12-01 13:00 (Europe/Lisbon); the land\'s day is 2026-12-01');
  assert.equal(lines[1], 'every session is stopped until 13:30: the subscription\'s limit was reached');
  const text = lines.join('\n');
  assert.ok(text.includes(`${state.teams[one].name} (${one}): working; the day's verdict: –; it asks for opus at high, tonight: tavern`));
  assert.ok(text.includes('  today: 2 sessions, $3.02 counted, $11.98 left of $15.00'));
  assert.ok(text.includes(`    09:02  ${quant}  work  opus/high  $0.52  ended`));
  assert.ok(text.includes('    09:40  someone  work  opus/high  cost unknown, counted as $2.50  did not end well (limit)'));
  assert.ok(text.includes(`  now: day; due: work by ${facts.agents.filter((a) => a.team === one)[1].id}`));
  assert.ok(text.includes(`${state.teams[two].name} (${two}): paused; the day's verdict: –; it asks for – at –, tonight: rest`));
  assert.ok(text.includes('  today: 0 sessions, $0.00 counted, $15.00 left of $15.00\n  now: paused'));
  assert.equal(lines.at(-1), 'next by the clock: a work turn, at 14:00');
});
