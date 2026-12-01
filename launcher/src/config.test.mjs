import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULTS, makeConfig, loadConfig, configProblems, pathsOf } from './config.mjs';

test('the defaults are the deployment\'s, and they hold together', () => {
  const c = makeConfig();
  assert.deepEqual(configProblems(c), []);
  assert.deepEqual([c.landDir, c.privateDir, c.home], ['/Users/Shared/jala-land/land', '/Users/Jala/.jala-land', '/Users/Jala']);
  assert.deepEqual([c.dailyCapUsd, c.sessions.work.capUsd, c.sessions.close.capUsd, c.sessions.talk.capUsd, c.sessions.postcard.capUsd, c.sessions.answer.capUsd, c.askRounds], [15, 2.5, 1, 0.4, 0.2, 0.8, 2]);
  assert.deepEqual([c.sessions.wake, c.sessions.research, c.wakes], [{ capUsd: 1, minutes: 10 }, { capUsd: 5, minutes: 60 }, { perDay: 4, gapMinutes: 60 }]);
  assert.deepEqual([c.models, c.defaultModel, c.defaultEffort], [['haiku', 'sonnet', 'opus', 'fable'], 'sonnet', 'medium']);
  assert.deepEqual(c.wall.closed, [5441, 9151, 9161, 5175, 5176, 55432, 4100]);
  assert.deepEqual(pathsOf(c), { tokenFile: '/Users/Jala/.jala-land/claude-token', dataDir: '/Users/Jala/.jala-land/launcher', configFile: '/Users/Jala/.jala-land/launcher/config.json', ledger: '/Users/Jala/.jala-land/launcher/ledger.jsonl', purse: '/Users/Jala/.jala-land/launcher/purse.jsonl', lock: '/Users/Jala/.jala-land/launcher/launcher.lock', settings: '/Users/Jala/.jala-land/launcher/settings.json', sessionsDir: '/Users/Jala/.jala-land/launcher/sessions', programsDir: '/Users/Jala/.jala-land/launcher/programs', signerTokens: '/Users/Jala/.jala-land/signer' });
  assert.equal(c.signerUrl, 'http://127.0.0.1:9470');
  assert.equal(pathsOf(c, { dry: true }).ledger, '/Users/Jala/.jala-land/launcher/ledger.dry.jsonl');
  assert.equal(pathsOf(c, { dry: true }).purse, '/Users/Jala/.jala-land/launcher/purse.dry.jsonl');
});

test('a configuration gives only what differs: objects are merged, lists and figures replaced', () => {
  const c = makeConfig({ dailyCapUsd: 20, sessions: { work: { capUsd: 3 } }, settings: { allowedDomains: ['example.org'] }, sessionEnv: { TEAM_NAME: '{team}' } });
  assert.deepEqual([c.dailyCapUsd, c.sessions.work, c.sessions.close], [20, { capUsd: 3, minutes: DEFAULTS.sessions.work.minutes }, DEFAULTS.sessions.close]);
  assert.deepEqual([c.settings.allowedDomains, c.settings.allow], [['example.org'], DEFAULTS.settings.allow]);
  assert.equal(DEFAULTS.dailyCapUsd, 15); // the defaults are not changed by a merge
});

test('a configuration that does not hold together is refused, with the reasons', () => {
  assert.throws(() => makeConfig({ defaultModel: 'gpt' }), /defaultModel must be one of models/);
  assert.throws(() => makeConfig({ sessions: { talk: { model: 'gpt' } } }), /sessions\.talk\.model must be one of models/);
  assert.throws(() => makeConfig({ sessions: { work: { capUsd: 0 } } }), /sessions\.work must have capUsd and minutes above 0/);
  assert.throws(() => makeConfig({ landDir: 'land' }), /landDir must be an absolute path/);
  for (const askRounds of [-1, 1.5, '2']) assert.throws(() => makeConfig({ askRounds }), /askRounds must be a whole number/);
  for (const wakes of [{ perDay: -1 }, { perDay: 1.5 }, { gapMinutes: -5 }, { gapMinutes: '60' }]) assert.throws(() => makeConfig({ wakes }), /wakes must have perDay/);
  assert.throws(() => makeConfig({ wall: { closed: ['5441'] } }), /wall\.closed and wall\.open must be lists of ports/);
  // A program's folder stays inside its team's repository.
  for (const folder of ['/tmp/x', '../x', 'logs/../../x', '']) assert.throws(() => makeConfig({ program: { folder } }), /program must have a script and a folder inside the repository/);
  assert.throws(() => makeConfig({ program: { retrySeconds: { max: 0 } } }), /program must have logBytes and retrySeconds/);
  // Nothing that would bill the API, and never the token, through the configuration.
  // The signer's address and token come from signerUrl and the token files, never from sessionEnv.
  assert.throws(() => makeConfig({ signerUrl: 'http://example.org:9470' }), /signerUrl must be/);
  for (const key of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN', 'JALA_SIGNER_URL', 'JALA_SIGNER_BEARER']) assert.throws(() => makeConfig({ sessionEnv: { [key]: 'x' } }), /sessionEnv must hold texts, and never/);
});

test('the configuration is read from a file, the defaults where there is none', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'jala-launcher-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  assert.deepEqual(loadConfig(path.join(dir, 'none.json')), makeConfig());
  await writeFile(path.join(dir, 'config.json'), '{ "backoffMinutes": 5 }');
  assert.equal(loadConfig(path.join(dir, 'config.json')).backoffMinutes, 5);
  await writeFile(path.join(dir, 'bad.json'), '{ nope');
  assert.throws(() => loadConfig(path.join(dir, 'bad.json')));
  // The example file is where the defaults are written.
  assert.deepEqual(JSON.parse(await readFile(fileURLToPath(new URL('../config.example.json', import.meta.url)), 'utf8')), makeConfig());
});
