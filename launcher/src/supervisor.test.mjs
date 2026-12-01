import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, rm, mkdtemp, readdir } from 'node:fs/promises';
import os from 'node:os';
import { execSync } from 'node:child_process';
import path from 'node:path';
import { programFiles } from './program.mjs';
import { boundedLog, createSupervisor } from './supervisor.mjs';
import { makeWorld } from './testing.mjs';

// The program the tests run: it says what it sees, ends at once when the file `crash` is there, and runs otherwise.
const PROGRAM = `const fs = require('node:fs');
console.log(JSON.stringify({ pid: process.pid, group: Number(require('node:child_process').execSync('ps -o pgid= -p ' + process.pid)), bearer: process.env.JALA_SIGNER_BEARER ?? null, token: process.env.CLAUDE_CODE_OAUTH_TOKEN ?? null, tmp: process.env.TMPDIR }));
if (fs.existsSync('crash')) { console.error('it crashed'); process.exit(3); }
setInterval(() => {}, 1000);
`;
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const waitFor = async (ok, what) => { for (let k = 0; k < 200; k++) { if (await ok()) return; await new Promise((r) => setTimeout(r, 25)); } throw new Error(`never: ${what}`); };

async function world(t) {
  const w = await makeWorld(t, { config: { program: { retrySeconds: { first: 0.05, max: 0.4 } } } }), [a, b] = w.facts.teams, seen = [], said = [];
  await writeFile(path.join(w.repo(a.id), 'program.cjs'), PROGRAM);
  await writeFile(path.join(w.repo(a.id), 'package.json'), JSON.stringify({ scripts: { program: 'node program.cjs' } }));
  const supervisor = createSupervisor({
    config: w.config, teams: w.facts.teams, varsOf: async (id) => ({ JALA_SIGNER_URL: 'http://127.0.0.1:9470', JALA_SIGNER_BEARER: `bearer-of-${id}` }),
    settingsFileOf: (id) => path.join(w.root, 'programs', `${id}.json`), onChange: (id, running) => seen.push([id, running]), log: (line) => said.push(line),
  });
  t.after(() => supervisor.stop());
  const lines = async (id) => (await readFile(programFiles(w.config, w.repo(id)).log, 'utf8').catch(() => '')).split('\n');
  const runs = async (id) => (await lines(id)).filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));
  return { w, a, b, seen, said, supervisor, lines, runs };
}

test('a declared program runs in its own process group, with its team\'s variables and never the token, until it is stopped; no program is null', async (t) => {
  const { w, a, b, seen, supervisor, lines, runs } = await world(t);
  await supervisor.restart(a.id);
  await supervisor.restart(b.id);
  assert.deepEqual(seen, [[a.id, true], [b.id, null]]);
  await waitFor(async () => (await runs(a.id)).length === 1, 'the program said what it sees');
  const [first] = await runs(a.id);
  assert.deepEqual([first.bearer, first.token, first.tmp], [`bearer-of-${a.id}`, null, programFiles(w.config, w.repo(a.id)).tmp]);
  assert.notEqual(first.group, Number(execSync(`ps -o pgid= -p ${process.pid}`)), 'not the launcher\'s process group');
  assert.ok(alive(first.pid));
  // The sandbox's settings are written for the team, from the same walls as a session's.
  const settings = JSON.parse(await readFile(path.join(w.root, 'programs', `${a.id}.json`), 'utf8'));
  assert.deepEqual([settings.filesystem.allowWrite, settings.filesystem.denyRead], [[w.repo(a.id)], [w.config.privateDir]]);

  // A restart (after a session) ends the program that ran and starts it again from the repository as it is now.
  await supervisor.restart(a.id);
  await waitFor(async () => (await runs(a.id)).length === 2, 'it ran again');
  const [, second] = await runs(a.id);
  assert.ok(!alive(first.pid) && alive(second.pid));
  // A team that declares a program later has it at its next restart.
  await writeFile(path.join(w.repo(b.id), 'package.json'), JSON.stringify({ scripts: { program: 'node -e "setInterval(() => {}, 1000)"' } }));
  await supervisor.restart(b.id);
  assert.deepEqual(seen.slice(2), [[a.id, true], [b.id, true]]);

  await supervisor.stop();
  assert.ok(!alive(second.pid));
  assert.deepEqual(seen.slice(4).sort(), [[a.id, false], [b.id, false]].sort());
  const log = await lines(a.id);
  assert.equal(log.filter((l) => / the launcher starts the program$/.test(l)).length, 2);
  assert.equal(log.filter((l) => / the program ended \(/.test(l)).length, 2);
  // After the stop, nothing starts again.
  await supervisor.restart(a.id);
  assert.equal(seen.length, 6);
});

test('a program that crashes is shown down and started again after a wait; a restart that finds it fixed keeps it running', async (t) => {
  const { w, a, seen, said, supervisor, lines, runs } = await world(t);
  await writeFile(path.join(w.repo(a.id), 'crash'), '');
  await supervisor.restart(a.id);
  await waitFor(async () => (await runs(a.id)).length >= 3, 'it was started again, more than once');
  assert.deepEqual(seen.slice(0, 4), [[a.id, true], [a.id, false], [a.id, true], [a.id, false]]);
  assert.match(said.find((l) => /is down/.test(l)), /: its program is down \(exit 3\); it starts again in 0\.05 s$/);
  assert.ok(said.some((l) => /it starts again in 0\.1 s$/.test(l)), 'the wait grows');
  assert.ok((await lines(a.id)).includes('it crashed'), 'what it wrote on stderr is in the log');
  await rm(path.join(w.repo(a.id), 'crash'));
  const before = (await runs(a.id)).length;
  await supervisor.restart(a.id);
  await waitFor(async () => (await runs(a.id)).length === before + 1, 'it ran once more');
  await new Promise((r) => setTimeout(r, 300));
  assert.equal((await runs(a.id)).length, before + 1);
  assert.deepEqual(seen.at(-1), [a.id, true]);
});

test('a team\'s program that cannot be started is retried like a crash', async (t) => {
  const w = await makeWorld(t, { config: { program: { srt: '/no/such/srt', retrySeconds: { first: 0.05, max: 0.4 } } } }), [a] = w.facts.teams, seen = [], said = [];
  await writeFile(path.join(w.repo(a.id), 'package.json'), JSON.stringify({ scripts: { program: 'node -e 0' } }));
  const supervisor = createSupervisor({ config: w.config, teams: [a], varsOf: async () => ({}), settingsFileOf: (id) => path.join(w.root, `${id}.json`), onChange: (id, running) => seen.push([id, running]), log: (line) => said.push(line) });
  t.after(() => supervisor.stop());
  await supervisor.restart(a.id);
  await waitFor(() => said.some((l) => /is down \(spawn \/no\/such\/srt ENOENT\); it starts again in 0\.05 s$/.test(l)), 'the failure was said');
  assert.deepEqual(seen.slice(0, 2), [[a.id, true], [a.id, false]]);
});

test('the log never holds much more than its bound: the older part is kept once, as <file>.1', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'jala-log-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'output.log');
  await writeFile(file, 'kept from before\n');
  const log = boundedLog(file, 40);
  for (let k = 0; k < 10; k++) log.write(`line ${k} of the program\n`);
  log.close();
  assert.deepEqual((await readdir(dir)).sort(), ['output.log', 'output.log.1']);
  assert.equal(await readFile(file, 'utf8'), 'line 9 of the program\n');
  assert.equal(await readFile(`${file}.1`, 'utf8'), 'line 8 of the program\n');
});
