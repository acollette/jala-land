import test from 'node:test';
import assert from 'node:assert/strict';
import { instantOf, agentsOf, islandOf } from '../../land/index.mjs';
import { makeConfig } from './config.mjs';
import { landAtStart } from './land-start.mjs';
import { noticeOf } from './conversation.mjs';
import { purseOf, buy, refunds, boughtStep, boughtTaken, weekendEarned, weekCloseOf, boatOf, purseLine, itemOf, BUYS_PER_SESSION } from './purse.mjs';
import { testFacts } from './testing.mjs';

const facts = testFacts(), [team, other] = facts.teams.map((t) => t.id), tz = facts.clock.timezone;
const [quant, manager] = agentsOf(facts, team).map((a) => a.id);
const week = (date, ret, bench, startUsd, more = {}) => ({ team, week: date, return: ret, benchmark: bench, verdict: ret > bench ? 'positive' : 'negative', startUsd, ...more });
const spent = (time, item, coins, more = {}) => ({ time, day: time.slice(0, 10), team, agent: quant, item, coins, note: '', ...more });
const purse = (verdicts, journal = []) => purseOf(facts, { verdicts, journal, teamId: team });

test('a week closes at the close of its last judged day', () => {
  assert.equal(weekCloseOf(facts, '2026-12-07'), instantOf('2026-12-11', 18, 0, tz)); // weekEndsOn 4: the Friday
});

test('the salary is a share of the dollars above the benchmark, paid only above the best past mark', () => {
  // Beat by 1.5 % on $100: $1.50 of excess, 20 % of it is $0.30, 30 coins of $0.01.
  assert.deepEqual([purse([week('2026-11-30', 0.02, 0.005, 100)]).coins, purse([week('2026-11-30', 0.02, 0.005, 100)]).lastPay], [30, { week: '2026-11-30', coins: 30 }]);
  // Then a week $1.00 behind, then one $1.50 ahead: only the $0.50 above the mark is paid. The coins held move with the return.
  const p = purse([week('2026-11-30', 0.02, 0.005, 100), week('2026-12-07', -0.01, 0, 100), week('2026-12-14', 0.015, 0, 100)]);
  assert.equal(p.earned, 40);
  assert.equal(p.grown, Math.round((30 * -0.01 + 29.7 * 0.015) * 100) / 100);
  assert.equal(p.coins, Math.round(((30 * 0.99) * 1.015 + 10) * 100) / 100);
  assert.equal(p.shortUsd, 0);
  assert.equal(purse([week('2026-11-30', 0.02, 0.005, 100), week('2026-12-07', -0.01, 0, 100)]).shortUsd, 1);
  // A week the judge could not value pays nothing and moves nothing; another team's weeks are not this one's.
  assert.equal(purse([week('2026-11-30', 0.02, 0.005, null), { ...week('2026-11-30', 0.5, 0, 100), team: other }]).coins, 0);
  // The last line of a week holds.
  assert.equal(purse([week('2026-11-30', 0.02, 0.005, 100), week('2026-11-30', 0.01, 0.005, 100)]).earned, 10);
});

test('what was spent comes off when it was spent, before the weeks that follow grow the rest', () => {
  const verdicts = [week('2026-11-30', 0.02, 0.005, 100), week('2026-12-07', 0.1, 0.1, 100)];
  // 30 coins; 5 spent on the 7th; the week to the 11th grows the 25 left by 10 %; 20 spent on the 12th.
  const p = purse(verdicts, [spent('2026-12-07T10:00:00.000Z', 'session', 5), spent('2026-12-12T10:00:00.000Z', 'stall', 20)]);
  assert.deepEqual([p.spent, p.grown, p.coins], [25, 2.5, 7.5]);
  assert.deepEqual([p.builds, p.boat, p.passes, p.recent.map((r) => r.item)], [['stall'], null, [], ['session', 'stall']]);
  // A refund gives the coins back and owns nothing.
  const back = purse(verdicts, [spent('2026-12-08T10:00:00.000Z', 'data', 25, { petition: 'x' }), spent('2026-12-09T10:00:00.000Z', 'data', -25, { petition: 'x', refund: true })]);
  assert.deepEqual([back.spent, back.coins], [0, 33]);
});

/** A land a few days into the week of 2026-12-07, the team holding `coins` from the week before. */
function world(coins = 100) {
  const now = instantOf('2026-12-08', 10, 0, tz), state = landAtStart(null, facts, now, false).state;
  const verdicts = [week('2026-11-30', 0.005 + coins / 2000, 0.005, 100)];
  state.teams[team].week = { start: '2026-12-07', return: null, benchmark: null, verdict: null };
  return { state, now, verdicts, journal: [], spec: { team, agent: quant } };
}
const shop = (w, wanted) => { const lines = buy(w.state, { facts, now: w.now, journal: w.journal, verdicts: w.verdicts }, w.spec, wanted); w.journal.push(...lines); return lines; };

test('a purchase is bought where the purse allows it, and the agent is told', () => {
  const w = world(100);
  assert.equal(purse(w.verdicts).coins, 100);
  const lines = shop(w, [{ item: 'session', for: 'asset-manager', note: 'a second look' }, { item: 'research', for: null, note: '' }]);
  assert.deepEqual(lines.map((l) => [l.item, l.coins, l.agent, l.day]), [['session', 5, quant, '2026-12-08'], ['research', 15, quant, '2026-12-08']]);
  assert.equal(w.state.teams[team].purse.coins, 80);
  assert.match(noticeOf(w.state, quant), /^Bought: an extra work session, for 5\.00 coins\. Bought: .+, for 15\.00 coins\. The purse now holds 80\.00 coins\.$/);
  // The sessions wait in turn, for whom they were bought, at the effort they were bought with.
  assert.deepEqual(boughtStep(w.state, team), { agent: manager, kind: 'work', slot: `bought@${lines[0].time}#0`, bought: { item: 'session', effort: null } });
  boughtTaken(w.state, team);
  assert.deepEqual(boughtStep(w.state, team), { agent: quant, kind: 'research', slot: `bought@${lines[1].time}#1`, bought: { item: 'research', effort: null } });
  boughtTaken(w.state, team);
  assert.equal(boughtStep(w.state, team), null);
  shop(w, [{ item: 'deep-session', for: null, note: '' }]);
  assert.equal(boughtStep(w.state, team).bought.effort, 'high');
});

test('a paid petition goes to the Patron; refused, its coins come back once', () => {
  const w = world(100), [line] = shop(w, [{ item: 'data', for: null, note: 'a keyed Base RPC' }]);
  const petition = w.state.petitions.find((p) => p.id === line.petition);
  assert.deepEqual([petition.kind, petition.text, petition.state], ['rpc', 'a keyed Base RPC (paid 25.00 coins)', 'waiting']);
  assert.deepEqual(refunds(w.state, w.journal, w.now), []);
  petition.state = 'refused';
  const back = refunds(w.state, w.journal, w.now);
  assert.deepEqual(back.map((l) => [l.coins, l.refund, l.petition]), [[-25, true, line.petition]]);
  assert.deepEqual(refunds(w.state, [...w.journal, ...back], w.now), []);
  assert.equal(purse(w.verdicts, [...w.journal, ...back]).coins, 100);
});

test('a weekend, a building and a boat are owned at once', () => {
  const w = world(200);
  shop(w, [{ item: 'weekend', for: null, note: '' }, { item: 'library', for: null, note: '' }, { item: 'cutter', for: null, note: '' }]);
  const p = w.state.teams[team].purse;
  assert.deepEqual([p.passes, p.builds, p.boat, p.coins], [['2026-12-07'], ['library'], 'cutter', 80]);
  assert.equal(boatOf(facts, team, p), 'cutter');
  assert.equal(boatOf(facts, team, null), facts.teams[0].boat);
  assert.equal(weekendEarned(w.state.teams[team]), true);
  assert.equal(weekendEarned({ week: { start: '2026-12-14', verdict: null }, purse: p }), false);
  assert.equal(weekendEarned({ week: { start: '2026-12-14', verdict: 'positive' } }), true);
});

test('what cannot be bought is not, and the agent is told why', () => {
  const refused = (coins, wanted, before = []) => {
    const w = world(coins);
    for (const b of before) shop(w, [b]);
    noticeOf(w.state, quant);
    assert.deepEqual(shop(w, [wanted]), [], wanted.item);
    return noticeOf(w.state, quant);
  };
  const b = (item, more = {}) => ({ item, for: null, note: '', ...more });
  assert.match(refused(100, b('palace')), /Not bought: palace \(there is no "palace" in the shop\)/);
  assert.match(refused(4, b('session')), /session costs 5\.00 coins and the purse holds 4\.00 coins/);
  assert.match(refused(100, b('session'), [b('session'), b('session')]), /session may be bought 2 times a day/);
  assert.match(refused(100, b('session', { for: 'the cook' })), /"for" names nobody of the team: the cook/);
  assert.match(refused(100, b('data')), /say in "note" what the Patron is asked for/);
  assert.match(refused(100, b('weekend'), [b('weekend')]), /this week's weekend off is bought already/);
  assert.match(refused(100, b('fountain'), [b('fountain')]), /the island has one already/);
  assert.match(refused(200, b('cutter'), [b('brigantine')]), /the team's boat is as good already/);
  const w = world(100);
  w.state.teams[team].week.verdict = 'positive';
  assert.deepEqual(shop(w, [b('weekend')]), []);
  assert.match(noticeOf(w.state, quant), /the week was positive: its weekend off is the team's already/);
});

test('a file that is not a purchase, and more than a session may leave, are said', () => {
  const w = world(100);
  shop(w, null);
  assert.match(noticeOf(w.state, quant), /desk\/buy\.json must be \{ "item": "<id>", "for": "<agent or role>", "note": "<text>" \}, or a list of them\./);
  const many = Array.from({ length: BUYS_PER_SESSION + 1 }, () => ({ item: 'stall', for: null, note: '' }));
  shop(w, many);
  assert.match(noticeOf(w.state, quant), new RegExp(`Only the first ${BUYS_PER_SESSION} purchases of a session are looked at\\.`));
});

test('the purse in words: what it holds, the last pay, and how far below its mark the team is', () => {
  assert.equal(purseLine(null), null);
  assert.equal(purseLine(purse([])), 'Your team\'s purse holds 0.00 coins (earned 0.00, grown +0.00 with the team\'s return, spent 0.00). No week has been judged for pay yet.');
  assert.equal(purseLine(purse([week('2026-11-30', -0.01, 0, 100)])), 'Your team\'s purse holds 0.00 coins (earned 0.00, grown +0.00 with the team\'s return, spent 0.00). The last week judged (of 2026-11-30) paid 0.00 coins. The team is $1.00 of excess below its best mark: that is made up before anything is paid again.');
});

test('the shop in the facts holds together: known kinds, sessions the launcher runs, boats it knows, room for every building', () => {
  const config = makeConfig(), kinds = ['session', 'petition', 'weekend', 'build', 'boat'], ids = facts.purse.shop.map((i) => i.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const i of facts.purse.shop) {
    assert.ok(kinds.includes(i.kind) && Number.isFinite(i.price) && i.price > 0 && typeof i.name === 'string', i.id);
    if (i.kind === 'session') assert.ok(config.sessions[i.session] && Number.isInteger(i.perDay) && (i.effort === undefined || config.efforts.includes(i.effort)), i.id);
    if (i.kind === 'petition') assert.ok(['rpc', 'funds', 'platform', 'other'].includes(i.petition), i.id);
    if (i.kind === 'boat') assert.ok(facts.purse.boats.includes(i.boat), i.id);
    if (i.kind === 'build') assert.ok(/^(buildings|props)\//.test(i.img) && Number.isInteger(i.plot), i.id);
  }
  // Every team island has a plot for every building, each its own.
  const plots = facts.purse.shop.filter((i) => i.kind === 'build').map((i) => i.plot);
  assert.equal(new Set(plots).size, plots.length);
  for (const t of facts.teams) {
    assert.ok(facts.purse.boats.includes(t.boat), t.id);
    assert.ok(plots.every((k) => Array.isArray(islandOf(facts, t.island).plots?.[k])), t.id);
  }
  assert.equal(itemOf(facts, 'nothing'), undefined);
});
