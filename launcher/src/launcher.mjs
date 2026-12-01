// The launcher at work: the effects around the tick. It reads the Patron's orders and the judge's files from the
// land's folder, takes off each team's desk the wake its program asked for (wake.mjs), lets tick.mjs decide, starts
// the sessions it returns (session.mjs), follows each while it runs (the agent's `activity` in the state), and when
// one ends writes the ledger, reads the team's desk (and takes off it a question for a teammate and its answer, and
// what the team buys, written to the purses' journal),
// writes the state, stops what the session left running (sweep.mjs) and restarts the team's program (supervisor.mjs).
// It meets the land only through land/index.mjs, and a team only through its repository.

import { randomUUID } from 'node:crypto';
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { openLand, teamOf } from '../../land/index.mjs';
import { pathsOf, extraEnv } from './config.mjs';
import { buildSettings, writeSettings } from './settings.mjs';
import { readLedger, appendLedger, entryOf, readingOf, endedWell, countedUsd } from './ledger.mjs';
import { usd } from './allowance.mjs';
import { readDesk, writeDecree, roleFileOf, takeAsk, takeWake, takeBuy } from './desk.mjs';
import { mergeRecaps, mergePetitions, parseBuys } from './desk-read.mjs';
import { buy, refunds } from './purse.mjs';
import { sessionArgs, sessionEnv, startSession } from './session.mjs';
import { signerEnvOf } from './signer.mjs';
import { createSupervisor } from './supervisor.mjs';
import { createSweeper } from './sweep.mjs';
import { tellStrays } from './strays.mjs';
import { emptySummary } from './stream.mjs';
import { applyOrder } from './orders.mjs';
import { tick as decide, sessionEnded } from './tick.mjs';
import { wakeAsked } from './wake.mjs';
import { landAtStart } from './land-start.mjs';
import { firstFor } from './schedule.mjs';
import { wallClock } from './when.mjs';

// A running session's activity is stamped again this often, so that a reader can tell a long command from a dead session.
const HEARTBEAT_MS = 30000;
const iso = (ms) => new Date(ms).toISOString();

/**
 * A launcher on a land. `config` is the configuration; `dry` runs invented sessions (config.claude is then the fake);
 * `now` is the clock (the land of a launcher runs on the real time); `log` takes one line at a time; `processes`
 * how the account's processes are listed and signalled ({ run, signal, wait } of sweep.mjs: the tests' stand-ins).
 * Returns { state, tick, once, run, settled, stop }.
 */
export async function createLauncher({ config, dry = false, now = Date.now, log = console.log, processes = {} }) {
  const land = openLand(config.landDir), facts = land.loadFacts(), paths = pathsOf(config, { dry });
  await mkdir(paths.sessionsDir, { recursive: true });
  const settingsFile = await writeSettings(paths.settings, buildSettings(config));
  const entries = await readLedger(paths.ledger), journal = await readLedger(paths.purse);
  const { state, fresh } = landAtStart(await land.readState(), facts, now(), dry);
  // Orders given before this land existed are not for it.
  let offset = fresh ? (await land.readOrders(0)).offset : 0;
  const wishes = {}, busy = new Map(), running = new Map(), tasks = new Set(), decreesWritten = new Set(), notes = {};
  let saving = Promise.resolve(), lastWrite = 0, soon = null, timer = null, strayTimer = null, ticking = false, stopping = false, supervisor = null, sweeper = null;

  const write = () => {
    saving = saving.then(async () => { state.updatedAt = iso(now()); lastWrite = Date.now(); await land.writeState(state, facts); }).catch((error) => log(`the state was not written: ${error.message}`));
    return saving;
  };
  /** Write the state, but not more often than the configuration allows: a session's activity changes many times a second. */
  const writeSoon = () => {
    if (soon || stopping) return;
    soon = setTimeout(() => { soon = null; write(); }, Math.max(0, lastWrite + config.activityWriteMs - Date.now()));
  };

  const repositoryOf = (teamId) => teamOf(facts, teamId).repository;
  /** A team's own variables, the same for its sessions and its program: the configuration's, and the signer's. */
  const teamVars = async (teamId) => ({ ...extraEnv(config, teamId), ...(await signerEnvOf(config, teamId)) });
  const when = (time) => { const { date, hour } = wallClock(facts, Date.parse(time)); return `${date} ${hour}`; };

  /** What a team's desk says now: its wish for the launcher, its view, its recaps and its petitions for the state. */
  async function readDeskOf(teamId) {
    const desk = await readDesk(repositoryOf(teamId));
    wishes[teamId] = desk.wish;
    state.teams[teamId].view = desk.view;
    mergeRecaps(state.teams[teamId], desk.recaps);
    mergePetitions(state, facts, teamId, desk.petitions, now());
  }
  /** Every decree of the state is a file on its team's desk. */
  async function putDecrees() {
    for (const decree of state.decrees) {
      if (decreesWritten.has(decree.id)) continue;
      decreesWritten.add(decree.id);
      await writeDecree(repositoryOf(decree.team), decree, when(decree.time)).catch((error) => log(`decree ${decree.id} was not put on ${decree.team}'s desk: ${error.message}`));
    }
  }

  function start(spec) {
    const agent = state.agents[spec.agent];
    // A session of an exchange may go on with one of this turn (ask.mjs): it keeps that session's id.
    spec.sessionId = spec.resume ?? randomUUID();
    busy.set(spec.agent, { team: spec.team, kind: spec.kind, part: spec.part, talk: spec.talk });
    agent.session = spec.sessionId;
    agent.activity = { tool: null, text: null, at: iso(now()) };
    log(`${spec.agent}: ${spec.kind} starts (${spec.slot}; ${spec.grant.model}, ${spec.grant.effort}, up to ${usd(spec.grant.capUsd)})`);
    const task = (async () => {
      let outcome;
      try {
        // The token is read for each session and given to nothing else; a dry run needs none.
        const token = dry ? null : (await readFile(paths.tokenFile, 'utf8')).trim();
        const logs = path.join(paths.sessionsDir, spec.day);
        await mkdir(logs, { recursive: true });
        // The launcher was stopped before the session began: nothing ran, nothing is counted.
        if (stopping) { busy.delete(spec.agent); agent.activity = null; return; }
        const session = startSession({
          command: config.claude, cwd: repositoryOf(spec.team), limitMs: spec.grant.minutes * 60000, logFile: path.join(logs, `${spec.agent}-${spec.sessionId}.jsonl`),
          args: sessionArgs({ prompt: spec.prompt, roleFile: roleFileOf(repositoryOf(spec.team), agent.role), model: spec.grant.model, effort: spec.grant.effort, capUsd: spec.grant.capUsd, settingsFile, sessionId: spec.sessionId, name: spec.agent, resume: spec.resume !== null }),
          env: sessionEnv({ home: config.home, path: config.path, token, extra: await teamVars(spec.team) }),
          onActivity: (activity) => { agent.activity = { ...activity, at: iso(now()) }; writeSoon(); },
        });
        running.set(spec.agent, session);
        outcome = await session.done;
      } catch (error) { outcome = { summary: emptySummary(), exitCode: null, timedOut: false, stopped: false, spawnError: error.message, stderr: '' }; }
      await finish(spec, outcome);
    })();
    tasks.add(task);
    task.finally(() => tasks.delete(task));
  }

  async function finish(spec, outcome) {
    const t = now(), entry = entryOf(spec, outcome, t);
    entries.push(entry);
    await appendLedger(paths.ledger, entry).catch((error) => log(`the ledger was not written: ${error.message}`));
    await readDeskOf(spec.team).catch((error) => log(`${spec.team}'s desk was not read: ${error.message}`));
    const asked = await takeAsk(repositoryOf(spec.team)).catch((error) => { log(`${spec.team}'s question and answer were not read: ${error.message}`); return {}; });
    running.delete(spec.agent); busy.delete(spec.agent);
    state.agents[spec.agent].activity = null;
    sessionEnded(state, { facts, config, now: t }, spec, entry, outcome.summary.result?.text ?? null, asked);
    const wanted = await takeBuy(repositoryOf(spec.team)).catch((error) => { log(`${spec.team}'s purchase was not read: ${error.message}`); return null; });
    if (wanted !== null) await keep(buy(state, { facts, now: t, journal, verdicts: await land.readVerdicts() }, spec, parseBuys(wanted)));
    const how = endedWell(entry) ? 'ended' : `did not end well (${entry.stop ?? entry.subtype ?? outcome.spawnError ?? `exit ${entry.exitCode}`})`;
    log(`${spec.agent}: ${spec.kind} ${how}, ${entry.costUsd === null ? `cost unknown, counted as ${usd(countedUsd(entry))}` : usd(entry.costUsd)}`);
    if (state.backoff && Date.parse(state.backoff.until) > t) log(`every session is stopped until ${when(state.backoff.until)}: ${state.backoff.reason}`);
    await write();
    if (stopping) return;
    // What the session left running is stopped; then its program runs the code it may have changed.
    await sweep();
    supervisor?.restart(spec.team);
  }

  /** Stop the strays of the account (sweep.mjs): each is logged, and its team told at its next session. */
  async function sweep() {
    if (!sweeper || stopping) return;
    const stopped = await sweeper.sweep().catch((error) => { log(`the account's processes were not swept: ${error.message}`); return []; });
    if (!stopped.length) return;
    for (const s of stopped) log(`${s.team}: a process outside its sessions and its program was stopped: pid ${s.pid}, ${s.command}`);
    tellStrays(state, facts, stopped, iso(now()));
    await write();
  }

  /** New lines of the purses' journal: kept in memory for the tick, and on the disk. */
  async function keep(lines) {
    for (const line of lines) {
      journal.push(line);
      log(`${line.team}: ${line.refund ? 'refunded' : 'bought'} ${line.item}, ${line.coins} coins`);
      await appendLedger(paths.purse, line).catch((error) => log(`the purses' journal was not written: ${error.message}`));
    }
  }

  /** A wake each team's program asked for since the last tick enters the state. */
  async function takeWakes(t) {
    for (const team of facts.teams) {
      const text = await takeWake(team.repository).catch((error) => { log(`${team.id}'s wake was not read: ${error.message}`); return null; });
      if (text !== null) { log(`${team.id}: its program asks for a wake`); wakeAsked(state, { facts, now: t }, team.id, text); }
    }
  }

  /** One tick: the orders, the wakes, the judge's files, the decision, its effects. `only` names one session to run outside the schedule. */
  async function tick(only = null) {
    if (ticking || stopping) return;
    ticking = true;
    try {
      const t = now(), before = JSON.stringify(state), read = await land.readOrders(offset);
      offset = read.offset;
      for (const order of read.orders) {
        // An order is carried out once: the state remembers the last one, and ids sort in the order they were given.
        if (typeof order?.id !== 'string' || (state.orders.lastCarriedOut !== null && order.id <= state.orders.lastCarriedOut)) continue;
        log(`order ${order.id} (${order.kind}): ${applyOrder(state, order, { facts, now: t }) ?? 'skipped: it is no order the launcher knows, or it names nothing known'}`);
      }
      await takeWakes(t);
      await keep(refunds(state, journal, t));
      const out = decide(state, { facts, config, now: t, verdicts: await land.readVerdicts(), judge: await land.readJudge(), journal, wishes, ledger: readingOf(entries), busy, only });
      for (const line of out.log) log(line);
      for (const [id, team] of Object.entries(state.teams)) { if (team.note && team.note !== notes[id]) log(`${id}: ${team.note}`); notes[id] = team.note; }
      await putDecrees();
      for (const spec of out.sessions) start(spec);
      for (const id of busy.keys()) { const a = state.agents[id].activity; if (a && t - Date.parse(a.at) >= HEARTBEAT_MS) a.at = iso(t); }
      if (JSON.stringify(state) !== before) await write();
      return out;
    } finally { ticking = false; }
  }

  /** Until every running session has ended and left its trace. */
  async function settled() { while (tasks.size) await Promise.allSettled([...tasks]); await saving; }

  for (const team of facts.teams) await readDeskOf(team.id).catch((error) => log(`${team.id}'s desk was not read: ${error.message}`));
  await write();

  return {
    state, tick, settled,
    /** Exactly one session of `kind` for `team`, now, whatever the schedule says; by `agent`, or by the one that kind starts with. */
    async once({ team, kind, agent = firstFor(facts, team, kind) }) {
      const out = await tick({ agent, kind, slot: `once@${iso(now())}` });
      await settled();
      return out;
    },
    /**
     * The loop: the teams' programs started and the strays swept every `strays.everySeconds` (not in a dry run: they
     * are real), a tick now, then one every `tickSeconds`.
     */
    run() {
      if (!dry) {
        supervisor = createSupervisor({
          config, teams: facts.teams, varsOf: teamVars, settingsFileOf: (teamId) => path.join(paths.programsDir, `${teamId}.json`), log,
          onChange: (teamId, running) => { const programs = state.teams[teamId].programs; if (programs.running !== running) { programs.running = running; write(); } },
        });
        for (const team of facts.teams) supervisor.restart(team.id);
        if (config.strays.everySeconds !== null) {
          const groups = () => [...[...running.values()].map((session) => session.group), ...supervisor.groups()];
          sweeper = createSweeper({ uid: process.getuid(), self: process.pid, teams: facts.teams, groups, log, ...processes });
          strayTimer = setInterval(sweep, config.strays.everySeconds * 1000);
        }
      }
      const beat = () => tick().catch((error) => log(`tick failed: ${error.message}`));
      timer = setInterval(beat, config.tickSeconds * 1000);
      return beat();
    },
    /** Stop cleanly: no new session, the running ones and the programs are ended, nobody is shown at work, and the state is left valid. */
    async stop() {
      if (stopping) return;
      stopping = true;
      clearInterval(timer); clearInterval(strayTimer); clearTimeout(soon);
      for (const session of running.values()) session.stop();
      await Promise.all([settled(), supervisor?.stop(), sweeper?.settled()]);
      for (const agent of Object.values(state.agents)) agent.activity = null;
      await write();
    },
  };
}
