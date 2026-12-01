// A team's program: what the team declares (a script of its package.json, `program.script`), how it is started (by
// srt, the sandbox runtime, with the walls of the sessions' sandbox, settings.mjs), with what environment (a
// session's, without the subscription token), and how long to wait after it ended by itself. Pure.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sessionEnv } from './session.mjs';

/** Does this package.json (its text, or null when there is none) declare the script? */
export function declares(packageText, script) {
  try { return typeof JSON.parse(packageText)?.scripts?.[script] === 'string'; } catch { return false; }
}

/** Where a program's own files are, in its repository: its log (and `<log>.1`, the one before) and its temporary folder. */
export function programFiles(config, repository) {
  const folder = path.join(repository, config.program.folder);
  return { log: path.join(folder, 'output.log'), tmp: path.join(folder, 'tmp') };
}

/** srt: the configuration's (the tests' stand-in), or the one installed with the launcher, run by this node. */
export const srtCommand = (config) => (config.program.srt ? [config.program.srt] : [process.execPath, fileURLToPath(import.meta.resolve('@anthropic-ai/sandbox-runtime/dist/cli.js'))]);

/**
 * How a program is started: `pnpm run <script>` in the repository, inside srt with the settings file given. `vars`
 * are the team's own variables, as its sessions get them (sessionEnv); never the subscription token. srt hands the
 * program CLAUDE_CODE_TMPDIR as its TMPDIR, inside the repository, where it may write.
 */
export function programSpawn(config, { repository, settingsFile, vars }) {
  const [command, ...before] = srtCommand(config);
  return {
    command, cwd: repository,
    args: [...before, '--settings', settingsFile, '--', 'pnpm', 'run', '--silent', config.program.script],
    env: sessionEnv({ home: config.home, path: config.path, token: null, extra: { ...vars, CLAUDE_CODE_TMPDIR: programFiles(config, repository).tmp } }),
  };
}

/**
 * After a program ended by itself: the failures counted so far and the wait before it starts again. The wait doubles
 * from `first` up to `max` (seconds); a program that had run for `max` or longer starts again from `first`.
 */
export function afterCrash(failures, ranMs, { first, max }) {
  const count = ranMs >= max * 1000 ? 1 : failures + 1;
  return { failures: count, delayMs: Math.min(first * 2 ** (count - 1), max) * 1000 };
}
