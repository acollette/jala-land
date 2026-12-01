import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, appendFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readLedger, appendLedger, entryOf, stopOf, endedWell, countedUsd, readingOf } from './ledger.mjs';
import { emptySummary } from './stream.mjs';

const spec = { team: 'amm', agent: 'amm-quant', kind: 'work', slot: 'day@2026-12-01/09:00', day: '2026-12-01', sessionId: 'abc', grant: { model: 'opus', effort: 'high', capUsd: 2.5 } };
const result = { subtype: 'success', isError: false, numTurns: 7, durationMs: 60000, costUsd: 0.42, inputTokens: 100, outputTokens: 200, cacheReadTokens: 300, cacheCreationTokens: 400, modelUsage: { m: {} }, text: 'Done.' };
const outcome = (more = {}, summary = {}) => ({ summary: { ...emptySummary(), messages: 5, toolUses: 3, result, ...summary }, exitCode: 0, timedOut: false, stopped: false, spawnError: null, ...more });
const AT = Date.parse('2026-12-01T09:10:00Z');

test('a session becomes one line: when, whose, what kind, what was granted, and the figures it gave', () => {
  assert.deepEqual(entryOf(spec, outcome(), AT), {
    time: '2026-12-01T09:10:00.000Z', day: '2026-12-01', team: 'amm', agent: 'amm-quant', kind: 'work', slot: 'day@2026-12-01/09:00', model: 'opus', effort: 'high', capUsd: 2.5, bought: false, sessionId: 'abc',
    subtype: 'success', isError: false, stop: null, exitCode: 0, numTurns: 7, durationMs: 60000, costUsd: 0.42, inputTokens: 100, outputTokens: 200, cacheReadTokens: 300, cacheCreationTokens: 400, modelUsage: { m: {} }, messages: 5, toolUses: 3,
  });
  assert.equal(endedWell(entryOf(spec, outcome(), AT)), true);
});

test('a session ended before its result has no figure, and none is invented; why it ended is said', () => {
  const cut = entryOf(spec, outcome({ timedOut: true, exitCode: null }, { result: null }), AT);
  assert.deepEqual([cut.stop, cut.costUsd, cut.numTurns, cut.isError, cut.subtype, cut.inputTokens], ['limit', null, null, null, null, null]);
  assert.equal(endedWell(cut), false);
  assert.equal(countedUsd(cut), 2.5); // an unknown cost counts as the whole cap, never as nothing
  assert.equal(countedUsd(entryOf(spec, outcome(), AT)), 0.42);
  assert.equal(stopOf(outcome({ stopped: true })), 'stopped');
  assert.equal(stopOf(outcome({ spawnError: 'ENOENT' })), 'spawn');
  assert.equal(stopOf(outcome({ timedOut: true }, { stop: 'rate-limit' })), 'rate-limit'); // what the stream said comes first
  assert.equal(endedWell(entryOf(spec, outcome({}, { result: { ...result, isError: true, subtype: 'error_max_budget_usd' } }), AT)), false);
});

test('the ledger remembers which turns were given and what each team\'s day counts for', () => {
  const line = (more) => ({ team: 'amm', agent: 'amm-quant', slot: 's1', day: '2026-12-01', costUsd: 0.5, capUsd: 2.5, ...more });
  const reading = readingOf([line(), line({ agent: 'amm-manager', costUsd: null }), line({ team: 'lend', agent: 'lend-quant', costUsd: 1 }), line({ day: '2026-11-30', slot: 's0', costUsd: 9 }), line({ slot: 's9', costUsd: 2, bought: true })]);
  assert.deepEqual([reading.done('s1', 'amm-quant'), reading.done('s1', 'amm-manager'), reading.done('s2', 'amm-quant'), reading.done('s1', 'lend-manager')], [true, true, false, false]);
  assert.deepEqual([reading.spent('amm', '2026-12-01'), reading.spent('lend', '2026-12-01'), reading.spent('amm', '2026-11-30'), reading.spent('amm', '2026-12-02')], [3, 1, 9, 0]);
});

test('lines are appended and read back; no file is an empty ledger; a broken line is passed over', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'jala-launcher-')), file = path.join(dir, 'deep', 'ledger.jsonl');
  t.after(() => rm(dir, { recursive: true, force: true }));
  assert.deepEqual(await readLedger(file), []);
  await appendLedger(file, { slot: 'a' });
  await appendFile(file, 'half a li\n\n');
  await appendLedger(file, { slot: 'b' });
  assert.deepEqual(await readLedger(file), [{ slot: 'a' }, { slot: 'b' }]);
});
