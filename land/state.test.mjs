import test from 'node:test';
import assert from 'node:assert/strict';
import { loadFacts, islandOf, islandsOfKind, spotFor, spotNames, longestSea } from './facts.mjs';
import { validateState, emptyLand, VIEW_SHAPE } from './state.mjs';

const facts = loadFacts(), PATRON = facts.patron.id, fresh = () => emptyLand(facts, Date.parse('2026-11-30T12:00:00Z'));
const broken = (change) => { const s = fresh(); change(s); return validateState(s, facts); };
const [agentId, otherId] = Object.keys(fresh().agents), [teamId] = Object.keys(fresh().teams);

test('the facts hold together: every team has its island, every agent its team, role and work spot', () => {
  assert.equal(islandsOfKind(facts, 'tavern').length, 1);
  assert.equal(islandOf(facts, islandsOfKind(facts, 'tavern')[0].id).spots[spotFor(islandsOfKind(facts, 'tavern')[0], 'table')].use, 'table');
  assert.equal(new Set(facts.islands.map((i) => i.id)).size, facts.islands.length);
  for (const i of facts.islands) { assert.ok(spotNames(i).length > 0, `${i.id} has no spot`); assert.ok(i.cx > i.r && i.cx < facts.sea.size - i.r && i.cy > i.r && i.cy < facts.sea.size - i.r, `${i.id} is off the sea`); }
  for (const t of facts.teams) {
    const home = islandOf(facts, t.island);
    assert.equal(home.kind, 'team');
    for (const use of ['programs', 'meeting', 'rest']) assert.equal(home.spots[spotFor(home, use)].use, use, `${t.id} has no ${use} spot`);
    assert.ok(home.things.some((thing) => thing.works), `${t.id}'s island shows no programs`);
  }
  for (const a of facts.agents) {
    const team = facts.teams.find((t) => t.id === a.team), home = islandOf(facts, team.island);
    assert.ok(facts.roles[a.role], `${a.id} has an unknown role`);
    assert.equal(home.spots[spotFor(home, 'work', a.role)].role, a.role, `${a.id} has no work spot`);
  }
  assert.ok(longestSea(facts) > 0);
  for (const kind of Object.keys(facts.orders)) for (const field of Object.values(facts.orders[kind])) assert.ok(['id', 'choice', 'team', 'teams', 'text'].includes(field.is));
});

test('the empty land is valid, invents nothing, and knows no figure', () => {
  const s = fresh();
  assert.deepEqual(validateState(s, facts), []);
  assert.equal(s.simulated, false);
  assert.deepEqual(Object.keys(s.teams), facts.teams.map((t) => t.id));
  assert.deepEqual(Object.keys(s.agents), facts.agents.map((a) => a.id));
  for (const t of Object.values(s.teams)) assert.deepEqual([t.day.return, t.day.verdict, t.week.benchmark, t.programs.running, t.view ?? null, t.allowance ?? null], [null, null, null, null, null, null]);
  for (const a of Object.values(s.agents)) { assert.equal(a.session, null); assert.equal(a.name, null); assert.equal(islandOf(facts, a.where.island).spots[a.where.spot].use, 'rest'); }
  assert.deepEqual(s.clock, { ...facts.clock, speed: 1, epoch: null });
});

test('what is not a state of the land is refused, with the reason', () => {
  assert.deepEqual(validateState(null, facts), ['the state is not an object']);
  assert.match(broken((s) => { s.agents[agentId].where.spot = 'the moon'; })[0], /where\.spot is not a spot of that island/);
  assert.match(broken((s) => { s.agents[agentId].where.island = 'atlantis'; })[0], /is not an island of the land/);
  assert.match(broken((s) => { s.agents[agentId].where = { kind: 'flying' }; })[0], /must be at or travelling/);
  assert.match(broken((s) => { s.agents[agentId].role = 'pirate'; })[0], /role must be one of/);
  assert.match(broken((s) => { s.agents[PATRON] = s.agents[agentId]; })[0], /names the Patron/);
  assert.match(broken((s) => { s.teams[teamId].status = 'asleep'; })[0], /status must be working or paused/);
  assert.match(broken((s) => { s.teams[teamId].day.verdict = 'maybe'; })[0], /verdict must be positive, negative or null/);
  assert.match(broken((s) => { s.teams[teamId].recaps.push({ day: '2026-11-30', did: 'x' }); })[0], /recaps\[0\]/);
  assert.match(broken((s) => { s.clock.dayClosesAt = '6pm'; })[0], /dayClosesAt must be HH:MM/);
  assert.match(broken((s) => { s.clock.timezone = 'Mars/Olympus'; })[0], /time zone/);
  assert.match(broken((s) => { s.tavern.table = ['nobody']; })[0], /tavern\.table/);
  assert.match(broken((s) => { s.petitions.push({ id: 'p-1', team: teamId, kind: 'contract', text: 'x', time: '2026-11-30T12:00:00Z', usableAt: null, state: 'waiting' }); })[0], /usableAt must be a time for a contract/);
  assert.match(broken((s) => { s.decrees.push({ id: 'd', team: 'nobody', text: 'x', time: '2026-11-30T12:00:00Z' }); })[0], /decrees\[0\]/);
  assert.match(broken((s) => { delete s.simulated; })[0], /simulated must be true or false/);
});

test('a crossing is valid when it names two places, its company, and arrives after it leaves', () => {
  const s = fresh(), hub = islandsOfKind(facts, 'tavern')[0], from = { ...s.agents[agentId].where };
  delete from.kind;
  const trip = { kind: 'travelling', from, to: { island: hub.id, spot: spotFor(hub, 'table') }, with: [otherId], departedAt: '2026-11-30T18:00:00Z', arrivesAt: '2026-11-30T19:40:00Z' };
  s.agents[agentId].where = trip; s.tavern.table = [otherId, PATRON]; s.tavern.conversation = [{ who: PATRON, text: 'Welcome.', time: '2026-11-30T19:00:00Z' }];
  assert.deepEqual(validateState(s, facts), []);
  assert.match(broken((b) => { b.agents[agentId].where = { ...trip, arrivesAt: trip.departedAt }; })[0], /must arrive after it departs/);
  assert.match(broken((b) => { b.agents[agentId].where = { ...trip, with: [agentId] }; })[0], /with must list other agents/);
  assert.match(broken((b) => { b.agents[agentId].where = { ...trip, to: { island: hub.id, spot: 'cellar' } }; })[0], /where\.to\.spot/);
});

test('what the launcher adds is checked too: an agent\'s activity, a team\'s note, view and allowance, a back-off, a petition for a platform', () => {
  const ok = fresh(), view = { updatedAt: '2026-11-30T11:00:00.000Z', summary: 'In range.', positions: [{ chain: 'base', protocol: 'uniswap-v3', what: 'WETH/USDC', note: '' }], watching: ['the funding rate'] };
  ok.teams[teamId].view = view;
  ok.teams[teamId].allowance = { day: '2026-11-30', spentUsd: 2.5, capUsd: 15 };
  ok.agents[agentId].activity = { tool: 'Bash', text: 'pnpm check', at: '2026-11-30T12:00:00Z' };
  ok.agents[otherId].activity = null;
  ok.teams[teamId].note = 'the close was not started: nothing is left of today\'s allowance';
  ok.backoff = { until: '2026-11-30T13:00:00Z', reason: 'rate limit' };
  ok.launcher = { talk: null };
  ok.petitions.push({ id: 'p-9', team: teamId, kind: 'platform', text: 'an account', time: '2026-11-30T12:00:00Z', usableAt: null, state: 'waiting' });
  assert.deepEqual(validateState(ok, facts), []);
  assert.match(broken((s) => { s.agents[agentId].activity = { tool: 'Bash', text: 3, at: 'x' }; })[0], /activity must be null or \{ tool, text, at \}/);
  assert.match(broken((s) => { s.teams[teamId].note = 4; })[0], /note must be a text or null/);
  for (const bad of [{ ...view, updatedAt: 'today' }, { ...view, summary: 'x'.repeat(VIEW_SHAPE.summary + 1) }, { ...view, watching: Array(VIEW_SHAPE.watching + 1).fill('x') }, { ...view, positions: [{ chain: 'base' }] }, { ...view, positions: undefined }]) {
    assert.match(broken((s) => { s.teams[teamId].view = bad; })[0], /view must be null or/);
  }
  assert.match(broken((s) => { s.teams[teamId].allowance = { day: 'today', spentUsd: 1, capUsd: 15 }; })[0], /allowance must be null or \{ day, spentUsd, capUsd \}/);
});

test('a team\'s purse is checked: its coins, the last pay, what it owns and its last purchases', () => {
  const purse = { coins: 12.4, earned: 15, grown: 0.4, spent: 3, lastPay: { week: '2026-12-07', coins: 4.2 }, builds: ['fountain'], boat: null, passes: ['2026-12-07'], recent: [{ time: '2026-12-08T10:00:00Z', item: 'session', coins: 5, note: 'a second look at the pool' }] };
  const ok = fresh();
  ok.teams[teamId].purse = purse;
  assert.deepEqual(validateState(ok, facts), []);
  for (const bad of [{ ...purse, coins: null }, { ...purse, lastPay: { week: 'last week', coins: 1 } }, { ...purse, builds: [3] }, { ...purse, passes: ['soon'] }, { ...purse, recent: [{ item: 'session' }] }]) {
    assert.match(broken((s) => { s.teams[teamId].purse = bad; })[0], /purse must be null or/);
  }
  assert.match(broken((s) => { s.backoff = { until: 'soon' }; })[0], /backoff must be null or \{ until, reason \}/);
  assert.match(broken((s) => { s.petitions.push({ id: 'p-1', team: teamId, kind: 'wish', text: 'x', time: '2026-11-30T12:00:00Z', state: 'waiting' }); })[0], /kind must be one of: contract, rpc, funds, platform, other/);
});
