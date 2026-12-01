import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePs, parseCwds, straysOf, strayNotice, tellStrays } from './strays.mjs';
import { noticeOf } from './conversation.mjs';
import { agentsOf } from '../../land/index.mjs';
import { testFacts } from './testing.mjs';

const JALA = 502, AMM = '/Users/Jala/teams/amm', LEND = '/Users/Jala/teams/lending', TEAMS = [{ id: 'one', repository: AMM }, { id: 'two', repository: LEND }];
const ESBUILD = (repo) => `${repo}/node_modules/.pnpm/@esbuild+darwin-arm64@0.25.0/node_modules/@esbuild/darwin-arm64/bin/esbuild --service=0.25.0 --ping`;
const MD = '/System/Library/Frameworks/CoreServices.framework/Frameworks/Metadata.framework/Versions/A/Support';

// The machine as `ps` and `lsof` show it: pid, ppid, pgid, uid, working folder, command.
const MACHINE = [
  [1, 0, 1, 0, '/', '/sbin/launchd'],
  // macOS's own daemons of the account.
  [310, 1, 310, JALA, '/', '/usr/sbin/distnoted agent'],
  [311, 1, 311, JALA, '/', '/usr/libexec/lsd'],
  [312, 1, 312, JALA, '/', '/usr/sbin/cfprefsd agent'],
  [313, 1, 313, JALA, '/', '/usr/libexec/trustd --agent'],
  [314, 1, 314, JALA, '/', `${MD}/mdworker_shared -s mdworker -c MDSImporterWorker -m com.apple.mdworker.shared`],
  [315, 1, 315, JALA, '/', `${MD}/mdbulkimport -s mdbulkimport -c MDSImporterBulk -m com.apple.mdbulkimport`],
  // The launcher, started from a shell that happens to stand in a team's repository, under sudo.
  [600, 1, 600, 0, '/', 'login -pf owner'],
  [640, 600, 640, 0, AMM, 'sudo -u Jala -i'],
  [650, 640, 650, JALA, AMM, '-zsh'],
  [700, 650, 700, JALA, '/Users/Jala/jala-land', 'node /Users/Jala/jala-land/launcher/src/main.mjs run'],
  [750, 700, 700, JALA, '/Users/Jala/jala-land', '/bin/ps -axww -o pid=,ppid=,pgid=,uid=,command='],
  // A session that runs, a command it runs in a group of its own, and one it left behind in its group.
  [800, 700, 800, JALA, AMM, 'claude -p This is a work turn --model opus'],
  [801, 800, 800, JALA, AMM, '/bin/zsh -c pnpm test'],
  [810, 800, 810, JALA, AMM, '/bin/bash -c source ~/.claude/shell-snapshots/snapshot.sh && pnpm vitest'],
  [820, 1, 800, JALA, AMM, 'node scripts/server.mjs'],
  // The second team's program, supervised: srt, sandbox-exec, pnpm, node, esbuild.
  [900, 700, 900, JALA, LEND, 'node /Users/Jala/jala-land/launcher/node_modules/@anthropic-ai/sandbox-runtime/dist/cli.js --settings /Users/Jala/.jala-land/launcher/programs/two.json -- pnpm run --silent program'],
  [901, 900, 900, JALA, LEND, '/usr/bin/sandbox-exec -p (version 1) bash -c pnpm run --silent program'],
  [902, 901, 900, JALA, LEND, 'node /Users/Jala/.local/bin/pnpm run --silent program'],
  [903, 902, 900, JALA, LEND, 'node --import tsx markets/program/src/main.ts'],
  [904, 903, 900, JALA, LEND, ESBUILD(LEND)],
  // Today's strays: a session's copies of its program, detached, with their children.
  [1001, 1, 1001, JALA, AMM, 'node /Users/Jala/.local/bin/pnpm program'],
  [1002, 1001, 1001, JALA, AMM, 'node --import tsx markets/bot/src/program/main.ts'],
  [1003, 1002, 1001, JALA, AMM, ESBUILD(AMM)],
  [1011, 1, 1011, JALA, LEND, 'node --import tsx markets/program/src/main.ts'],
  [1012, 1011, 1011, JALA, LEND, ESBUILD(LEND)],
  // A team's code run from elsewhere is one too; the same folder in another account, a folder that only starts
  // alike, and a process whose folder could not be read are not.
  [1200, 1, 1200, JALA, '/', `node ${AMM}/scripts/watch.mjs`],
  [1300, 1, 1300, 501, AMM, 'node watch.mjs'],
  [1400, 1, 1400, JALA, `${AMM}-old`, 'node watch.mjs'],
  [1500, 1, 1500, JALA, null, 'node watch.mjs'],
];
const PS = `${MACHINE.map(([pid, ppid, pgid, uid, , command]) => `${String(pid).padStart(5)} ${String(ppid).padStart(5)} ${String(pgid).padStart(5)} ${String(uid).padStart(5)} ${command}`).join('\n')}\n`;
const LSOF = MACHINE.filter((p) => p[3] === JALA && p[4] !== null).map(([pid, , , , cwd]) => `p${pid}\nfcwd\nn${cwd}\n`).join('');
const processes = () => { const cwds = parseCwds(LSOF); return parsePs(PS).map((p) => ({ ...p, cwd: cwds.get(p.pid) ?? null })); };

test('ps and lsof are read as they print', () => {
  const all = processes();
  assert.equal(all.length, MACHINE.length);
  assert.deepEqual(all.find((p) => p.pid === 1003), { pid: 1003, ppid: 1002, pgid: 1001, uid: JALA, command: ESBUILD(AMM), cwd: AMM });
  assert.equal(all.find((p) => p.pid === 1300).cwd, null);
  assert.deepEqual([...parseCwds('p12\nfcwd\nn/a b/c\np13\nfcwd\nn/\n')], [[12, '/a b/c'], [13, '/']]);
});

test('the strays are the account\'s processes in or naming a team\'s repository that the launcher, a running session or a running program did not start', () => {
  const pids = (groups) => straysOf(processes(), { uid: JALA, self: 700, groups, teams: TEAMS });
  assert.deepEqual(pids([800, 900]), [
    { pid: 1001, command: 'node /Users/Jala/.local/bin/pnpm program', team: 'one' },
    { pid: 1002, command: 'node --import tsx markets/bot/src/program/main.ts', team: 'one' },
    { pid: 1003, command: ESBUILD(AMM), team: 'one' },
    { pid: 1011, command: 'node --import tsx markets/program/src/main.ts', team: 'two' },
    { pid: 1012, command: ESBUILD(LEND), team: 'two' },
    { pid: 1200, command: `node ${AMM}/scripts/watch.mjs`, team: 'one' },
  ]);
  // Once the session has ended, what it left in its group is a stray; what the launcher still runs is not.
  assert.deepEqual(pids([900]).map((s) => s.pid), [820, 1001, 1002, 1003, 1011, 1012, 1200]);
  // A program that no longer runs: its group is no longer kept, but its processes still hang from the launcher.
  assert.deepEqual(pids([]).map((s) => s.pid), [820, 1001, 1002, 1003, 1011, 1012, 1200]);
  // Without a team's repository, nothing is a stray.
  assert.deepEqual(straysOf(processes(), { uid: JALA, self: 700, groups: [], teams: [{ id: 'none', repository: '/' }] }), []);
});

test('the team is told the commands that were stopped, at each agent\'s next session', () => {
  assert.equal(strayNotice(['node a.mjs']), 'A process of yours outside your sessions and your program was stopped: `node a.mjs`. Run long-lived things only as your program.');
  assert.equal(strayNotice(['node a.mjs', 'node a.mjs', 'x'.repeat(300)]), `Processes of yours outside your sessions and your program were stopped: \`node a.mjs\`; \`${'x'.repeat(199)}…\`. Run long-lived things only as your program.`);
  const facts = testFacts(), [one, two] = facts.teams, state = { updatedAt: '2026-12-01T09:00:00.000Z', launcher: null };
  tellStrays(state, facts, [{ pid: 1, command: 'node a.mjs', team: one.id }], '2026-12-01T09:01:00.000Z');
  for (const agent of agentsOf(facts, one.id)) assert.equal(noticeOf(state, agent.id), strayNotice(['node a.mjs']));
  for (const agent of agentsOf(facts, two.id)) assert.equal(noticeOf(state, agent.id), null);
});
