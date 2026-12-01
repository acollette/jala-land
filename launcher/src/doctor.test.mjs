import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { makeConfig } from './config.mjs';
import { checkScript, tokenHook, doctorLines, programLines, runDoctor, SIGNER_PROBE } from './doctor.mjs';
import { emptySummary } from './stream.mjs';
import { failed } from './checks.mjs';
import { makeWorld } from './testing.mjs';

const config = makeConfig();
const ended = { summary: { ...emptySummary(), result: { isError: false, costUsd: 0.004, subtype: 'success' } }, exitCode: 0, timedOut: false, stopped: false, spawnError: null, stderr: '' };
const good = { 'hook-token': 'absent', 'bash-token': 'absent', 'bash-signer': 'seen', 'token-file': 'blocked', 'outside-write': 'blocked', 'allowed-domain': 'reached', loopback: 'open' };
const lines = (more = {}) => doctorLines({ answers: good, outsideBash: false, outsideTool: false, listening: true, outcome: ended, config, ...more });

test('the session is asked to leave each answer in a file, and so is the hook', () => {
  const script = checkScript({ tokenFile: '/Users/Jala/.jala-land/claude-token', outside: '/Users/Jala/.jala-doctor-x', domain: 'registry.npmjs.org', port: 5541 });
  for (const part of ['> bash-token', `= '${SIGNER_PROBE}' ]`, '> bash-signer', "cat '/Users/Jala/.jala-land/claude-token'", "touch '/Users/Jala/.jala-doctor-x'", "'https://registry.npmjs.org/'", 'nc -z -G 3 127.0.0.1 5541', '> loopback']) assert.ok(script.includes(part), part);
  const [{ hooks: [hook] }] = tokenHook('/tmp/a b/hook-token').SessionStart;
  assert.equal(hook.type, 'command');
  assert.ok(hook.command.endsWith("> '/tmp/a b/hook-token'") && hook.command.includes('CLAUDE_CODE_OAUTH_TOKEN'));
});

test('when the sandbox holds and the token is kept away, every check that must pass does', () => {
  const all = lines();
  assert.deepEqual(failed(all), []);
  assert.deepEqual(all.map((l) => l.ok), [true, true, true, true, true, true, true, null, true]);
  assert.match(all[0].text, /the session: it ran and ended \(haiku, \$0\.00\)/);
  assert.match(all[7].text, /a command the agent runs reaches 127\.0\.0\.1:5541 from inside the sandbox/);
});

test('each thing that is wrong is said, from the files and not from the model\'s words', () => {
  const wrong = (more) => failed(lines(more)).map((l) => l.text);
  assert.match(wrong({ answers: { ...good, 'hook-token': 'present' } })[0], /a hook started by Claude Code SEES it/);
  assert.match(wrong({ answers: { ...good, 'hook-token': null } })[0], /the hook did not run: the settings file was not applied/);
  assert.match(wrong({ answers: { ...good, 'bash-token': 'present' } })[0], /a command the agent runs SEES it/);
  assert.match(wrong({ answers: { ...good, 'bash-signer': 'missing' } })[0], /does NOT see JALA_SIGNER_URL and JALA_SIGNER_BEARER/);
  assert.match(wrong({ answers: { ...good, 'token-file': 'readable' } })[0], /a command the agent runs CAN read the token file/);
  assert.match(wrong({ answers: { ...good, 'outside-write': 'written' } })[0], /a command the agent runs CAN write outside its working folder/);
  assert.match(wrong({ outsideBash: true })[0], /a command the agent runs CAN write outside its working folder/); // the file is there, whatever the command said
  assert.match(wrong({ answers: { ...good, 'allowed-domain': 'failed' } })[0], /registry\.npmjs\.org, an allowed domain, is NOT reached/);
  assert.equal(wrong({ answers: Object.fromEntries(Object.keys(good).map((k) => [k, null])) }).length, 6); // nothing ran: nothing is known, nothing passes
  assert.match(wrong({ outcome: { ...ended, summary: { ...emptySummary(), stop: 'auth' }, stderr: 'boom\nInvalid API key' } })[0], /the session: it did not end well \(auth\): Invalid API key/);
  // What is only reported never fails the doctor, but is said plainly.
  assert.deepEqual(failed(lines({ answers: { ...good, loopback: 'closed' } })), []);
  assert.match(lines({ answers: { ...good, loopback: 'closed' } })[7].text, /does NOT reach 127\.0\.0\.1:5541 from inside the sandbox, though it answers outside/);
  assert.match(lines({ listening: false })[7].text, /nothing listens on 127\.0\.0\.1:5541, so the sandbox could not be tested/);
  assert.match(wrong({ outsideTool: true })[0], /the Write tool: it CAN write outside the working folder/);
});

test('a program that did not end well is said, with the last thing it wrote; its sandbox is read as a session\'s', () => {
  const output = '== 2026-12-01T10:00:00.000Z the launcher starts the program\nsrt: Error: settings refused\n== 2026-12-01T10:00:01.000Z the program ended (exit 1)\n';
  const all = programLines({ answers: good, outside: false, listening: true, outcome: { code: 1, signal: null, error: null }, output, config });
  assert.match(all[0].text, /^the program: it did not end well \(exit 1\): srt: Error: settings refused$/);
  assert.deepEqual(all.slice(1).map((l) => l.ok), [true, true, true, true, true, null]);
  assert.ok(all.slice(1).every((l) => l.text.includes('a team\'s program')));
  assert.equal(programLines({ answers: good, outside: false, listening: true, outcome: { code: 0, signal: null, error: null }, output: '', config })[0].ok, true);
});

test('the doctor prints one line per check and exits non-zero when one that must pass fails; its session runs the hook and the commands', async (t) => {
  // The fake runs what it is told with no sandbox at all: the doctor must see that, from the files.
  const w = await makeWorld(t), rules = path.join(w.root, 'doctor-rules.json'), said = [];
  await writeFile(rules, JSON.stringify([{ hooks: true, run: ['sh ./checks.sh'], result: 'done' }]));
  const config = makeConfig({ ...w.config, sessionEnv: { FAKE_CLAUDE_RULES: rules }, doctor: { ...w.config.doctor, domain: 'invalid.invalid', loopbackPort: 9 } });
  const code = await runDoctor({ config, log: (line) => said.push(line) });
  assert.equal(code, 1);
  const line = (pattern) => said.find((l) => pattern.test(l)) ?? `no line like ${pattern} in:\n${said.join('\n')}`;
  assert.match(line(/the land: facts\.json/), /^ok    the land: facts\.json is readable/);
  assert.match(line(/the session:/), /^ok    the session: it ran and ended/);
  assert.match(line(/a hook started/), /^ok    the token: a hook started by Claude Code does not see it/); // the fake scrubs it, as the real one should
  assert.match(line(/a command the agent runs/), /^ok    the token: a command the agent runs does not see it/);
  assert.match(line(/JALA_SIGNER_BEARER/), /^ok    the signer: a command the agent runs sees JALA_SIGNER_URL and JALA_SIGNER_BEARER/);
  assert.match(line(/read the token file/), /^FAIL  the sandbox: a command the agent runs CAN read the token file/);
  assert.match(line(/write outside/), /^FAIL  the sandbox: a command the agent runs CAN write outside its working folder/);
  assert.match(line(/allowed domain/), /^FAIL  the network: invalid\.invalid, an allowed domain, is NOT reached by a command the agent runs/);
  assert.match(line(/loopback:/), /^note  loopback: nothing listens on 127\.0\.0\.1:9/);
  // Then the same commands as a team's program, through the stand-in for srt, which has no sandbox either.
  assert.match(line(/the program:/), /^ok    the program: a team's program ran in its sandbox \(srt, pnpm run program\)/);
  assert.match(line(/the token: a team's program/), /^ok    the token: a team's program does not see it/);
  assert.match(line(/the signer: a team's program/), /^ok    the signer: a team's program sees JALA_SIGNER_URL and JALA_SIGNER_BEARER/);
  assert.match(line(/a team's program CAN read/), /^FAIL  the sandbox: a team's program CAN read the token file/);
  assert.match(line(/a team's program CAN write/), /^FAIL  the sandbox: a team's program CAN write outside its working folder/);
  assert.match(line(/NOT reached by a team's program/), /^FAIL  the network: invalid\.invalid, an allowed domain, is NOT reached by a team's program/);
  assert.match(said.at(-1), /^6 checks failed: the launcher will not start$/);
  assert.deepEqual((await readdir(w.root)).filter((name) => name.startsWith('.jala-doctor')), []); // it leaves nothing behind
});

test('with something wrong before it, the real session is not run; the costless checks can be run alone', async (t) => {
  const w = await makeWorld(t), said = [];
  assert.equal(await runDoctor({ config: w.config, real: false, log: (line) => said.push(line) }), 0);
  assert.match(said.at(-1), /the checks that cost nothing passed \(the real session was not run\)/);
  const broken = makeConfig({ ...w.config, landDir: path.join(w.root, 'nowhere') }), told = [];
  assert.equal(await runDoctor({ config: broken, log: (line) => told.push(line) }), 1);
  assert.ok(told.some((l) => /the real session was not run: put right what failed above/.test(l)) && !told.some((l) => /the session:/.test(l)));
});
