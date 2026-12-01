import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, access, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { acquireLock } from './lock.mjs';

test('two launchers cannot run: the second is refused while the first lives; a lock left by one that is gone is taken over', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'jala-launcher-')), file = path.join(dir, 'deep', 'launcher.lock');
  t.after(() => rm(dir, { recursive: true, force: true }));
  const first = await acquireLock(file);
  assert.equal((await readFile(file, 'utf8')).trim(), String(process.pid));
  await assert.rejects(acquireLock(file), new RegExp(`another launcher is running \\(process ${process.pid}`));
  await first.release();
  await assert.rejects(access(file));
  // A process id nobody has, or a file that says nothing: the lock is stale.
  for (const left of ['999999999\n', 'garbage', '']) {
    await writeFile(file, left);
    const taken = await acquireLock(file);
    assert.equal((await readFile(file, 'utf8')).trim(), String(process.pid));
    await taken.release();
  }
});
