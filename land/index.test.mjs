import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, copyFile, appendFile, writeFile, rm, readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openLand, emptyLand, validateState } from './index.mjs';

test('a land is opened on its data folder: facts, state, orders and the judge\'s files are read and written there and nowhere else', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'jala-land-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await copyFile(fileURLToPath(new URL('./facts.json', import.meta.url)), path.join(dir, 'facts.json'));
  const land = openLand(dir), facts = land.loadFacts();
  assert.equal(await land.readState(), null); // no state yet
  assert.deepEqual(await land.readVerdicts(), []);
  assert.equal(await land.readJudge(), null); // no judge yet: nothing is known
  assert.deepEqual(await land.readOrders(0), { orders: [], offset: 0 });
  const state = emptyLand(facts, Date.parse('2026-12-01T10:00:00Z'));
  await land.writeState(state, facts);
  assert.deepEqual(await land.readState(), state);
  await assert.rejects(land.writeState({ ...state, version: 2 }, facts), /refusing to write an invalid state/);
  await appendFile(path.join(dir, 'orders.jsonl'), '{"id":"o-1","kind":"tavern.dismiss"}\n');
  const read = await land.readOrders(0);
  assert.deepEqual(read.orders.map((o) => o.id), ['o-1']);
  assert.deepEqual((await land.readOrders(read.offset)).orders, []);
  const team = facts.teams[0].id;
  await writeFile(path.join(dir, 'verdicts.jsonl'), `${JSON.stringify({ team, day: '2026-12-01', return: 0.002, benchmark: 0.001, verdict: 'positive' })}\nnot json\n`);
  assert.deepEqual((await land.readVerdicts()).map((l) => l.verdict), ['positive']);
  await writeFile(path.join(dir, 'judge.json'), '{half');
  assert.equal(await land.readJudge(), null); // one that cannot be read is not known either
  await writeFile(path.join(dir, 'judge.json'), JSON.stringify({ version: 1, teams: { [team]: { value: 101.5 } } }));
  assert.equal((await land.readJudge()).teams[team].value, 101.5);
  assert.deepEqual((await readdir(dir)).sort(), ['facts.json', 'judge.json', 'orders.jsonl', 'state.json', 'verdicts.jsonl']);
  await writeFile(path.join(dir, 'state.json'), '{half');
  await assert.rejects(land.readState()); // a state that cannot be read is an error, not an empty land
  assert.deepEqual(validateState(state, facts), []);
});
