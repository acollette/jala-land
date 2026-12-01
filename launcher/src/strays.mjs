// The processes of the agents' account that the launcher did not start: which they are, from a list of the machine's
// processes, and what the team is told when one was stopped. Pure; sweep.mjs lists the processes and signals them.
//
// A stray is chosen by a positive rule, never by elimination: a process of this account whose working folder is a
// team's repository or lies in one, or whose command names a path in one, and that is neither the launcher, nor one
// of its ancestors, nor started by it (a descendant), nor in the process group of a running session or program. macOS's
// own per-user daemons (distnoted, lsd, cfprefsd, trustd, mdworker...) run from /System or /usr with `/` as their
// folder, so they never match; the launcher's own srt, pnpm and node are its descendants.

import { agentsOf } from '../../land/index.mjs';
import { tell } from './conversation.mjs';

const COMMAND_SAID = 200;

/** `ps -axww -o pid=,ppid=,pgid=,uid=,command=` as { pid, ppid, pgid, uid, command } each. */
export function parsePs(text) {
  return text.split('\n').flatMap((line) => {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/.exec(line);
    return m ? [{ pid: Number(m[1]), ppid: Number(m[2]), pgid: Number(m[3]), uid: Number(m[4]), command: m[5].trim() }] : [];
  });
}

/** `lsof -a -u <uid> -d cwd -Fn` as a map of pid to working folder. */
export function parseCwds(text) {
  const cwds = new Map();
  let pid = null;
  for (const line of text.split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1));
    else if (line.startsWith('n') && pid !== null && !cwds.has(pid)) cwds.set(pid, line.slice(1));
  }
  return cwds;
}

const within = (file, folder) => file === folder || file.startsWith(`${folder}/`);
/** The team whose repository the process works in or names, or undefined. */
const teamOf = (teams, { command, cwd }) => teams.find(({ repository }) => (cwd && within(cwd, repository)) || command.includes(`${repository}/`) || command.split(/\s+/).includes(repository))?.id;

/**
 * The strays among `processes` (parsePs, each with its `cwd` or none): { pid, command, team } each. `uid` is the
 * account's, `self` the launcher's pid, `groups` the process groups of the running sessions and programs, `teams`
 * the land's ({ id, repository } each).
 */
export function straysOf(processes, { uid, self, groups, teams }) {
  const byPid = new Map(processes.map((p) => [p.pid, p])), kept = new Set(groups);
  // The launcher's ancestors: whatever started it (a shell, sudo, launchd) is never touched.
  const ancestors = new Set();
  for (let p = byPid.get(self); p && !ancestors.has(p.pid); p = byPid.get(p.ppid)) ancestors.add(p.pid);
  // Started by the launcher, or by a running session or program, as far as the chain of parents tells.
  const ours = (p) => {
    for (const seen = new Set(); p && p.pid > 1 && !seen.has(p.pid); p = byPid.get(p.ppid)) {
      if (p.pid === self || kept.has(p.pgid)) return true;
      seen.add(p.pid);
    }
    return false;
  };
  // A repository at the root would hold every process of the machine.
  const roots = teams.filter((t) => typeof t.repository === 'string' && t.repository.length > 1);
  return processes.flatMap((p) => {
    if (p.uid !== uid || p.pid <= 1 || ancestors.has(p.pid) || ours(p)) return [];
    const team = teamOf(roots, p);
    return team ? [{ pid: p.pid, command: p.command, team }] : [];
  });
}

/** What a team is told at the top of its next session: the commands of its processes that were stopped. */
export function strayNotice(commands) {
  const distinct = [...new Set(commands)], said = distinct.map((c) => `\`${c.length > COMMAND_SAID ? `${c.slice(0, COMMAND_SAID - 1)}…` : c}\``).join('; ');
  const what = distinct.length === 1 ? 'A process of yours outside your sessions and your program was stopped' : 'Processes of yours outside your sessions and your program were stopped';
  return `${what}: ${said}. Run long-lived things only as your program.`;
}

/** Every agent of each team whose processes were stopped is told so at its next session (conversation.mjs). */
export function tellStrays(state, facts, stopped, at) {
  for (const team of new Set(stopped.map((s) => s.team))) {
    const text = strayNotice(stopped.filter((s) => s.team === team).map((s) => s.command));
    for (const agent of agentsOf(facts, team)) tell(state, agent.id, `strays@${at}`, text);
  }
}
