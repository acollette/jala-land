import test from 'node:test';
import assert from 'node:assert/strict';
import { createSweeper, listProcesses } from './sweep.mjs';

// A machine of stand-ins: what `ps` and `lsof` print is whatever `machine` holds now; nothing real is listed or signalled.
const REPO = '/Users/Jala/teams/amm', TEAMS = [{ id: 'one', repository: REPO }];
function world(machine) {
  const signals = [];
  const run = async (command) => {
    if (command === '/bin/ps') return machine.map(([pid, ppid, pgid, uid, , cmd]) => `${pid} ${ppid} ${pgid} ${uid} ${cmd}\n`).join('');
    if (command === '/usr/sbin/lsof') return machine.filter((p) => p[4]).map(([pid, , , , cwd]) => `p${pid}\nfcwd\nn${cwd}\n`).join('');
    throw new Error(`no such command: ${command}`);
  };
  let release;
  const grace = new Promise((resolve) => { release = resolve; });
  const sweeper = createSweeper({ uid: 502, self: 700, teams: TEAMS, groups: () => [], log: () => {}, run, signal: (pid, name) => signals.push([pid, name]), wait: () => grace });
  return { signals, sweeper, release };
}

test('the processes are listed with ps, and the account\'s working folders with lsof', async () => {
  const calls = [], machine = [[700, 1, 700, 502, '/', 'node main.mjs run'], [1001, 1, 1001, 502, REPO, 'node --import tsx main.ts'], [313, 1, 313, 502, null, '/usr/libexec/trustd --agent']];
  const run = async (command, args) => { calls.push([command, ...args]); return command === '/bin/ps' ? machine.map((p) => `${p[0]} ${p[1]} ${p[2]} ${p[3]} ${p[5]}`).join('\n') : `p700\nfcwd\nn/\np1001\nfcwd\nn${REPO}\n`; };
  assert.deepEqual((await listProcesses(run, 502)).map((p) => [p.pid, p.cwd]), [[700, '/'], [1001, REPO], [313, null]]);
  assert.deepEqual(calls, [['/bin/ps', '-axww', '-o', 'pid=,ppid=,pgid=,uid=,command='], ['/usr/sbin/lsof', '-a', '-w', '-u', '502', '-d', 'cwd', '-Fn']]);
});

test('a sweep asks each stray to end, kills the one still there after the grace, and never reports one twice', async () => {
  const machine = [
    [700, 1, 700, 502, '/', 'node main.mjs run'],
    [313, 1, 313, 502, '/', '/usr/libexec/trustd --agent'],
    [1001, 1, 1001, 502, REPO, 'node /Users/Jala/.local/bin/pnpm program'],
    [1002, 1001, 1001, 502, REPO, 'node --import tsx markets/bot/src/program/main.ts'],
  ];
  const { signals, sweeper, release } = world(machine);
  assert.deepEqual((await sweeper.sweep()).map((s) => [s.pid, s.team]), [[1001, 'one'], [1002, 'one']]);
  assert.deepEqual(signals, [[1001, 'SIGTERM'], [1002, 'SIGTERM']]);
  // Another sweep during the grace does not stop them again.
  assert.deepEqual(await sweeper.sweep(), []);
  // After the grace: 1001 has ended, 1002 is still there, and the pid 1001 is now another program's: only 1002 is killed.
  machine.splice(2, 1, [1001, 1, 1001, 502, REPO, 'node another.mjs']);
  release();
  await sweeper.settled();
  assert.deepEqual(signals.slice(2), [[1002, 'SIGKILL']]);
});

test('a sweep that cannot list the processes stops nothing and says why', async () => {
  const sweeper = createSweeper({ uid: 502, self: 700, teams: TEAMS, groups: () => [], log: () => {}, run: async () => { throw new Error('ps: not found'); }, signal: () => assert.fail('nothing is signalled') });
  await assert.rejects(sweeper.sweep(), /ps: not found/);
  // The next sweep still runs.
  await assert.rejects(sweeper.sweep(), /ps: not found/);
});
