import test from 'node:test';
import assert from 'node:assert/strict';
import { judgeOf, scoreLines } from './scores.mjs';
import { testFacts } from './testing.mjs';

const facts = testFacts(), [team, other] = facts.teams.map((t) => t.id), DAY = '2026-12-01';
const said = (judge, verdicts) => scoreLines(facts, { judge, verdicts, teamId: team, day: DAY }).split('\n');

test('what judge.json says of a team: a figure that is missing, not a number or of another team is unknown, never 0', () => {
  const judge = { version: 1, teams: { [team]: { value: 102.31, funded: 100, valuedAt: '2026-12-01T14:00:05Z' }, [other]: { value: null, funded: '100', valuedAt: 'soon' } } };
  assert.deepEqual(judgeOf(judge, team), { value: 102.31, funded: 100, valuedAt: '2026-12-01T14:00:05Z' });
  for (const unknown of [judgeOf(judge, other), judgeOf(judge, 'nobody'), judgeOf(null, team), judgeOf({ teams: null }, team), judgeOf([], team)]) assert.deepEqual(unknown, { value: null, funded: null, valuedAt: null });
});

test('the scores: the wallet as last valued, today\'s running figures, and the last day before that the judge wrote of', () => {
  const judge = { teams: { [team]: { value: 102.31, funded: 100, valuedAt: '2026-12-01T14:00:05Z' } } };
  const verdicts = [
    { team, day: '2026-11-29', return: 0.01, benchmark: 0, verdict: 'positive' },
    { team, day: '2026-11-30', return: 0.0042, benchmark: -0.001, verdict: 'positive' },
    { team: other, day: '2026-11-30', return: -0.5, benchmark: 0, verdict: 'negative' },
    { team, week: '2026-11-30', return: 0.2, benchmark: 0, verdict: 'positive' },
    { team, day: DAY, return: 0.0011, benchmark: 0.0002, verdict: null },
    { team, day: '2026-12-02', return: 9, benchmark: 9, verdict: 'positive' }, // a day not yet come is not "before"
  ];
  assert.deepEqual(said(judge, verdicts), [
    'The judge values your team\'s wallet at $102.31, of $100.00 the king put in (valued 2026-12-01 14:00).',
    'Today so far: 2026-12-01, return +0.11 % against +0.020 % for the benchmark, verdict –. The last day before: 2026-11-30, return +0.42 % against −0.10 % for the benchmark, verdict positive.',
  ]);
  // The last line of a day is the one that holds.
  assert.match(said(judge, [...verdicts, { team, day: DAY, return: 0.003, benchmark: 0.001, verdict: 'positive' }])[1], /^Today so far: 2026-12-01, return \+0\.30 % against \+0\.10 % for the benchmark, verdict positive\./);
});

test('with no judge yet, everything is "–": no file, no line, no figure is ever written as 0', () => {
  assert.deepEqual(said(null, []), [
    'The judge values your team\'s wallet at –, of – the king put in (valued –).',
    'Today so far: 2026-12-01, return – against – for the benchmark, verdict –. The last day before: –.',
  ]);
  assert.equal(said(null, [{ team, day: '2026-11-30', return: null, benchmark: 'x', verdict: 'maybe' }])[1], 'Today so far: 2026-12-01, return – against – for the benchmark, verdict –. The last day before: 2026-11-30, return – against – for the benchmark, verdict –.');
  // A real 0 is a figure; an unknown one beside it stays unknown.
  assert.equal(said({ teams: { [team]: { value: null, funded: 0 } } }, [])[0], 'The judge values your team\'s wallet at –, of $0.00 the king put in (valued –).');
});
