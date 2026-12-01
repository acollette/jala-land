// One session: `claude -p` in a team's repository, with an environment that holds only what is given here, a
// wall-clock limit, and its stream followed as it comes (stream.mjs). The arguments and the environment are pure;
// the rest is the process.

import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { emptySummary, parseLine, take } from './stream.mjs';

// How long a process asked to end has before it is killed: a session's, a program's, a stray's.
export const KILL_GRACE_MS = 5000;
const STDERR_KEPT = 2000;

/** The arguments of one session: a new one under `sessionId`, or with `resume` that session again, which keeps its id. */
export function sessionArgs({ prompt, roleFile, model, effort, capUsd, settingsFile, sessionId, name, resume = false }) {
  return [
    '-p', prompt, '--append-system-prompt-file', roleFile, '--model', model, '--effort', effort, '--max-budget-usd', String(capUsd),
    '--output-format', 'stream-json', '--verbose', '--permission-mode', 'dontAsk', '--settings', settingsFile, resume ? '--resume' : '--session-id', sessionId, '--name', name,
  ];
}

/**
 * The whole environment of a session: the account's home and path, the subscription token (never an API key), the
 * switch that keeps the token out of the commands the agent runs, and what the configuration adds.
 */
export function sessionEnv({ home, path, token, extra = {} }) {
  return { ...extra, HOME: home, PATH: path, ...(token ? { CLAUDE_CODE_OAUTH_TOKEN: token } : {}), CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: '1' };
}

/**
 * Start a session. Returns { done, group, stop }: `done` resolves (never rejects) with what happened: the stream's
 * `summary`, the `exitCode`, and `timedOut`, `stopped` or `spawnError` when it did not end by itself. `group` is its
 * process group; `stop` ends it.
 * `onActivity` is told each time the stream shows the agent doing something new.
 */
export function startSession({ command, args, cwd, env, limitMs, onActivity, logFile }) {
  let summary = emptySummary(), buffer = '', stderr = '', timedOut = false, stopped = false, killer = null;
  const log = logFile ? createWriteStream(logFile, { flags: 'a' }) : null;
  // Its own process group, so that the commands it started end with it.
  const child = spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  const signal = (name) => { try { process.kill(-child.pid, name); } catch { try { child.kill(name); } catch { /* already gone */ } } };
  const end = () => { if (killer || child.pid === undefined) return; signal('SIGTERM'); killer = setTimeout(() => signal('SIGKILL'), KILL_GRACE_MS); };
  const limit = setTimeout(() => { timedOut = true; end(); }, limitMs);
  const line = (raw) => {
    log?.write(`${raw}\n`);
    const event = parseLine(raw);
    if (!event) return;
    const before = summary.activity;
    summary = take(summary, event);
    if (summary.activity !== before) onActivity?.(summary.activity);
  };
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const raw of lines) line(raw);
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-STDERR_KEPT); });
  const done = new Promise((resolve) => {
    const finish = (more) => { clearTimeout(limit); clearTimeout(killer); log?.end(); resolve({ summary, timedOut, stopped, stderr, exitCode: null, spawnError: null, ...more }); };
    child.on('error', (error) => finish({ spawnError: error.message }));
    child.on('close', (exitCode) => { if (buffer) line(buffer); finish({ exitCode }); });
  });
  return { done, group: child.pid, stop() { stopped = true; end(); } };
}
