import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { makeConfig } from './config.mjs';
import { signerEnv, signerEnvOf, signerTokenFile } from './signer.mjs';

test('the signer\'s variables: its address always, the token only when there is one', () => {
  assert.deepEqual(signerEnv('http://127.0.0.1:9470', 'abc'), { JALA_SIGNER_URL: 'http://127.0.0.1:9470', JALA_SIGNER_BEARER: 'abc' });
  assert.deepEqual(signerEnv('http://127.0.0.1:9470', null), { JALA_SIGNER_URL: 'http://127.0.0.1:9470' });
  assert.equal(signerTokenFile(makeConfig(), 'amm'), '/Users/Jala/.jala-land/signer/amm.token');
});

test('each team gets its own token and no other\'s; a team without a token file gets none', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'jala-launcher-signer-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const config = makeConfig({ home: root, privateDir: path.join(root, 'private'), signerUrl: 'http://127.0.0.1:29470' });
  await mkdir(path.dirname(signerTokenFile(config, 'amm')), { recursive: true });
  await writeFile(signerTokenFile(config, 'amm'), `${'a'.repeat(64)}\n`, { mode: 0o600 });
  await writeFile(signerTokenFile(config, 'lend'), '', { mode: 0o600 });
  assert.deepEqual(await signerEnvOf(config, 'amm'), { JALA_SIGNER_URL: 'http://127.0.0.1:29470', JALA_SIGNER_BEARER: 'a'.repeat(64) });
  assert.deepEqual(await signerEnvOf(config, 'lend'), { JALA_SIGNER_URL: 'http://127.0.0.1:29470' });
  assert.deepEqual(await signerEnvOf(config, 'third'), { JALA_SIGNER_URL: 'http://127.0.0.1:29470' });
});
