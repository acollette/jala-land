#!/usr/bin/env node
// The launcher's command line (README.md):
//
//   node launcher/src/main.mjs run [--dry]                      the loop: wake the agents by the land's clock
//   node launcher/src/main.mjs once <team> <kind> [--agent <id>] [--dry]   exactly one session, now
//   node launcher/src/main.mjs status                           what each team did today, spent, has left; what is next
//   node launcher/src/main.mjs doctor [--free]                  is this account ready? (--free: without the real session)
//
// Every command takes --config <file>; without it the configuration is config.json in the launcher's private folder
// (as the defaults place it), and the defaults where that file is missing.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openLand } from '../../land/index.mjs';
import { loadConfig, makeConfig, pathsOf } from './config.mjs';
import { preflight, failed, printed } from './checks.mjs';
import { acquireLock } from './lock.mjs';
import { createLauncher } from './launcher.mjs';
import { runDoctor } from './doctor.mjs';
import { readLedger } from './ledger.mjs';
import { readDesk } from './desk.mjs';
import { statusLines } from './status.mjs';

const FAKE = fileURLToPath(new URL('./fake-claude.mjs', import.meta.url));
const stamp = (line) => console.log(`${new Date().toISOString()}  ${line}`);

/** A dry run spawns the fake `claude` of this folder, with the node that runs the launcher. */
const dryConfig = (config) => makeConfig({ ...config, claude: FAKE, path: `${path.dirname(process.execPath)}:${config.path}` });

/** The launcher, once the costless checks pass and no other launcher runs. */
async function ready(config, dry) {
  const lines = await preflight(config, { dry });
  if (failed(lines).length) { for (const line of failed(lines)) console.error(printed(line)); throw new Error('the launcher does not start: the checks above failed (run `doctor` for all of them)'); }
  const lock = await acquireLock(pathsOf(config).lock);
  try { return { lock, launcher: await createLauncher({ config, dry, log: stamp }) }; } catch (error) { await lock.release(); throw error; }
}

async function main(argv) {
  const flags = new Set(argv.filter((a) => a.startsWith('--'))), value = (name) => { const k = argv.indexOf(name); return k >= 0 ? argv[k + 1] : undefined; };
  const words = argv.filter((a, k) => !a.startsWith('--') && !['--config', '--agent'].includes(argv[k - 1])), [command, ...rest] = words;
  const dry = flags.has('--dry'), given = loadConfig(value('--config') ?? pathsOf(makeConfig()).configFile), config = dry ? dryConfig(given) : given;

  if (command === 'doctor') return runDoctor({ config, real: !flags.has('--free') });

  if (command === 'status') {
    const land = openLand(config.landDir), facts = land.loadFacts(), state = await land.readState(), wishes = {};
    if (!state) { console.log('The land has no state yet: the launcher has not run.'); return 0; }
    for (const team of facts.teams) wishes[team.id] = (await readDesk(team.repository)).wish;
    for (const line of statusLines({ facts, config, state, entries: await readLedger(pathsOf(config, { dry: state.simulated }).ledger), wishes, now: Date.now() })) console.log(line);
    return 0;
  }

  if (command === 'once') {
    const [team, kind] = rest;
    const { lock, launcher } = await ready(config, dry);
    try {
      if (!launcher.state.teams[team] || !['work', 'close'].includes(kind)) throw new Error(`once takes a team (${Object.keys(launcher.state.teams).join(', ')}) and a kind (work, close): a turn at a table or a postcard needs its place and is not run alone`);
      const agent = value('--agent');
      if (agent !== undefined && launcher.state.agents[agent]?.team !== team) throw new Error(`${agent} is not an agent of ${team}`);
      const out = await launcher.once({ team, kind, ...(agent ? { agent } : {}) });
      return out?.sessions.length ? 0 : 1;
    } finally { await launcher.stop(); await lock.release(); }
  }

  if (command === 'run') {
    const { lock, launcher } = await ready(config, dry);
    stamp(`the launcher runs${dry ? ' dry: every session is invented' : ''}; the land is ${config.landDir}`);
    // A clean stop: the running sessions are ended, nobody is shown at work, the state is left valid.
    const stop = async (signal) => { stamp(`${signal}: stopping`); await launcher.stop(); await lock.release(); process.exit(0); };
    process.once('SIGINT', () => stop('SIGINT')); process.once('SIGTERM', () => stop('SIGTERM'));
    await launcher.run();
    return null; // the loop keeps the process
  }

  console.error('usage: main.mjs run [--dry] | once <team> <kind> [--agent <id>] [--dry] | status | doctor [--free]   (all: --config <file>)');
  return 2;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main(process.argv.slice(2)).then((code) => { if (code !== null) process.exit(code); }, (error) => { console.error(error.message); process.exit(1); });
}
