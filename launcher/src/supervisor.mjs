// Keeps each team's program running between its sessions: started when the launcher runs and again after each of the
// team's sessions (so that new code is run), started again after a crash with a growing wait, stopped with the
// launcher. A program is its own process group, apart from every session's, and its output goes to a bounded log in
// the team's repository, where the agents read it. What is decided is program.mjs's; this is the processes and files.

import { spawn } from 'node:child_process';
import { openSync, fstatSync, writeSync, closeSync, renameSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { declares, programFiles, programSpawn, afterCrash } from './program.mjs';
import { programSettings, writeSettings } from './settings.mjs';
import { KILL_GRACE_MS } from './session.mjs';

/** A log of `file` that never holds much more than `maxBytes`: past it, the file becomes `<file>.1` and a new one begins. */
export function boundedLog(file, maxBytes) {
  let fd = openSync(file, 'a'), size = fstatSync(fd).size;
  return {
    write(chunk) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (size > 0 && size + bytes.length > maxBytes) { closeSync(fd); renameSync(file, `${file}.1`); fd = openSync(file, 'a'); size = 0; }
      writeSync(fd, bytes);
      size += bytes.length;
    },
    close() { closeSync(fd); },
  };
}

/**
 * Start one program, in a process group of its own, its output to a bounded log. Returns { done, group, stop, end }:
 * `done` resolves (never rejects) with { code, signal, error } when it has ended; `stop` ends the whole group and waits.
 */
export function startProgram({ command, args, cwd, env, logFile, logBytes }) {
  const out = boundedLog(logFile, logBytes), note = (text) => out.write(`== ${new Date().toISOString()} ${text}\n`);
  note('the launcher starts the program');
  const child = spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  child.stdout.on('data', (chunk) => out.write(chunk));
  child.stderr.on('data', (chunk) => out.write(chunk));
  const signal = (name) => { try { process.kill(-child.pid, name); } catch { /* already gone */ } };
  const done = new Promise((resolve) => {
    let over = false;
    const end = (outcome) => {
      if (over) return;
      over = true;
      note(outcome.error ? `the program could not be started: ${outcome.error}` : `the program ended (${outcome.signal ?? `exit ${outcome.code}`})`);
      out.close();
      resolve(outcome);
    };
    child.once('error', (error) => end({ code: null, signal: null, error: error.message }));
    child.once('close', (code, sig) => end({ code, signal: sig, error: null }));
  });
  return {
    done,
    /** Its process group: the program and all it started, as long as they stay in it. */
    group: child.pid,
    async stop() { signal('SIGTERM'); const killer = setTimeout(() => signal('SIGKILL'), KILL_GRACE_MS); await done; clearTimeout(killer); },
    /** Ask it to end, without waiting: for a launcher that is dying. */
    end: () => signal('SIGTERM'),
  };
}

/** A team's program in its sandbox: the sandbox's settings written to `settingsFile`, its folder made, then started. */
export async function launchProgram(config, { repository, vars, settingsFile }) {
  const files = programFiles(config, repository);
  await mkdir(files.tmp, { recursive: true });
  await writeSettings(settingsFile, programSettings(config, repository));
  return startProgram({ ...programSpawn(config, { repository, settingsFile, vars }), logFile: files.log, logBytes: config.program.logBytes });
}

/**
 * The supervisor of the land's teams ({ id, repository } each). `varsOf(teamId)` gives a team's own variables, as its
 * sessions get them; `settingsFileOf(teamId)` where its sandbox's settings go; `onChange(teamId, running)` is told
 * true, false, or null when the team declares no program. Returns { restart, groups, stop }.
 */
export function createSupervisor({ config, teams, varsOf, settingsFileOf, onChange, log }) {
  let stopping = false;
  const slots = new Map(teams.map((team) => [team.id, { team, run: null, timer: null, failures: 0, queue: Promise.resolve() }]));
  // A launcher that dies without its stop (an uncaught error) takes its programs with it, so that the next one never
  // runs a second program for a team.
  const dying = () => { for (const slot of slots.values()) slot.run?.end(); };
  process.on('exit', dying);
  // One step at a time for a team, so that a restart and a retry never start two programs.
  const serial = (slot, step) => (slot.queue = slot.queue.then(step).catch((error) => log(`${slot.team.id}: its program: ${error.message}`)));

  async function halt(slot) {
    clearTimeout(slot.timer);
    const run = slot.run;
    slot.run = slot.timer = null;
    if (run) await run.stop();
    return run !== null;
  }

  /** It ended by itself, or could not be started: shown down, and started again after a wait that grows. */
  function crashed(slot, outcome, ranMs) {
    const next = afterCrash(slot.failures, ranMs, config.program.retrySeconds);
    slot.failures = next.failures;
    onChange(slot.team.id, false);
    log(`${slot.team.id}: its program is down (${outcome.error ?? outcome.signal ?? `exit ${outcome.code}`}); it starts again in ${next.delayMs / 1000} s`);
    slot.timer = setTimeout(() => serial(slot, () => launch(slot)), next.delayMs);
  }

  async function launch(slot) {
    const { id, repository } = slot.team;
    if (stopping) return;
    if (!declares(await readFile(path.join(repository, 'package.json'), 'utf8').catch(() => null), config.program.script)) { onChange(id, null); return; }
    const startedAt = Date.now();
    let run;
    try { run = await launchProgram(config, { repository, vars: await varsOf(id), settingsFile: settingsFileOf(id) }); } catch (error) { crashed(slot, { error: error.message }, 0); return; }
    slot.run = run;
    onChange(id, true);
    log(`${id}: its program runs (pnpm run ${config.program.script})`);
    run.done.then((outcome) => { if (slot.run === run && !stopping) { slot.run = null; crashed(slot, outcome, Date.now() - startedAt); } });
  }

  return {
    /** (Re)start a team's program, from its repository as it is now. */
    restart: (teamId) => { const slot = slots.get(teamId); return serial(slot, async () => { await halt(slot); slot.failures = 0; await launch(slot); }); },
    /** The process groups of the programs that run. */
    groups: () => [...slots.values()].flatMap((slot) => slot.run?.group ?? []),
    /** Stop every program, and wait until each has ended. */
    async stop() {
      stopping = true;
      process.off('exit', dying);
      await Promise.all([...slots.values()].map((slot) => serial(slot, async () => { if (await halt(slot)) onChange(slot.team.id, false); })));
    },
  };
}
