import test from 'node:test';
import assert from 'node:assert/strict';
import { instantOf, validateState, agentsOf, deciderOf, islandOf, newPetition } from '../../land/index.mjs';
import { makeConfig } from './config.mjs';
import { readingOf } from './ledger.mjs';
import { landAtStart } from './land-start.mjs';
import { tick, sessionEnded } from './tick.mjs';
import { wakeAsked } from './wake.mjs';
import { applyOrder } from './orders.mjs';
import { tableOf, workSpotOf, houseOf } from './schedule.mjs';
import { testFacts } from './testing.mjs';

const facts = testFacts(), config = makeConfig(), tz = facts.clock.timezone, at = (date, h, m = 0) => instantOf(date, h, m, tz), DAY = '2026-12-01';
const [one, two] = facts.teams.map((t) => t.id), roster = (team) => agentsOf(facts, team).map((a) => a.id), iso = (ms) => new Date(ms).toISOString();
const land = (now) => landAtStart(null, facts, now, false).state;
/** A tick with nothing running, an empty ledger and no wish, unless told otherwise. */
const run = (state, now, more = {}) => { const out = tick(state, { facts, config, now, verdicts: [], wishes: {}, ledger: readingOf(more.entries ?? []), busy: new Map(), ...more }); assert.deepEqual(validateState(state, facts), []); return out; };
const line = (spec, more = {}) => ({ team: spec.team, agent: spec.agent, slot: spec.slot, kind: spec.kind, day: spec.day, costUsd: 0.5, capUsd: spec.grant.capUsd, isError: false, stop: null, ...more });

test('the same inputs give the same decisions, and the state given is the only thing changed', () => {
  const a = land(at(DAY, 9)), b = land(at(DAY, 9));
  const outA = run(a, at(DAY, 9)), outB = run(b, at(DAY, 9));
  assert.deepEqual(outA, outB);
  assert.deepEqual(a, b);
});

test('at a work hour the first of each roster is woken, with what was granted, a prompt, and its place at work', () => {
  const state = land(at(DAY, 8)), quiet = run(state, at(DAY, 8, 59));
  assert.deepEqual(quiet.sessions, []);
  const out = run(state, at(DAY, 9));
  assert.deepEqual(out.sessions.map((s) => [s.team, s.agent, s.kind, s.part, s.slot, s.day, s.grant.model, s.grant.capUsd, s.left]), [one, two].map((team) => [team, roster(team)[0], 'work', 'day', `day@${DAY}/09:00`, DAY, 'sonnet', 2.5, 15]));
  for (const s of out.sessions) {
    assert.ok(s.prompt.includes('This is a work turn') && s.prompt.includes('$15.00 left today'));
    assert.deepEqual(state.agents[s.agent].where, { kind: 'at', ...workSpotOf(facts, state.teams[s.team], state.agents[s.agent].role) });
    assert.deepEqual(state.agents[roster(s.team)[1]].where, { kind: 'at', ...houseOf(facts, state.teams[s.team]) });
  }
  // While it runs, its team is given nothing else and it stays at work; once the ledger has its turn, the next of the roster.
  const busy = new Map(out.sessions.map((s) => [s.agent, { team: s.team, kind: s.kind, part: s.part, talk: null }]));
  assert.deepEqual(run(state, at(DAY, 9, 1), { busy }).sessions, []);
  assert.ok(out.sessions.every((s) => state.agents[s.agent].where.spot === workSpotOf(facts, state.teams[s.team], state.agents[s.agent].role).spot));
  const next = run(state, at(DAY, 9, 5), { entries: out.sessions.map((s) => line(s)) });
  assert.deepEqual(next.sessions.map((s) => [s.agent, s.left]), [one, two].map((team) => [roster(team)[1], 14.5]));
  assert.ok(out.sessions.every((s) => state.agents[s.agent].where.spot === houseOf(facts, state.teams[s.team]).spot));
});

test('only so many sessions run at once, one per team; the rest wait their turn', () => {
  const state = land(at(DAY, 9)), tight = { ...config, sessionsAtOnce: 1 };
  const first = tick(state, { facts, config: tight, now: at(DAY, 9), verdicts: [], wishes: {}, ledger: readingOf([]), busy: new Map() });
  assert.deepEqual(first.sessions.map((s) => s.team), [one]);
  const busy = new Map([[first.sessions[0].agent, { team: one, kind: 'work', part: 'day', talk: null }]]);
  assert.deepEqual(tick(state, { facts, config: tight, now: at(DAY, 9, 1), verdicts: [], wishes: {}, ledger: readingOf([]), busy }).sessions, []);
});

test('a session that does not fit what is left of the team\'s day is not started, and the team\'s note says why', () => {
  const state = land(at(DAY, 9)), spent = [{ team: one, agent: 'someone', slot: 'earlier', day: DAY, costUsd: 13, capUsd: 2.5 }];
  const out = run(state, at(DAY, 9), { entries: spent });
  assert.deepEqual(out.sessions.map((s) => s.team), [two]);
  assert.equal(state.teams[one].note, 'a session (work) was not started: $2.00 is left of today\'s $15.00, and it may cost $2.50');
  assert.equal(state.teams[two].note, null);
  // The state says what each team has spent of its day, an unknown cost counted as its cap.
  assert.deepEqual(state.teams[one].allowance, { day: DAY, spentUsd: 13, capUsd: config.dailyCapUsd });
  assert.deepEqual(run(state, at(DAY, 9, 1), { entries: [...spent, { ...spent[0], costUsd: null }] }) && state.teams[one].allowance.spentUsd, 15.5);
  assert.deepEqual(state.teams[two].allowance, { day: DAY, spentUsd: 0, capUsd: config.dailyCapUsd });
  // Yesterday's spending is not today's.
  assert.equal(run(land(at(DAY, 9)), at(DAY, 9), { entries: [{ ...spent[0], day: '2026-11-30' }] }).sessions.length, 2);
});

test('a paused team gets no session and stays where it is; in a back-off nobody is woken, and the state says so', () => {
  const state = land(at(DAY, 9));
  state.teams[one].status = 'paused';
  assert.deepEqual(run(state, at(DAY, 9)).sessions.map((s) => s.team), [two]);
  const stopped = land(at(DAY, 9));
  stopped.backoff = { until: iso(at(DAY, 9, 30)), reason: 'the subscription\'s limit was reached' };
  assert.deepEqual(run(stopped, at(DAY, 9)).sessions, []);
  assert.equal(stopped.teams[one].note, 'every session is stopped until 09:30: the subscription\'s limit was reached');
  assert.equal(run(stopped, at(DAY, 9, 30)).sessions.length, 2);
  assert.deepEqual([stopped.backoff, stopped.teams[one].note], [null, null]);
});

test('the plaque shows the land\'s day and what the judge said of it; an unknown figure stays null', () => {
  const state = land(at(DAY, 12)), verdicts = [{ team: one, day: DAY, return: 0.004, benchmark: 0.001, verdict: 'positive' }, { team: one, week: '2026-11-30', return: 0.01, benchmark: 0.002, verdict: 'positive' }];
  run(state, at(DAY, 12), { verdicts });
  assert.deepEqual(state.teams[one].day, { date: DAY, return: 0.004, benchmark: 0.001, verdict: 'positive' });
  assert.deepEqual(state.teams[one].week, { start: '2026-11-30', return: 0.01, benchmark: 0.002, verdict: 'positive' });
  assert.deepEqual(state.teams[two].day, { date: DAY, return: null, benchmark: null, verdict: null });
  run(state, at('2026-12-02', 6, 59), { verdicts });
  assert.equal(state.teams[one].day.date, DAY); // the closed day stands until the morning
  run(state, at('2026-12-02', 7), { verdicts });
  assert.deepEqual(state.teams[one].day, { date: '2026-12-02', return: null, benchmark: null, verdict: null });
  run(state, at('2026-12-07', 7), { verdicts });
  assert.deepEqual(state.teams[one].week, { start: '2026-12-07', return: null, benchmark: null, verdict: null });
});

test('a contract nobody refused is granted by its delay; a new decree is shown to the next session and read when that session ends well', () => {
  const state = land(at(DAY, 8));
  state.petitions.push(newPetition(facts, { id: 'p', team: one, kind: 'contract', text: 'a router' }, at(DAY, 8)));
  state.decrees.push({ id: 'o-1', team: one, text: 'Hold.', time: iso(at(DAY, 8)), readAt: null });
  const [spec] = run(state, at(DAY, 9)).sessions;
  assert.deepEqual(spec.decrees, [{ id: 'o-1', file: 'desk/decrees/o-1.md' }]);
  assert.match(spec.prompt, /The Patron has decreed since your team last read him: desk\/decrees\/o-1\.md\. Read it before anything else\./);
  sessionEnded(state, { facts, config, now: at(DAY, 9, 5) }, spec, line(spec, { isError: true }), null);
  assert.equal(state.decrees[0].readAt, null); // a session that failed read nothing
  sessionEnded(state, { facts, config, now: at(DAY, 9, 6) }, spec, line(spec), 'Done.');
  assert.equal(state.decrees[0].readAt, iso(at(DAY, 9, 6)));
  run(state, at('2026-12-02', 8));
  assert.deepEqual([state.petitions[0].state, state.petitions[0].by], ['granted', 'delay']);
});

test('one named session can be decided outside the schedule, within the same rules', () => {
  const state = land(at(DAY, 11)), closer = deciderOf(facts, one).id, only = { agent: closer, kind: 'close', slot: 'once@now' };
  const out = run(state, at(DAY, 11), { only });
  assert.deepEqual(out.sessions.map((s) => [s.agent, s.kind, s.slot, s.grant.capUsd]), [[closer, 'close', 'once@now', 1]]);
  state.teams[one].status = 'paused';
  const refused = run(state, at(DAY, 11), { only });
  assert.deepEqual([refused.sessions, refused.log], [[], [`${closer} close not started: the team is paused`]]);
});

test('a talk: it opens when its speakers have all arrived, one speaks at a time, each takes home what it keeps, and it ends', () => {
  const now = at(DAY, 19), state = land(at(DAY, 8)), speakers = roster(one), closed = [{ team: one, agent: deciderOf(facts, one).id, slot: `close@${DAY}`, day: DAY, costUsd: 0.3, capUsd: 1 }];
  const more = { verdicts: [{ team: one, day: DAY, verdict: 'positive' }, { team: two, day: DAY, verdict: 'negative' }], wishes: { [one]: { tonight: 'tavern' }, [two]: { tonight: 'rest' } }, entries: [...closed, { ...closed[0], team: two, agent: deciderOf(facts, two).id }] };
  // They set sail; nothing opens while they are at sea.
  assert.deepEqual(run(state, now, more).sessions, []);
  assert.ok(speakers.every((id) => state.agents[id].where.kind === 'travelling'));
  assert.equal(state.launcher.talk, null);
  const landed = Date.parse(state.agents[speakers[0]].where.arrivesAt), first = run(state, landed, more);
  assert.deepEqual([state.launcher.talk.id, state.launcher.talk.speakers, state.launcher.talk.turns, state.tavern.table], [`tavern@${DAY}`, speakers, facts.life.talkRounds * 2, speakers]);
  assert.deepEqual(first.sessions.map((s) => [s.agent, s.kind, s.part, s.turn, s.slot, s.grant.model, s.talk]), [[speakers[0], 'talk', 'turn', 0, `tavern@${DAY}#0`, 'haiku', `tavern@${DAY}`]]);
  assert.match(first.sessions[0].prompt, /Nobody has spoken yet: you open\./);
  // While it speaks nobody else does; its line enters the conversation; then the other is given its turn, and hears it.
  const speaking = new Map([[speakers[0], { team: one, kind: 'talk', part: 'turn', talk: `tavern@${DAY}` }]]);
  assert.deepEqual(run(state, landed + 1000, { ...more, busy: speaking }).sessions, []);
  sessionEnded(state, { facts, config, now: landed + 2000 }, first.sessions[0], line(first.sessions[0]), 'Gas cost us a dollar.');
  const second = run(state, landed + 3000, more);
  assert.deepEqual(second.sessions.map((s) => [s.agent, s.turn]), [[speakers[1], 1]]);
  assert.match(second.sessions[0].prompt, /The talk so far:\n- .+: Gas cost us a dollar\./);
  // A turn that ends badly says nothing, and is not given again.
  sessionEnded(state, { facts, config, now: landed + 4000 }, second.sessions[0], line(second.sessions[0], { isError: true }), 'An error message.');
  assert.equal(state.tavern.conversation.length, 1);
  assert.deepEqual(run(state, landed + 5000, more).sessions.map((s) => s.turn), [2]);
  // The rounds done, each takes home what it keeps, one of a team at a time; the team's recap gets one summary; the talk ends.
  state.launcher.talk.turn = state.launcher.talk.turns;
  const home = run(state, landed + 6000, more);
  assert.deepEqual([state.launcher.talk.phase, home.sessions.map((s) => [s.agent, s.part, s.slot])], ['closing', [[speakers[0], 'home', `tavern@${DAY}/home`]]]);
  sessionEnded(state, { facts, config, now: landed + 7000 }, home.sessions[0], line(home.sessions[0]), 'The first one\'s summary.');
  const last = run(state, landed + 8000, more);
  assert.deepEqual(last.sessions.map((s) => s.agent), [speakers[1]]);
  sessionEnded(state, { facts, config, now: landed + 9000 }, last.sessions[0], line(last.sessions[0]), 'The decider\'s summary.');
  const teller = deciderOf(facts, one).id === speakers[1] ? 'The decider\'s summary.' : 'The first one\'s summary.';
  assert.deepEqual(state.teams[one].recaps.map((r) => [r.day, r.discussed]), [[DAY, `At the table: ${teller}`]]);
  const over = run(state, landed + 10000, more);
  assert.deepEqual([over.sessions, state.launcher.talk, state.launcher.talked, over.log], [[], null, [`tavern@${DAY}`], [`talk tavern@${DAY} is over`]]);
  assert.deepEqual(run(state, landed + 60000, more).sessions, []); // held once
  assert.ok(speakers.every((id) => state.agents[id].where.island === tableOf(facts).island)); // they stay for the night
});

test('a turn at the table that the team cannot pay is passed, and the talk goes on', () => {
  const now = at(DAY, 10), state = land(now), all = facts.agents.map((a) => a.id);
  state.tavern.summons = { teams: [one, two], topic: 'gas', time: iso(now) };
  for (const id of all) state.agents[id].where = { kind: 'at', ...tableOf(facts) };
  const broke = [{ team: one, agent: 'x', slot: 'y', day: DAY, costUsd: 14.9, capUsd: 1 }];
  const out = run(state, now, { entries: broke });
  assert.deepEqual([out.sessions, state.launcher.talk.turn], [[], 1]);
  assert.match(state.teams[one].note, /a session \(talk\) was not started/);
  // The next speaker whose team can pay is the one who speaks.
  let next = [];
  for (let k = 1; !next.length && k < all.length; k++) next = run(state, now + k * 1000, { entries: broke }).sessions;
  assert.deepEqual(next.map((s) => [s.team, s.kind, s.part]), [[two, 'talk', 'turn']]);
});

test('a teammate asked within a work turn is woken before the team\'s next turn, at its work spot; one that cannot be paid ends the exchange', () => {
  const state = land(at(DAY, 9)), [asker, mate] = roster(one), [first] = run(state, at(DAY, 9)).sessions;
  first.sessionId = 's-asker';
  sessionEnded(state, { facts, config, now: at(DAY, 9, 5) }, first, line(first), 'Done.', { ask: JSON.stringify({ to: mate, text: 'Is the hedge on?' }) });
  const entries = [line(first)], out = run(state, at(DAY, 9, 6), { entries });
  const answer = out.sessions.find((s) => s.team === one);
  assert.deepEqual([answer.agent, answer.kind, answer.part, answer.slot, answer.resume, answer.grant.capUsd], [mate, 'answer', 'answer', `day@${DAY}/09:00/ask:${asker}#1`, null, 0.8]);
  assert.match(answer.prompt, /A question from .+, within its work turn: Is the hedge on\?/);
  assert.deepEqual(state.agents[mate].where, { kind: 'at', ...workSpotOf(facts, state.teams[one], state.agents[mate].role) });
  assert.equal(run(state, at(DAY, 9, 7), { entries }).sessions.find((s) => s.team === one)?.part, 'day'); // given once
  // Asked again, by a team that has nothing left: the exchange ends, the team's note says why, the turn goes on.
  sessionEnded(state, { facts, config, now: at(DAY, 9, 8) }, first, line(first), 'Done.', { ask: JSON.stringify({ to: mate, text: 'Again?' }) });
  const broke = [...entries, { team: one, agent: 'x', slot: 'y', day: DAY, costUsd: 14.5, capUsd: 1 }];
  assert.deepEqual(run(state, at(DAY, 9, 9), { entries: broke }).sessions.filter((s) => s.team === one), []);
  assert.equal(state.launcher.asks[one].next, null);
  assert.equal(run(state, at(DAY, 9, 10), { entries }).sessions.find((s) => s.team === one)?.part, 'day');
});

test('a wake the program asked for starts at once for the team\'s decider, at its work spot, with the judge\'s figures; it waits while a session of the team runs', () => {
  const state = land(at(DAY, 10)), decider = deciderOf(facts, one).id, judge = { teams: { [one]: { value: 99, funded: 100, valuedAt: iso(at(DAY, 10)) } } };
  wakeAsked(state, { facts, now: at(DAY, 10) }, one, JSON.stringify({ reason: 'Out of range.' }));
  const busy = new Map([[roster(one)[0], { team: one, kind: 'work', part: 'day', talk: null }]]);
  assert.deepEqual(run(state, at(DAY, 10, 1), { busy }).sessions.filter((s) => s.team === one), []);
  const [spec] = run(state, at(DAY, 10, 5), { judge }).sessions;
  assert.deepEqual([spec.agent, spec.kind, spec.slot, spec.grant.capUsd, spec.wake.reason], [decider, 'wake', `wake@${DAY}#1`, 1, 'Out of range.']);
  assert.match(spec.prompt, /The judge values your team's wallet at \$99\.00, of \$100\.00 the Patron put in/);
  assert.match(spec.prompt, /This is a wake: your team's program called you at 10:00, saying: Out of range\./);
  assert.deepEqual(state.agents[decider].where, { kind: 'at', ...workSpotOf(facts, state.teams[one], state.agents[decider].role) });
  // Within the gap the next call is dropped, and the decider hears why at its next session.
  wakeAsked(state, { facts, now: at(DAY, 10, 30) }, one, JSON.stringify({ reason: 'Again.' }));
  assert.deepEqual(run(state, at(DAY, 10, 30)).sessions, []);
  const [next] = run(state, at(DAY, 14)).sessions.filter((s) => s.team === one);
  assert.equal(next.agent, roster(one)[0]); // the turn's first; the decider is told at its own session
  wakeAsked(state, { facts, now: at(DAY, 14, 1) }, one, JSON.stringify({ reason: 'Later.' }));
  const [later] = run(state, at(DAY, 14, 1)).sessions.filter((s) => s.team === one);
  assert.match(later.prompt, /The last wake your team's program asked for \(desk\/wake\.json, at 10:30\) was dropped: the last wake started less than 60 minutes before\.\n\nThis is a wake/);
});

test('the Patron\'s call is a work turn now, with his words on top; it waits for a running session, is held while paused or in a back-off, and is dropped when it cannot be paid', () => {
  const state = land(at(DAY, 10)), [first] = roster(one);
  applyOrder(state, { id: 'o-1', kind: 'team.call', team: one, text: 'Look at the hedge.' }, { facts, now: at(DAY, 10) });
  const busy = new Map([[first, { team: one, kind: 'work', part: 'day', talk: null }]]);
  assert.deepEqual(run(state, at(DAY, 10, 1), { busy }).sessions, []);
  state.teams[one].status = 'paused';
  assert.deepEqual(run(state, at(DAY, 10, 2)).sessions, []);
  state.teams[one].status = 'working'; state.backoff = { until: iso(at(DAY, 10, 30)), reason: 'limit' };
  assert.deepEqual(run(state, at(DAY, 10, 3)).sessions, []);
  const [spec] = run(state, at(DAY, 10, 30)).sessions;
  assert.deepEqual([spec.agent, spec.kind, spec.part, spec.slot, spec.grant.capUsd], [first, 'work', 'call', 'call@o-1', 2.5]);
  assert.match(spec.prompt, /^You are .+\n\nThe Patron called you to work now\. His words: Look at the hedge\.\n\n.+\n\nThis is a work turn: /s);
  assert.match(spec.prompt, /To ask a teammate/);
  assert.deepEqual(state.agents[first].where, { kind: 'at', ...workSpotOf(facts, state.teams[one], state.agents[first].role) });
  // The roster's next, once the first has ended; then, with less left than a work turn costs, it is dropped and the team told.
  const broke = [line(spec), { team: one, agent: 'x', slot: 'y', day: DAY, costUsd: 12.5, capUsd: 1 }], out = run(state, at(DAY, 10, 40), { entries: broke });
  assert.deepEqual([out.sessions, out.log], [[], [`${one}: the Patron's call to work was dropped: $2.00 is left of today's $15.00, and it may cost $2.50`]]);
  const [next] = run(state, at(DAY, 14)).sessions.filter((s) => s.team === one);
  assert.match(next.prompt, /The Patron's call to work \(at 10:00\) was dropped: \$2\.00 is left/);
  assert.equal(next.slot, `day@${DAY}/14:00`);
});

test('a postcard enters the state as its writer answered; a session that hit the limit starts the back-off', () => {
  const now = at(DAY, 10), state = land(now), visit = facts.islands.find((i) => i.kind === 'visit'), agent = roster(one)[0];
  const spec = { team: one, agent, kind: 'postcard', part: null, slot: 's', day: DAY, talk: null, island: visit.id, decrees: [], grant: { capUsd: 0.2 } };
  sessionEnded(state, { facts, config, now }, spec, line(spec), '  The archive smells of salt.  ');
  sessionEnded(state, { facts, config, now }, spec, line(spec, { isError: true }), 'An error.');
  assert.deepEqual(state.postcards, [{ agent, island: visit.id, text: 'The archive smells of salt.', time: iso(now) }]);
  assert.equal(state.backoff, null);
  for (const [stop, reason] of [['rate-limit', /limit/], ['auth', /login/], ['spawn', /could not be started/]]) {
    sessionEnded(state, { facts, config, now }, spec, line(spec, { isError: true, stop }), null);
    assert.equal(state.backoff.until, iso(now + config.backoffMinutes * 60000));
    assert.match(state.backoff.reason, reason);
    state.backoff = null;
  }
  for (const stop of ['limit', 'stopped', null]) { sessionEnded(state, { facts, config, now }, spec, line(spec, { stop }), null); assert.equal(state.backoff, null); }
  assert.deepEqual(validateState(state, facts), []);
  assert.equal(islandOf(facts, visit.id).kind, 'visit');
});
