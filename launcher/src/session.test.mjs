import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { sessionArgs, sessionEnv, startSession } from './session.mjs';
import { FAKE } from './testing.mjs';

const spec = { prompt: 'Work.', roleFile: '/repo/roles/quant.md', model: 'sonnet', effort: 'medium', capUsd: 2.5, settingsFile: '/private/settings.json', sessionId: '11111111-1111-4111-8111-111111111111', name: 'amm-quant' };
const env = { PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin` };
async function folder(t, rules) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'jala-launcher-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(path.join(dir, '.fake-claude.json'), JSON.stringify(rules));
  return dir;
}

test('a session is given exactly these arguments', () => {
  assert.deepEqual(sessionArgs(spec), ['-p', 'Work.', '--append-system-prompt-file', '/repo/roles/quant.md', '--model', 'sonnet', '--effort', 'medium', '--max-budget-usd', '2.5',
    '--output-format', 'stream-json', '--verbose', '--permission-mode', 'dontAsk', '--settings', '/private/settings.json', '--session-id', '11111111-1111-4111-8111-111111111111', '--name', 'amm-quant']);
});

test('a session of an exchange resumes the one it goes on with, under the same id', () => {
  const args = sessionArgs({ ...spec, resume: true });
  assert.deepEqual(args.slice(args.indexOf('--settings') + 2, args.indexOf('--name')), ['--resume', spec.sessionId]);
  assert.ok(!args.includes('--session-id'));
});

test('its environment is only what is given: home, path, the token, the scrub, and what the configuration adds; never the launcher\'s own', () => {
  assert.deepEqual(sessionEnv({ home: '/Users/Jala', path: '/bin', token: 'tok', extra: { JALA_SIGNER_URL: 'http://127.0.0.1:9470', HOME: '/elsewhere', CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: '0' } }),
    { JALA_SIGNER_URL: 'http://127.0.0.1:9470', HOME: '/Users/Jala', PATH: '/bin', CLAUDE_CODE_OAUTH_TOKEN: 'tok', CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: '1' });
  assert.deepEqual(sessionEnv({ home: '/h', path: '/bin', token: null }), { HOME: '/h', PATH: '/bin', CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: '1' }); // a dry run has no token
});

test('a session runs in its folder, its stream is followed and kept, and it ends with its figures', async (t) => {
  const dir = await folder(t, [{ result: 'All is well.', cost: 0.12, record: true }]), seen = [], logFile = path.join(dir, 'stream.jsonl');
  process.env.ANTHROPIC_API_KEY = 'must-not-leak';
  t.after(() => { delete process.env.ANTHROPIC_API_KEY; });
  const outcome = await startSession({ command: FAKE, args: sessionArgs(spec), cwd: dir, env: sessionEnv({ home: dir, path: env.PATH, token: 'secret-token' }), limitMs: 20000, onActivity: (a) => seen.push(a), logFile }).done;
  assert.deepEqual([outcome.exitCode, outcome.timedOut, outcome.stopped, outcome.spawnError], [0, false, false, null]);
  assert.deepEqual([outcome.summary.sessionId, outcome.summary.result.text, outcome.summary.result.costUsd, outcome.summary.result.subtype, outcome.summary.stop], [spec.sessionId, 'All is well.', 0.12, 'success', null]);
  assert.deepEqual([outcome.summary.messages, outcome.summary.toolUses], [3, 2]);
  assert.deepEqual(seen, [{ tool: null, text: 'I read the desk first.' }, { tool: 'Read', text: 'desk/handoff.md' }, { tool: 'Bash', text: 'pnpm check' }, { tool: null, text: 'All is well.' }]);
  // The stream is kept whole, the lines nobody understands included.
  const kept = (await readFile(logFile, 'utf8')).trim().split('\n');
  assert.ok(kept.includes('this line is not JSON') && kept.some((l) => l.includes('"type":"result"')));
  // What the program was given: the folder, and an environment with nothing of the launcher's own.
  const said = JSON.parse(await readFile(path.join(dir, '.fake-claude.log'), 'utf8'));
  assert.equal(await realpath(said.cwd), await realpath(dir));
  assert.equal(said.env.ANTHROPIC_API_KEY, undefined);
  assert.deepEqual([said.env.CLAUDE_CODE_OAUTH_TOKEN, said.env.CLAUDE_CODE_SUBPROCESS_ENV_SCRUB, said.env.HOME], ['(12 characters)', '1', dir]);
});

test('a session that passes its wall-clock limit is ended; so is one the launcher stops; one that cannot start says so', async (t) => {
  const dir = await folder(t, [{ variant: 'slow' }]), run = (more) => startSession({ command: FAKE, args: sessionArgs(spec), cwd: dir, env, limitMs: 20000, ...more });
  const late = await run({ limitMs: 250 }).done;
  assert.deepEqual([late.timedOut, late.stopped, late.summary.result, late.summary.activity], [true, false, null, { tool: 'Bash', text: 'pnpm check' }]);
  const session = run({});
  setTimeout(() => session.stop(), 250);
  const ended = await session.done;
  assert.deepEqual([ended.timedOut, ended.stopped, ended.summary.result], [false, true, null]);
  const missing = await startSession({ command: path.join(dir, 'no-such-program'), args: [], cwd: dir, env, limitMs: 1000 }).done;
  assert.match(missing.spawnError, /ENOENT/);
  assert.equal(missing.summary.result, null);
});

test('the ways a session ends badly are told apart', async (t) => {
  for (const [variant, subtype, stop, code] of [['budget', 'error_max_budget_usd', null, 0], ['error', 'error_during_execution', null, 1], ['rate-limit', 'success', 'rate-limit', 1], ['auth', 'success', 'auth', 1]]) {
    const dir = await folder(t, [{ variant }]), outcome = await startSession({ command: FAKE, args: sessionArgs(spec), cwd: dir, env, limitMs: 20000 }).done;
    assert.deepEqual([outcome.summary.result.subtype, outcome.summary.result.isError, outcome.summary.stop, outcome.exitCode], [subtype, true, stop, code], variant);
  }
});
