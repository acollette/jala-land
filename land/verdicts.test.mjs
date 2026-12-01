import test from 'node:test';
import assert from 'node:assert/strict';
import { verdictOf, periodsOf } from './verdicts.mjs';

const lines = [
  { team: 'amm', week: '2026-12-07', return: 0.01, benchmark: 0, verdict: 'positive', startUsd: 100 },
  { team: 'amm', day: '2026-12-02', return: 0.001, benchmark: 0.002, verdict: null },
  { team: 'amm', day: '2026-12-01', return: 0.003, benchmark: 0.001, verdict: 'positive', startUsd: 105 },
  { team: 'amm', day: '2026-12-02', return: 0.002, benchmark: 0.001, verdict: 'positive', startUsd: 'a lot' },
  { team: 'lend', day: '2026-12-01', return: 0.5, benchmark: 0, verdict: 'positive' },
  'not a line',
];

test('the last line of a period holds', () => {
  assert.deepEqual(verdictOf(lines, 'amm', 'day', '2026-12-02'), { return: 0.002, benchmark: 0.001, verdict: 'positive' });
  assert.deepEqual(verdictOf(lines, 'amm', 'day', '2026-12-03'), { return: null, benchmark: null, verdict: null });
});

test('a team\'s periods come oldest first, one each, with the value at their start or null', () => {
  assert.deepEqual(periodsOf(lines, 'amm', 'day'), [
    { date: '2026-12-01', return: 0.003, benchmark: 0.001, verdict: 'positive', startUsd: 105 },
    { date: '2026-12-02', return: 0.002, benchmark: 0.001, verdict: 'positive', startUsd: null },
  ]);
  assert.deepEqual(periodsOf(lines, 'amm', 'week').map((w) => [w.date, w.startUsd]), [['2026-12-07', 100]]);
  assert.deepEqual(periodsOf(lines, 'nobody', 'day'), []);
});
