import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, appendFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadFacts } from './facts.mjs';
import { emptyLand } from './state.mjs';
import { writeState, readState, readOrders } from './store.mjs';

const facts = loadFacts();

test('the state is written whole, and an invalid one is not written at all', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'jala-land-')), file = path.join(dir, 'state.json');
  t.after(() => rm(dir, { recursive: true, force: true }));
  const state = emptyLand(facts);
  await writeState(state, facts, file);
  assert.deepEqual(await readState(file), state);
  assert.deepEqual(await readdir(dir), ['state.json']); // the temporary file became the state
  await assert.rejects(writeState({ ...state, version: 2 }, facts, file), /refusing to write an invalid state: version must be 1/);
  assert.deepEqual(await readState(file), state);
});

test('orders are read once each, a whole line at a time', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'jala-land-')), file = path.join(dir, 'orders.jsonl');
  t.after(() => rm(dir, { recursive: true, force: true }));
  assert.deepEqual(await readOrders(file, 0), { orders: [], offset: 0 }); // no file yet
  await appendFile(file, '{"id":"o-1","kind":"tavern.dismiss"}\nnot json\n{"id":"o-2","kind":"tavern.say","text":"é"}\n{"id":"o-3"');
  const first = await readOrders(file, 0);
  assert.deepEqual(first.orders.map((o) => o.id), ['o-1', 'o-2']);
  assert.deepEqual((await readOrders(file, first.offset)).orders, []); // half a line waits
  await appendFile(file, ',"kind":"tavern.dismiss"}\n');
  const second = await readOrders(file, first.offset);
  assert.deepEqual(second.orders.map((o) => o.id), ['o-3']);
  assert.deepEqual(await readOrders(file, second.offset), { orders: [], offset: second.offset });
});
