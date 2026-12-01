import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readDesk, writeDecree, takeAsk, takeWake, takeBuy } from './desk.mjs';
import { NO_WISH } from './desk-read.mjs';

async function repository(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'jala-launcher-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('a desk is read as its README lays it out: the wish, the view, the recaps by their day, the petitions', async (t) => {
  const repo = await repository(t), desk = path.join(repo, 'desk');
  assert.deepEqual(await readDesk(repo), { wish: NO_WISH, view: null, recaps: [], petitions: [] }); // no desk at all
  for (const dir of ['recap', 'petitions']) await mkdir(path.join(desk, dir), { recursive: true });
  await writeFile(path.join(desk, 'next.json'), '{ "model": "opus", "effort": "high", "tonight": "tavern", "note": "" }');
  await writeFile(path.join(desk, 'view.json'), '{ "updatedAt": "2026-12-02T10:00:00Z", "summary": "Flat.", "positions": [], "watching": [] }');
  await writeFile(path.join(desk, 'recap', '2026-12-02.md'), '## Did\nB\n## Discussed\n\n## Plan\nP\n');
  await writeFile(path.join(desk, 'recap', '2026-12-01.md'), '## Did\nA\n');
  for (const name of ['.gitkeep', 'notes.md', '2026-12-03.txt']) await writeFile(path.join(desk, 'recap', name), 'not a recap');
  await writeFile(path.join(desk, 'petitions', '001-router.md'), 'contract: the router\n');
  await writeFile(path.join(desk, 'petitions', '.gitkeep'), '');
  const read = await readDesk(repo);
  assert.deepEqual(read.wish, { model: 'opus', effort: 'high', tonight: 'tavern', note: '' });
  assert.deepEqual(read.view, { updatedAt: '2026-12-02T10:00:00.000Z', summary: 'Flat.', positions: [], watching: [] });
  assert.deepEqual(read.recaps, [{ day: '2026-12-01', did: 'A', discussed: '', plan: '' }, { day: '2026-12-02', did: 'B', discussed: '', plan: 'P' }]);
  assert.deepEqual(read.petitions, [{ name: '001-router.md', markdown: 'contract: the router\n' }]);
});

test('a question, its answer and a call for a wake are taken off the desk: read once, then gone', async (t) => {
  const repo = await repository(t), desk = path.join(repo, 'desk');
  assert.deepEqual(await takeAsk(repo), { ask: null, answer: null }); // no desk at all
  await mkdir(desk, { recursive: true });
  await writeFile(path.join(desk, 'ask.json'), '{ "to": "quant", "text": "Why?" }');
  await writeFile(path.join(desk, 'answer.json'), '{ "text": "Because." }');
  assert.deepEqual(await takeAsk(repo), { ask: '{ "to": "quant", "text": "Why?" }', answer: '{ "text": "Because." }' });
  assert.deepEqual(await readdir(desk), []);
  assert.deepEqual(await takeAsk(repo), { ask: null, answer: null });
  // The program's call for a wake too.
  await writeFile(path.join(desk, 'wake.json'), '{ "reason": "Out of range." }');
  assert.equal(await takeWake(repo), '{ "reason": "Out of range." }');
  assert.deepEqual([await readdir(desk), await takeWake(repo)], [[], null]);
  // And what a session buys.
  await writeFile(path.join(desk, 'buy.json'), '{ "item": "session" }');
  assert.equal(await takeBuy(repo), '{ "item": "session" }');
  assert.deepEqual([await readdir(desk), await takeBuy(repo)], [[], null]);
});

test('a decree is put on the desk once, under its order\'s id, and never rewritten', async (t) => {
  const repo = await repository(t), decree = { id: 'o-1796000000000-0000', text: 'Hold the hedge.' };
  await writeDecree(repo, decree, '2026-12-01 10:00');
  await writeDecree(repo, { ...decree, text: 'Something else.' }, '2026-12-01 11:00');
  assert.deepEqual(await readdir(path.join(repo, 'desk', 'decrees')), ['o-1796000000000-0000.md']);
  assert.equal(await readFile(path.join(repo, 'desk', 'decrees', 'o-1796000000000-0000.md'), 'utf8'), '# The Patron\'s decree of 2026-12-01 10:00\n\nHold the hedge.\n');
});
