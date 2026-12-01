// One tick of the launcher, and the end of a session: what should happen now, decided from the clock, the state,
// the ledger, the teams' wishes, the wakes their programs asked for, the Patron's calls to work, the judge's files and
// the purses' journal.
// `tick` brings the state up to the instant (the day on the plaques, landings, where everyone belongs, the talk in
// progress) and returns the sessions to start; it starts nothing itself. No clock, no disk, no process here: the same inputs give the same
// decisions.

import { landDay, instantIn, addDays, mondayOf, agentsOf, deciderOf, sendTo, arrive, grantByDelay, verdictOf, lifeOf } from '../../land/index.mjs';
import { grant } from './allowance.mjs';
import { endedWell } from './ledger.mjs';
import { notebook, noticeOf, openTalk, endTalk, speakerAt, summonsTalk, addLine, LINE_MAX } from './conversation.mjs';
import { NO_WISH, addTalkSummary, decreePath } from './desk-read.mjs';
import { teamNow, tableOf, workSpotOf, weekendOf } from './schedule.mjs';
import { promptFor } from './prompts.mjs';
import { askStep, askTaken, askEnded } from './ask.mjs';
import { wakeStep, wakeTaken } from './wake.mjs';
import { callStep, callTaken } from './call.mjs';
import { purseOf, boughtStep, boughtTaken } from './purse.mjs';
import { wallClock } from './when.mjs';

const POSTCARDS_KEPT = 40;
const iso = (ms) => new Date(ms).toISOString();
const isAt = (where, place) => where.kind === 'at' && where.island === place.island && where.spot === place.spot;
// Why every session stops for a while, by how a session said it could not go on.
const BACKOFFS = { 'rate-limit': 'the subscription\'s limit was reached', auth: 'Claude refused the login', spawn: 'claude could not be started' };

/** The talk that should open now, if any: a summons first, then the night at the tavern, then the sailing trip. */
function talkToOpen(state, { facts, now, day }, plans) {
  const held = (id) => notebook(state).talked.includes(id), table = tableOf(facts);
  const of = (mode) => plans.filter((p) => p.mode === mode).flatMap((p) => agentsOf(facts, p.team).map((a) => a.id));
  // A conversation starts only when its speakers, two at least, have all arrived.
  const gathered = (ids, place) => ids.length >= 2 && ids.every((id) => isAt(state.agents[id].where, place));
  const nightEnds = [day, addDays(day, 1)].map((d) => instantIn(facts, d, facts.life.nightEndsAt)).find((t) => t > now);
  if (state.tavern.summons) {
    const id = summonsTalk(state), speakers = of('summoned');
    return !held(id) && gathered(speakers, table) ? { id, kind: 'summons', place: table, speakers, topic: state.tavern.summons.topic, day, until: nightEnds } : null;
  }
  const guests = of('tavern');
  if (!held(`tavern@${day}`) && now >= instantIn(facts, day, facts.life.talkOpensAt) && gathered(guests, table)) return { id: `tavern@${day}`, kind: 'tavern', place: table, speakers: guests, topic: null, day, until: nightEnds };
  const sailors = of('sail'), reef = plans.find((p) => p.mode === 'sail')?.place, week = mondayOf(day);
  if (reef && !held(`sail@${week}`) && gathered(sailors, reef)) return { id: `sail@${week}`, kind: 'sail', place: reef, speakers: sailors, topic: null, day, until: weekendOf(facts, week)[1] };
  return null;
}

/** Move the talk on, and say which of its sessions could start now: the next speaker's turn, or at its end what each takes home. */
function talkStep(state, ctx, plans, out) {
  const { facts, now, busy } = ctx, book = notebook(state);
  const paused = (id) => state.teams[state.agents[id].team].status === 'paused';
  const inSession = (talk, part) => [...busy.values()].some((b) => b.talk === talk.id && (part === undefined || b.part === part));
  let talk = book.talk;
  if (talk) {
    if (talk.phase === 'talking') {
      while (talk.turn < talk.turns && paused(speakerAt(talk))) talk.turn++; // a paused team gets no turn
      // Its time is up, its rounds are done, or the Patron has summoned to the table for another talk.
      const called = summonsTalk(state);
      if (now >= talk.until || talk.turn >= talk.turns || (called !== null && called !== talk.id)) talk.phase = 'closing';
    }
    if (talk.phase === 'closing' && !inSession(talk) && talk.speakers.every((id) => talk.took.includes(id) || paused(id))) { endTalk(state); out.log.push(`talk ${talk.id} is over`); talk = null; }
  }
  if (!talk) {
    const next = talkToOpen(state, ctx, plans);
    if (!next) return [];
    openTalk(state, facts, next, lifeOf(facts).talkRounds);
    talk = book.talk;
    out.log.push(`talk ${talk.id} opens with ${talk.speakers.join(', ')}`);
  }
  if (inSession(talk, 'turn')) return []; // one speaks at a time, and nobody goes home before the last line is said
  if (talk.phase === 'talking') return [{ agent: speakerAt(talk), kind: 'talk', part: 'turn', turn: talk.turn, slot: `${talk.id}#${talk.turn}`, talk: talk.id }];
  return talk.speakers.filter((id) => !talk.took.includes(id) && !paused(id) && !busy.has(id)).map((id) => ({ agent: id, kind: 'talk', part: 'home', slot: `${talk.id}/home`, talk: talk.id }));
}

/**
 * One tick at the land's time `ctx.now`. `ctx` is { facts, config, now, verdicts, judge, journal, wishes, ledger,
 * busy, only }: the judge's lines and judge.json (or null), the purses' journal (purse.mjs), each team's wish, the
 * ledger's reading ({ done, spent }), the sessions that are running (agent id to { team, kind, part, talk }), and, for
 * one named session outside the schedule, `only` ({ agent, kind, slot }). The wakes the teams' programs asked for and
 * the sessions they bought are in the state (wake.mjs, purse.mjs). Returns { sessions, log }: the sessions to start
 * now, each with its grant and its prompt.
 */
export function tick(state, ctx) {
  const { facts, config, now, verdicts, judge = null, journal = [], wishes, ledger, busy, only = null } = ctx;
  const book = notebook(state), day = landDay(facts, now), out = { sessions: [], log: [] };

  // The day and the week on each plaque, with what the judge has said of them so far, what the day has spent, and
  // the purse.
  const monday = mondayOf(day);
  for (const [id, team] of Object.entries(state.teams)) {
    team.day = { date: day, ...verdictOf(verdicts, id, 'day', day) };
    team.week = { start: monday, ...verdictOf(verdicts, id, 'week', monday) };
    team.allowance = { day, spentUsd: ledger.spent(id, day), capUsd: config.dailyCapUsd };
    team.purse = purseOf(facts, { verdicts, journal, teamId: id });
  }
  arrive(state, now);
  grantByDelay(state, now);
  if (state.backoff && Date.parse(state.backoff.until) <= now) state.backoff = null;

  const plans = facts.teams.map((t) => teamNow({ facts, config, state, now, day, wish: wishes[t.id] ?? NO_WISH, done: ledger.done, sentHome: book.sentHome, since: Date.parse(book.since) }, t.id));
  const talkSessions = talkStep(state, { ...ctx, day }, plans, out);
  // A teammate asked within a work turn is woken before anything else of its team (ask.mjs).
  const askSessions = facts.teams.flatMap((t) => askStep(state, t.id, day) ?? []);
  // Then a wake its program asked for (wake.mjs), at once.
  const wakeSessions = facts.teams.flatMap((t) => wakeStep(state, { facts, config, now }, t.id) ?? []);
  // Then the turn the Patron called for (call.mjs), before the schedule's.
  const callSessions = plans.flatMap((p) => callStep(state, { facts, log: out.log }, p) ?? []);
  // Then a session it bought with its coins (purse.mjs), as soon as the agent it is for is at home.
  const boughtSessions = facts.teams.flatMap((t) => boughtStep(state, t.id) ?? []);
  const candidates = only ? [only] : [...askSessions, ...wakeSessions, ...callSessions, ...boughtSessions, ...talkSessions, ...plans.flatMap((p) => p.due ?? [])];

  // Which of them start: one session per team at a time, a few at once in all, each within its team's allowance.
  const started = new Set(), taken = new Set([...busy.values()].map((b) => b.team)), refusals = {};
  for (const c of candidates) {
    const agent = state.agents[c.agent], teamId = agent.team, team = state.teams[teamId], talk = c.talk ? book.talk : null;
    const island = talk?.place.island ?? c.island ?? team.island; // where the session takes place
    const blocked = state.backoff ? 'every session is stopped for a while' : team.status === 'paused' ? 'the team is paused' : taken.has(teamId) ? 'the team has a session running'
      : busy.size + started.size >= config.sessionsAtOnce ? 'as many sessions as may run at once are running' : !(agent.where.kind === 'at' && agent.where.island === island) ? 'the agent is not there yet' : null;
    if (blocked) { if (only) out.log.push(`${c.agent} ${c.kind} not started: ${blocked}`); continue; }
    if (c.ask) askTaken(state, teamId);
    if (c.bought) boughtTaken(state, teamId);
    const left = config.dailyCapUsd - ledger.spent(teamId, day), given = grant({ config, kind: c.kind, wish: wishes[teamId] ?? NO_WISH, left, bought: c.bought ?? null });
    if (c.wake) wakeTaken(state, { facts, now }, teamId, given);
    if (c.call) callTaken(state, { facts, log: out.log }, teamId, given);
    if (!given.ok) {
      refusals[teamId] = `a session (${c.kind}) was not started: ${given.reason}`;
      if (only) out.log.push(`${c.agent} ${c.kind} not started: ${given.reason}`);
      // A turn at the table that cannot be paid is passed, so that the talk goes on.
      if (talk && c.part === 'turn') talk.turn++; else if (talk) talk.took.push(c.agent);
      continue;
    }
    if (talk && c.part === 'turn') talk.turn++;
    const decrees = state.decrees.filter((d) => d.team === teamId && !d.readAt).map((d) => ({ id: d.id, file: decreePath(d) }));
    const spec = { team: teamId, agent: c.agent, kind: c.kind, part: c.part ?? null, slot: c.slot, day, talk: c.talk ?? null, turn: c.turn ?? null, island: c.island ?? null, ask: c.ask ?? null, wake: c.wake ?? null, call: c.call ?? null, bought: c.bought ?? null, resume: c.resume ?? null, grant: given, left, decrees, notice: noticeOf(state, c.agent) };
    spec.prompt = promptFor(spec, { facts, config, state, now, judge, verdicts });
    started.add(c.agent); taken.add(teamId);
    out.sessions.push(spec);
  }

  // Where everyone belongs: with its team's plan; at the talk it speaks in until the talk is over; and at its own
  // work spot while it is in a session on its own island.
  const wanted = [];
  for (const plan of plans) {
    const team = state.teams[plan.team];
    for (const { id, role } of agentsOf(facts, plan.team)) {
      const where = state.agents[id].where, inSession = started.has(id) || busy.has(id);
      const place = inSession && where.kind === 'at' && where.island === team.island ? workSpotOf(facts, team, role) : plan.place && book.talk?.speakers.includes(id) ? book.talk.place : plan.place;
      if (place) wanted.push([id, place]);
    }
    team.note = state.backoff ? `every session is stopped until ${wallClock(facts, Date.parse(state.backoff.until)).hour}: ${state.backoff.reason}` : refusals[plan.team] ?? plan.waiting;
  }
  sendTo(state, facts, wanted, now);

  // The table: those who sit there, and the Patron for as long as someone sits with him.
  const table = tableOf(facts), seated = Object.keys(state.agents).filter((id) => isAt(state.agents[id].where, table));
  state.tavern.table = [...seated, ...(seated.length && state.tavern.table.includes(facts.patron.id) ? [facts.patron.id] : [])];
  return out;
}

// What a session leaves in the state when it ends, by its kind. `text` is its answer, or null if it did not end well.
const LEAVES = {
  talk(state, facts, spec, text, now) {
    const talk = notebook(state).talk;
    if (talk?.id !== spec.talk) return; // the talk ended meanwhile: the line is not said
    if (spec.part === 'turn') { if (text) addLine(state, spec.agent, text, now); return; }
    talk.took.push(spec.agent);
    // One summary per team goes to its recap: its decider's if it sat at the table, else its first speaker's.
    const mates = talk.speakers.filter((id) => state.agents[id].team === spec.team), decider = deciderOf(facts, spec.team).id;
    if (text && spec.agent === (mates.includes(decider) ? decider : mates[0])) addTalkSummary(state.teams[spec.team], talk.day, text);
  },
  postcard(state, facts, spec, text, now) {
    if (!text) return;
    state.postcards.push({ agent: spec.agent, island: spec.island, text: text.trim().slice(0, LINE_MAX), time: iso(now) });
    state.postcards.splice(0, Math.max(0, state.postcards.length - POSTCARDS_KEPT));
  },
};

/**
 * A session has ended: `entry` is its line in the ledger, `text` its final answer, `desk` the question and the
 * answer taken off its team's desk ({ ask, answer }, texts; one not there is missing). The decrees it was shown are read, its line or
 * its postcard enters the state, its question or its answer moves the exchange on (ask.mjs), and a session that hit
 * the subscription's limit or was refused the login stops every session for the configured back-off.
 */
export function sessionEnded(state, { facts, config, now }, spec, entry, text, desk = {}) {
  const well = endedWell(entry);
  if (well) for (const d of state.decrees) if (!d.readAt && spec.decrees.some((shown) => shown.id === d.id)) d.readAt = iso(now);
  LEAVES[spec.kind]?.(state, facts, spec, well ? text : null, now);
  askEnded(state, { facts, config }, spec, well, desk);
  if (BACKOFFS[entry.stop]) state.backoff = { until: iso(now + config.backoffMinutes * 60000), reason: BACKOFFS[entry.stop] };
}
