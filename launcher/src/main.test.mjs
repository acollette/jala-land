import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathsOf } from './config.mjs';
import { readLedger } from './ledger.mjs';
import { makeWorld } from './testing.mjs';

const MAIN = fileURLToPath(new URL('./main.mjs', import.meta.url));
/** Run the command line with a world's configuration. Returns { child, done }; `done` resolves with { code, out }. */
function launch(w, args) {
  const child = spawn(process.execPath, [MAIN, ...args, '--config', path.join(w.root, 'config.json')], { env: { PATH: process.env.PATH, HOME: w.root }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (c) => { out += c; }); child.stderr.on('data', (c) => { out += c; });
  return { child, said: () => out, done: new Promise((ok) => child.on('close', (code) => ok({ code, out }))) };
}
async function world(t) {
  const w = await makeWorld(t);
  await writeFile(path.join(w.root, 'config.json'), JSON.stringify({ home: w.config.home, landDir: w.config.landDir, privateDir: w.config.privateDir, wall: w.config.wall, tickSeconds: 0.2 }));
  return w;
}
const waitFor = async (probe, what) => { for (let k = 0; k < 200; k++) { if (await probe()) return; await new Promise((ok) => setTimeout(ok, 25)); } throw new Error(`never: ${what}`); };

test('the command line: usage, the costless doctor, a status before anything ran', async (t) => {
  const w = await world(t);
  const usage = await launch(w, ['dance']).done;
  assert.deepEqual([usage.code, /usage: main\.mjs run \[--dry\]/.test(usage.out)], [2, true]);
  const doctor = await launch(w, ['doctor', '--free']).done;
  assert.equal(doctor.code, 0, doctor.out);
  assert.match(doctor.out, /ok {4}the token: .* \(mode 600\)\n(.|\n)*the checks that cost nothing passed/);
  const status = await launch(w, ['status']).done;
  assert.deepEqual([status.code, status.out.trim()], [0, 'The land has no state yet: the launcher has not run.']);
});

test('run --dry: the loop writes a valid state with invented sessions, a second launcher is refused, and a signal stops it cleanly', async (t) => {
  const w = await world(t), lock = pathsOf(w.config).lock, first = launch(w, ['run', '--dry']);
  await waitFor(() => /the launcher runs dry/.test(first.said()), `the launcher to run; it said: ${first.said()}`);
  const second = await launch(w, ['run', '--dry']).done;
  assert.equal(second.code, 1);
  assert.match(second.out, /another launcher is running \(process \d+/);
  const once = await launch(w, ['once', w.facts.teams[0].id, 'work', '--dry']).done; // nor one session beside the loop
  assert.match(once.out, /another launcher is running/);
  const state = await w.written();
  assert.equal(state.simulated, true);
  first.child.kill('SIGTERM');
  const ended = await first.done;
  assert.equal(ended.code, 0, ended.out);
  assert.match(ended.out, /SIGTERM: stopping/);
  await assert.rejects(access(lock)); // the lock is given back
  assert.ok(Object.values((await w.written()).agents).every((a) => a.activity === null));
  assert.deepEqual(await readLedger(pathsOf(w.config).ledger), []); // nothing was counted as spending
});

test('once: exactly one session now, by the agent that kind starts with or the one named; then a status that tells it', async (t) => {
  const w = await world(t), [team] = w.facts.teams, agents = w.facts.agents.filter((a) => a.team === team.id);
  const once = await launch(w, ['once', team.id, 'work', '--agent', agents[1].id, '--dry']).done;
  assert.equal(once.code, 0, once.out);
  assert.match(once.out, new RegExp(`${agents[1].id}: work starts \\(once@.*\\n(.|\\n)*${agents[1].id}: work ended, \\$0\\.01`));
  const entries = await readLedger(pathsOf(w.config, { dry: true }).ledger);
  assert.deepEqual(entries.map((e) => [e.agent, e.kind]), [[agents[1].id, 'work']]);
  const status = await launch(w, ['status']).done;
  assert.match(status.out, /this land is a dry run/);
  assert.match(status.out, new RegExp(`today: 1 session, \\$0\\.01 counted(.|\\n)*${agents[1].id}  work  sonnet/medium  \\$0\\.01  ended`));
  const wrong = await launch(w, ['once', team.id, 'postcard', '--dry']).done;
  assert.deepEqual([wrong.code, /once takes a team .* and a kind \(work, close\)/.test(wrong.out)], [1, true]);
  const stranger = await launch(w, ['once', team.id, 'work', '--agent', w.facts.agents.find((a) => a.team !== team.id).id, '--dry']).done;
  assert.match(stranger.out, /is not an agent of/);
});
