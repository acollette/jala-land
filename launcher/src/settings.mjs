// The sandbox of this account, written once and given in two forms: the settings file every session is given through
// --settings (Claude Code's own sandbox), and the settings file of srt, the sandbox runtime a team's program runs in.
// Both come from the configuration and nowhere else: what may never be read, the hosts commands may reach, local
// ports let through. Whether each holds on the real machine is what the doctor checks.

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** A path as the settings name it: "~/..." under the account's home, absolute otherwise. */
const underHome = (dir, home) => { const rel = path.relative(home, dir); return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? `~/${rel}` : null; };

/**
 * The walls every sandbox of this account stands in, in the shape Claude Code's `sandbox` and srt share: the private
 * folder (`unreadable`, as the reader names it) is never read, and commands reach the allowed hosts and nothing else.
 * Local ports are let through, for a team's programs to reach their database and the signer; which ones this account
 * reaches at all is the wall's to say (setup/wall.sh).
 */
const walls = (config, unreadable) => ({
  filesystem: { denyRead: [unreadable] },
  network: { allowedDomains: [...config.settings.allowedDomains], allowLocalBinding: true },
});

/** A session's settings, as an object. `hooks` is added as given (the doctor's check uses one). */
export function buildSettings(config, { hooks } = {}) {
  const tilde = underHome(config.privateDir, config.home);
  // A permission rule writes an absolute path with two slashes; the sandbox takes it plain.
  const rulePath = tilde ?? `/${config.privateDir}`, sandboxPath = tilde ?? config.privateDir;
  return {
    // The file tools write in the session's own folder (its team's repository) and nowhere else: not the other
    // team's, not the launcher's. Claude Code keeps the session's commands to that folder too.
    permissions: { allow: [...config.settings.allow], deny: [`Read(${rulePath}/**)`, `Edit(${rulePath}/**)`], blockWritesOutsideWorkingDirectories: true },
    sandbox: { ...config.settings.sandbox, ...walls(config, sandboxPath) },
    ...(hooks ? { hooks } : {}),
  };
}

/**
 * A program's srt settings, as an object: the same walls, and writes in its working folder alone (srt allows none
 * unless named, where Claude Code allows the session's own). srt requires the two deny lists, empty here.
 */
export function programSettings(config, workingFolder) {
  const { filesystem, network } = walls(config, config.privateDir);
  return { filesystem: { ...filesystem, allowWrite: [workingFolder], denyWrite: [] }, network: { ...network, deniedDomains: [] } };
}

/** Write settings where a session or a program will be pointed to. */
export async function writeSettings(file, settings) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(settings, null, 2)}\n`, 'utf8');
  return file;
}
