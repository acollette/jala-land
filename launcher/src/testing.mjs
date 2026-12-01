// For the tests: a whole land in a temporary folder. The land's facts as they are, with each team's repository
// moved to a folder made here (a desk as the teams' README lays it out, the roles, a script for the fake `claude`),
// a configuration that points at all of it (and at the fake `claude` and the fake srt), and a clock the test moves
// by hand. Nothing here touches the real land.

import { readFileSync } from 'node:fs';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { instantOf, openLand, validateState } from '../../land/index.mjs';
import { makeConfig, pathsOf } from './config.mjs';

export const FAKE = fileURLToPath(new URL('./fake-claude.mjs', import.meta.url));
export const FAKE_SRT = fileURLToPath(new URL('./fake-srt.mjs', import.meta.url));
const FACTS = fileURLToPath(new URL('../../land/facts.json', import.meta.url));

/**
 * The land's own facts, whatever its teams, agents and islands are called, with what the tests count on fixed: two
 * teams (the land's first two) and the hours of the land's life. A change of the land's schedule, or one more
 * team, is not a change of what the launcher's tests say.
 */
export function testFacts() {
  const facts = JSON.parse(readFileSync(FACTS, 'utf8'));
  facts.teams = facts.teams.slice(0, 2);
  facts.agents = facts.agents.filter((a) => facts.teams.some((t) => t.id === a.team));
  facts.clock = { timezone: 'Europe/Lisbon', dayClosesAt: '18:00' };
  facts.life = {
    dayStartsAt: '07:00', workTurns: ['09:00', '14:00'], nightTurns: ['22:00', '02:00'], nightEndsAt: '05:30', talkOpensAt: '19:00', talkRounds: 4, weekEndsOn: 4,
    weekend: { leaves: { weekday: 5, at: '08:00' }, returns: { weekday: 6, at: '15:30' } }, crossing: { longestSeconds: 40, shortestSeconds: 6 }, contractUsableAfterHours: 24,
  };
  return facts;
}

/**
 * `rules` gives the fake's script per team id; `wishes` each team's first desk/next.json; `config` what differs
 * from the tests' configuration. Returns { root, facts, config, land, clock, repo, at, file, ... }.
 */
export async function makeWorld(t, { rules = {}, wishes = {}, config = {}, start = ['2026-12-01', 8, 50] } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'jala-launcher-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const facts = testFacts(), landDir = path.join(root, 'land'), privateDir = path.join(root, 'private');
  for (const team of facts.teams) {
    team.repository = path.join(root, 'teams', team.id);
    for (const dir of ['.git', 'roles', 'desk/recap', 'desk/petitions', 'desk/decrees', 'desk/journal']) await mkdir(path.join(team.repository, dir), { recursive: true });
    for (const agent of facts.agents.filter((a) => a.team === team.id)) await writeFile(path.join(team.repository, 'roles', `${agent.role}.md`), `# The ${agent.role} of ${team.name}\n`);
    await writeFile(path.join(team.repository, 'desk', 'next.json'), JSON.stringify(wishes[team.id] ?? { model: 'sonnet', effort: 'medium', tonight: 'work', note: '' }));
    await writeFile(path.join(team.repository, '.fake-claude.json'), JSON.stringify(rules[team.id] ?? []));
  }
  await mkdir(landDir, { recursive: true });
  await writeFile(path.join(landDir, 'facts.json'), JSON.stringify(facts));
  const made = makeConfig({
    home: root, path: `${path.dirname(process.execPath)}:/usr/bin:/bin`, claude: FAKE, landDir, privateDir, activityWriteMs: 10,
    // No sweep of the account's real processes unless a test asks for it, with stand-ins (sweep.mjs).
    wall: { closed: [], open: [], selfTestPort: null }, strays: { everySeconds: null }, ...config, program: { srt: FAKE_SRT, ...config.program },
  });
  await mkdir(privateDir, { recursive: true });
  await writeFile(pathsOf(made).tokenFile, 'a-token-for-tests\n', { mode: 0o600 });
  const tz = facts.clock.timezone, at = (date, hour, minute = 0) => instantOf(date, hour, minute, tz);
  const clock = { t: at(...start), now: () => clock.t }, land = openLand(landDir), lines = [];
  // Every state the launcher writes must be a valid one (the land refuses any other), and no tick may fail.
  t.after(() => { const bad = lines.filter((l) => /was not written|tick failed/.test(l)); if (bad.length) throw new Error(`the launcher complained: ${bad.join('; ')}`); });
  return {
    root, facts, config: made, land, landDir, clock, at, lines, log: (line) => lines.push(line),
    repo: (teamId) => facts.teams.find((team) => team.id === teamId).repository,
    /** The state as the map would read it now; it must be a valid one. */
    async written() {
      const state = await land.readState(), bad = validateState(state, facts);
      if (bad.length) throw new Error(`the state written is not valid: ${bad.join('; ')}`);
      return state;
    },
  };
}
