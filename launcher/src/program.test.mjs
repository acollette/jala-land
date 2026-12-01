import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { makeConfig } from './config.mjs';
import { declares, programFiles, programSpawn, afterCrash } from './program.mjs';

const config = makeConfig(), repository = '/Users/Jala/teams/a';

test('a team declares its program as a script of its package.json; anything else is no program', () => {
  assert.equal(declares(JSON.stringify({ scripts: { program: 'tsx bot/main.ts' } }), 'program'), true);
  for (const text of [null, '', '{ nope', '{}', JSON.stringify({ scripts: { bot: 'tsx bot/main.ts' } }), JSON.stringify({ scripts: { program: true } })]) assert.equal(declares(text, 'program'), false, String(text));
});

test('a program is `pnpm run <script>` in its repository, inside the srt installed with the launcher, with the team\'s variables and never the token', () => {
  const vars = { JALA_SIGNER_URL: 'http://127.0.0.1:9470', JALA_SIGNER_BEARER: 'b', DATABASE_URL: 'postgres://127.0.0.1:5541/a' };
  const s = programSpawn(config, { repository, settingsFile: '/p/a.json', vars });
  assert.equal(s.command, process.execPath);
  assert.ok(s.args[0].endsWith('/@anthropic-ai/sandbox-runtime/dist/cli.js') && existsSync(s.args[0]), s.args[0]);
  assert.deepEqual(s.args.slice(1), ['--settings', '/p/a.json', '--', 'pnpm', 'run', '--silent', 'program']);
  assert.equal(s.cwd, repository);
  assert.equal(s.env.CLAUDE_CODE_OAUTH_TOKEN, undefined);
  assert.deepEqual({ ...s.env, CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: undefined }, { ...vars, HOME: '/Users/Jala', PATH: config.path, CLAUDE_CODE_TMPDIR: '/Users/Jala/teams/a/logs/program/tmp', CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: undefined });
  assert.deepEqual(programFiles(config, repository), { log: '/Users/Jala/teams/a/logs/program/output.log', tmp: '/Users/Jala/teams/a/logs/program/tmp' });
  // The tests' stand-in, when the configuration names one.
  assert.deepEqual(programSpawn(makeConfig({ program: { srt: '/x/fake-srt.mjs' } }), { repository, settingsFile: '/p/a.json', vars }).command, '/x/fake-srt.mjs');
});

test('after a crash the wait doubles up to its cap, and starts small again after a long run', () => {
  const retry = { first: 5, max: 600 };
  let failures = 0;
  const waits = [];
  for (let k = 0; k < 9; k++) { const next = afterCrash(failures, 1000, retry); failures = next.failures; waits.push(next.delayMs / 1000); }
  assert.deepEqual(waits, [5, 10, 20, 40, 80, 160, 320, 600, 600]);
  assert.deepEqual(afterCrash(failures, 600000, retry), { failures: 1, delayMs: 5000 });
});
