// The sweep of strays: the machine's processes and the account's working folders listed (ps and lsof, run by the
// launcher outside any sandbox), the strays chosen (strays.mjs), each asked to end, and killed if it is still there
// after a grace. The commands and the signal are given, so that the tests list fixtures and signal nothing real.

import { execFile } from 'node:child_process';
import { parsePs, parseCwds, straysOf } from './strays.mjs';
import { KILL_GRACE_MS } from './session.mjs';

/** A command's output as text. lsof exits 1 when one process could not be read: what it did print still counts. */
export const runCommand = (command, args) => new Promise((resolve, reject) => {
  execFile(command, args, { maxBuffer: 64 * 1024 * 1024 }, (error, stdout) => (stdout || !error ? resolve(stdout) : reject(error)));
});

/** The machine's processes (parsePs), each with its working folder when it is one of the account's (or null). */
export async function listProcesses(run, uid) {
  const [ps, lsof] = await Promise.all([
    run('/bin/ps', ['-axww', '-o', 'pid=,ppid=,pgid=,uid=,command=']),
    run('/usr/sbin/lsof', ['-a', '-w', '-u', String(uid), '-d', 'cwd', '-Fn']),
  ]);
  const cwds = parseCwds(lsof);
  return parsePs(ps).map((p) => ({ ...p, cwd: cwds.get(p.pid) ?? null }));
}

/**
 * The sweeper of the account `uid`, for the launcher `self` (its pid) and the land's `teams`. `groups()` gives the
 * process groups of the running sessions and programs at the moment of the sweep. `sweep()` resolves with the strays
 * it asked to end ({ pid, command, team } each), one sweep at a time; a stray still there a grace later (`wait`), with the
 * same command, is killed. `settled()` waits for those kills.
 */
export function createSweeper({ uid, self, teams, groups, log, run = runCommand, signal = (pid, name) => process.kill(pid, name), wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const dying = new Map(), pending = new Set(); // pid to command, of the strays asked to end and not yet seen gone
  const strays = async () => straysOf(await listProcesses(run, uid), { uid, self, groups: groups(), teams });
  const send = (pid, name) => { try { signal(pid, name); } catch { /* already gone */ } };

  async function kill(stopped) {
    try {
      await wait(KILL_GRACE_MS);
      for (const s of await strays()) if (dying.get(s.pid) === s.command) send(s.pid, 'SIGKILL');
    } finally { for (const s of stopped) dying.delete(s.pid); }
  }
  async function once() {
    const stopped = (await strays()).filter((s) => dying.get(s.pid) !== s.command);
    for (const s of stopped) { dying.set(s.pid, s.command); send(s.pid, 'SIGTERM'); }
    if (stopped.length) {
      const killing = kill(stopped).catch((error) => log(`strays were not killed: ${error.message}`)).finally(() => pending.delete(killing));
      pending.add(killing);
    }
    return stopped;
  }
  let queue = Promise.resolve();
  return {
    sweep: () => (queue = queue.catch(() => {}).then(once)),
    settled: async () => { await queue.catch(() => {}); await Promise.all([...pending]); },
  };
}
