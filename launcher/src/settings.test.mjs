import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { makeConfig } from './config.mjs';
import { buildSettings, programSettings, writeSettings } from './settings.mjs';

test('the settings come from the configuration: what is allowed, the sandbox, the hosts, and the private folder closed', () => {
  const config = makeConfig(), s = buildSettings(config);
  assert.deepEqual(s.permissions, { allow: ['Edit(*)', 'Write(*)', 'Bash', 'WebFetch', 'WebSearch'], deny: ['Read(~/.jala-land/**)', 'Edit(~/.jala-land/**)'], blockWritesOutsideWorkingDirectories: true });
  assert.equal(s.sandbox.network.allowLocalBinding, true);
  assert.deepEqual([s.sandbox.enabled, s.sandbox.allowUnsandboxedCommands, s.sandbox.filesystem], [true, false, { denyRead: ['~/.jala-land'] }]);
  assert.deepEqual(s.sandbox.network.allowedDomains, config.settings.allowedDomains);
  assert.ok(s.sandbox.network.allowedDomains.includes('registry.npmjs.org') && s.sandbox.network.allowedDomains.includes('api.hyperliquid.xyz'));
  assert.equal(s.hooks, undefined);
});

test('each of them changes in one place; a private folder outside the home is named by its whole path', () => {
  const s = buildSettings(makeConfig({ privateDir: '/var/jala-private', settings: { allow: ['Bash'], sandbox: { allowUnsandboxedCommands: true }, allowedDomains: ['example.org'] } }), { hooks: { SessionStart: [] } });
  assert.deepEqual(s.permissions, { allow: ['Bash'], deny: ['Read(//var/jala-private/**)', 'Edit(//var/jala-private/**)'], blockWritesOutsideWorkingDirectories: true });
  assert.deepEqual(s.sandbox, { enabled: true, allowUnsandboxedCommands: true, filesystem: { denyRead: ['/var/jala-private'] }, network: { allowedDomains: ['example.org'], allowLocalBinding: true } });
  assert.deepEqual(s.hooks, { SessionStart: [] });
});

test('a program stands behind the same walls as a session, and writes in its working folder alone', () => {
  const config = makeConfig({ privateDir: '/var/jala-private', settings: { allowedDomains: ['example.org'] } }), s = programSettings(config, '/Users/Jala/teams/a');
  assert.deepEqual(s, { filesystem: { denyRead: ['/var/jala-private'], allowWrite: ['/Users/Jala/teams/a'], denyWrite: [] }, network: { allowedDomains: ['example.org'], allowLocalBinding: true, deniedDomains: [] } });
  // One place: what the session's sandbox is given, the program's is given too.
  const session = buildSettings(config).sandbox;
  assert.deepEqual([s.filesystem.denyRead, s.network.allowedDomains, s.network.allowLocalBinding], [session.filesystem.denyRead, session.network.allowedDomains, session.network.allowLocalBinding]);
});

test('the settings are written as the file a session is pointed to', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'jala-launcher-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const settings = buildSettings(makeConfig()), file = await writeSettings(path.join(dir, 'deep', 'settings.json'), settings);
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), settings);
});
