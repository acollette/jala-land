import test from 'node:test';
import assert from 'node:assert/strict';
import { facts } from './facts.for-tests.mjs';
import { pct, usd, coins, DASH, agentLabel, speakerLabel, standing, plaqueLines, sessionLine, liveSessions, LIVE_WINDOW_MS, workOf, tellsActivity, placeText, escapeHtml } from './format.js';
import { story } from './story.js';

const [first, second] = facts.agents, team = facts.teams.find((t) => t.id === first.team);

test('an unknown figure is a dash, never zero', () => {
  assert.equal(pct(null), DASH); assert.equal(pct(undefined), DASH); assert.equal(pct(NaN), DASH); assert.equal(usd(null), DASH);
  assert.equal(pct(0), '+0.000 %');
  assert.equal(pct(0.0042), '+0.42 %'); assert.equal(pct(-0.0123), '−1.23 %'); assert.equal(pct(0.00012), '+0.012 %');
  assert.equal(usd(203.409), '$203.41');
});

test('the plaque gives the judge\'s value, the day and the week against the benchmark, and the purse', () => {
  const unknown = { day: { return: null, benchmark: null, verdict: null }, week: { return: null, benchmark: null, verdict: null } };
  assert.deepEqual(plaqueLines(unknown, null).map((l) => l.text), [`value ${DASH}`, `day ${DASH}  ·  benchmark ${DASH}`, `week ${DASH}  ·  benchmark ${DASH}`, `purse ${DASH}`]);
  assert.equal(plaqueLines(unknown, { value: null }).at(0).text, `value ${DASH}`);
  assert.deepEqual(plaqueLines(unknown, null).map((l) => l.mark), ['plain', 'unknown', 'unknown', 'plain']);
  const known = { day: { return: 0.004, benchmark: 0.001, verdict: null }, week: { return: 0.01, benchmark: 0.02, verdict: 'positive' }, purse: { coins: 12.4 } };
  assert.equal(plaqueLines(known, { value: 200.5 }).at(0).text, 'value $200.50');
  assert.equal(plaqueLines(known, null).at(-1).text, 'purse 12.40 coins');
  assert.deepEqual([coins(1), coins(0), coins(null), coins(NaN)], ['1.00 coin', '0.00 coins', DASH, DASH]);
  assert.deepEqual(plaqueLines(known, null).map((l) => l.mark), ['plain', 'ahead', 'ahead', 'plain']); // a verdict, once given, rules
  assert.equal(standing({ return: 0.001, benchmark: 0.002, verdict: null }), 'behind');
});

test('an agent is called by its team and role until the state gives it a name', () => {
  const role = facts.roles[first.role].label;
  assert.equal(agentLabel({ ...first, name: null }), `${team.short} ${role}`);
  assert.equal(agentLabel({ ...first, name: 'Ada' }), 'Ada');
  assert.equal(speakerLabel(facts.patron.id, {}, facts.patron), facts.patron.name);
  assert.equal(speakerLabel(first.id, { [first.id]: { ...first, name: null } }, facts.patron), `${team.short} ${role}`);
});

test('a session is live when claude-ville lists it and saw it move lately; its line is its tool, else its last words', () => {
  const now = 1_000_000_000;
  const payload = { available: true, sessions: [{ sessionId: 'a', lastActivity: now - 5000, lastTool: 'Bash', lastToolInput: 'pnpm test' }, { sessionId: 'b', lastActivity: now - LIVE_WINDOW_MS - 1 }, { sessionId: 'c', lastActivity: now, sessionEndedAt: now }, { sessionId: 'd', lastMessage: 'Reading   the\nrate curve, slowly and with great care for every decimal.' }] };
  const live = liveSessions(payload, now);
  assert.deepEqual([...live.keys()], ['a', 'd']);
  assert.equal(liveSessions({ available: false }, now).size, 0);
  assert.equal(sessionLine(live.get('a')), 'Bash: pnpm test');
  assert.equal(sessionLine(live.get('d'), 20), 'Reading the rate cu…');
  assert.equal(sessionLine(null), null); assert.equal(sessionLine({ sessionId: 'x' }), null);
});

test('an agent at work is shown from the state\'s own activity when it is there and recent, and from claude-ville only otherwise', () => {
  const now = Date.parse('2026-12-01T09:10:00Z'), at = (ago) => new Date(now - ago).toISOString(), live = liveSessions({ available: true, sessions: [{ sessionId: 'abc', lastActivity: now, lastTool: 'Read', lastToolInput: 'plan.md' }] }, now);
  // The launcher says what the session is doing: its tool, or its words.
  assert.equal(sessionLine(workOf({ session: 'abc', activity: { tool: 'Bash', text: 'pnpm check', at: at(5000) } }, live, now)), 'Bash: pnpm check');
  assert.equal(sessionLine(workOf({ session: 'abc', activity: { tool: null, text: 'Reading the desk.', at: at(5000) } }, live, now)), 'Reading the desk.');
  const woken = workOf({ session: 'zzz', activity: { tool: null, text: null, at: at(0) } }, new Map(), now);
  assert.ok(woken && sessionLine(woken) === null); // live, with nothing to tell yet
  // An activity that is old, absent or null says nothing now: the session claude-ville observed is the fallback.
  for (const activity of [{ tool: 'Bash', text: 'pnpm check', at: at(LIVE_WINDOW_MS + 1) }, { tool: 'Bash', text: 'x', at: 'not a time' }, null, undefined]) {
    assert.equal(sessionLine(workOf({ session: 'abc', activity }, live, now)), 'Read: plan.md');
    assert.equal(workOf({ session: 'zzz', activity }, live, now), null);
    assert.equal(workOf({ session: null, activity }, live, now), null);
  }
  // A land whose writer follows the sessions says so by giving every agent an activity, even null.
  assert.equal(tellsActivity({ agents: { a: { activity: null }, b: { activity: null } } }), true);
  assert.equal(tellsActivity({ agents: { a: {}, b: {} } }), false);
  assert.equal(tellsActivity(null), false);
});

test('where an agent is, and what the land is doing, are said from the state', () => {
  const home = team.island, hub = facts.islands.find((i) => i.kind === 'tavern');
  const agents = { [first.id]: { ...first, name: null, where: { kind: 'at', island: home, spot: Object.keys(facts.islands.find((i) => i.id === home).spots)[0] } }, [second.id]: { ...second, name: null, where: { kind: 'travelling', from: { island: home, spot: 'x' }, to: { island: hub.id, spot: 'table' }, with: [first.id] } } };
  assert.match(placeText(agents[first.id].where, agents), /^at the .+, Lagoon Isle$/);
  assert.match(placeText(agents[second.id].where, agents), /^sailing from Lagoon Isle to the Tavern with /);
  const state = { clock: { timezone: 'Europe/Lisbon', dayClosesAt: '18:00' }, teams: { [team.id]: { name: team.name, island: home, status: 'paused' } }, agents, petitions: [{ state: 'waiting' }] };
  const told = story(state, Date.parse('2026-11-30T15:20:00Z'));
  assert.equal(told.label, 'Mon 15:20'); assert.equal(told.phase, 'working day');
  assert.equal(told.lines[0], 'Monday, 15:20 in Lisbon. The day closes at 18:00.');
  assert.match(told.lines[1], /is on Lagoon Isle.*is on the way to the Tavern \(paused\)\.$/);
  assert.equal(told.lines[2], '1 petition waits for the Patron.');
  assert.equal(escapeHtml('<b a="1">&\'</b>'), '&lt;b a=&quot;1&quot;&gt;&amp;&#39;&lt;/b&gt;');
});
