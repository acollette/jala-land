// A team's purse: the salary the land pays it in coins at each week's close, what its coins earn or lose with the
// team's own return, and what it buys with them (facts.json, `purse`). The coins are virtual: no money moves.
//
// The salary is `share` of the dollars by which the team beat its benchmark over the week (the week's excess return
// times the wallet's value at its start, both the judge's), counted above the team's best past mark: a week lost to
// the benchmark must be made up before anything is paid again. What the purse holds grows and shrinks with the team's
// weekly return, as a manager's own money in the fund he runs. The purse is worked out again from two records each
// time, never kept: the judge's weeks (verdicts.jsonl) and the launcher's journal of purchases (purse.jsonl, in its
// private folder). Pure.

import { periodsOf, instantIn, addDays, lifeOf, landDay, mondayOf, agentsOf, teamOf, newPetition } from '../../land/index.mjs';
import { notebook, tell } from './conversation.mjs';
import { BUY_FILE } from './desk-read.mjs';

const RECENT_KEPT = 8;
/** How many purchases one session may leave. */
export const BUYS_PER_SESSION = 3;
const iso = (ms) => new Date(ms).toISOString();
const cents = (x) => Math.round(x * 100) / 100;
export const coinsText = (x) => `${cents(x).toFixed(2)} coin${cents(x) === 1 ? '' : 's'}`;

/** The shop's item of that id, or undefined. */
export const itemOf = (facts, id) => facts.purse.shop.find((i) => i.id === id);

/** When the week of Monday `monday` closes: the close of the week's last judged day. */
export const weekCloseOf = (facts, monday) => instantIn(facts, addDays(monday, lifeOf(facts).weekEndsOn), facts.clock.dayClosesAt);

/**
 * A team's purse from the judge's lines (`verdicts`) and the journal's (`journal`), as the state holds it:
 * { coins, earned, grown, spent, shortUsd, lastPay, builds, boat, passes, recent }. `shortUsd` is how far, in dollars
 * of excess over the benchmark, the team is below its best mark: nothing is paid until it is made up. A week the
 * judge could not value (a figure unknown) pays nothing and moves nothing.
 */
export function purseOf(facts, { verdicts, journal, teamId }) {
  const { share, coinUsd } = facts.purse;
  const weeks = periodsOf(verdicts, teamId, 'week').filter((w) => w.return !== null && w.benchmark !== null && w.startUsd !== null).map((week) => ({ at: weekCloseOf(facts, week.date), week }));
  const lines = journal.filter((l) => l.team === teamId);
  const events = [...weeks, ...lines.map((line) => ({ at: Date.parse(line.time), line }))].sort((a, b) => a.at - b.at);
  let coins = 0, earned = 0, grown = 0, spent = 0, excess = 0, mark = 0, lastPay = null;
  for (const { week, line } of events) {
    if (line) { coins -= line.coins; spent += line.coins; continue; }
    const growth = coins * week.return;
    excess += (week.return - week.benchmark) * week.startUsd;
    const pay = (share * Math.max(0, excess - mark)) / coinUsd;
    mark = Math.max(mark, excess);
    coins += growth + pay; grown += growth; earned += pay;
    lastPay = { week: week.date, coins: cents(pay) };
  }
  const kept = lines.filter((l) => !l.refund), kindOf = (l) => itemOf(facts, l.item)?.kind;
  return {
    coins: cents(coins), earned: cents(earned), grown: cents(grown), spent: cents(spent), shortUsd: cents(mark - excess), lastPay,
    builds: kept.filter((l) => kindOf(l) === 'build').map((l) => l.item),
    boat: kept.findLast((l) => kindOf(l) === 'boat')?.item ?? null,
    passes: kept.filter((l) => kindOf(l) === 'weekend').map((l) => l.week),
    recent: lines.slice(-RECENT_KEPT).map((l) => ({ time: l.time, item: l.item, coins: l.coins, note: l.note })),
  };
}

/** The boat a team sails: the last it bought, or the one the facts give it. */
export const boatOf = (facts, teamId, purse) => (purse?.boat ? itemOf(facts, purse.boat).boat : teamOf(facts, teamId).boat);

/** Why a team may not buy `item` now, or null. `ctx` has the team's purse, its land `day`, the journal and the state. */
function refusal(facts, item, wanted, { state, teamId, purse, day, journal }) {
  if (!item) return `there is no "${wanted.item}" in the shop`;
  if (purse.coins + 1e-9 < item.price) return `${item.id} costs ${coinsText(item.price)} and the purse holds ${coinsText(purse.coins)}`;
  const team = state.teams[teamId];
  switch (item.kind) {
    case 'session': {
      const today = journal.filter((l) => l.team === teamId && l.item === item.id && l.day === day && !l.refund).length;
      if (today >= item.perDay) return `${item.id} may be bought ${item.perDay} time${item.perDay === 1 ? '' : 's'} a day`;
      return wanted.for && !agentsOf(facts, teamId).some((a) => a.id === wanted.for || a.role === wanted.for) ? `"for" names nobody of the team: ${wanted.for}` : null;
    }
    case 'petition': return wanted.note ? null : 'say in "note" what the Patron is asked for';
    case 'weekend':
      if (purse.passes.includes(mondayOf(day))) return 'this week\'s weekend off is bought already';
      return team.week.start === mondayOf(day) && team.week.verdict === 'positive' ? 'the week was positive: its weekend off is the team\'s already' : null;
    case 'build': return purse.builds.includes(item.id) ? 'the island has one already' : null;
    case 'boat': {
      const rank = (boat) => facts.purse.boats.indexOf(boat);
      return rank(item.boat) <= rank(boatOf(facts, teamId, purse)) ? 'the team\'s boat is as good already' : null;
    }
    default: return `${item.id} is of a kind the launcher does not sell`;
  }
}

/**
 * What a session (`spec`) left in desk/buy.json, `wanted` (desk-read.mjs parseBuys), bought at `now` where the purse
 * allows it, in the order written. A session bought waits in the launcher's notebook to start (boughtStep), a paid
 * petition waits for the Patron, the rest is owned at once. The agent is told what was bought and what was not at its
 * next session. Returns the journal's new lines; the team's purse in the state is brought up to date.
 */
export function buy(state, { facts, now, journal, verdicts }, spec, wanted) {
  const teamId = spec.team, day = landDay(facts, now), lines = [], said = [];
  const purseNow = () => purseOf(facts, { verdicts, journal: [...journal, ...lines], teamId });
  if (wanted === null) said.push(`${BUY_FILE} must be { "item": "<id>", "for": "<agent or role>", "note": "<text>" }, or a list of them.`);
  for (const [k, w] of (wanted ?? []).slice(0, BUYS_PER_SESSION).entries()) {
    const item = itemOf(facts, w.item), purse = purseNow(), why = refusal(facts, item, w, { state, teamId, purse, day, journal: [...journal, ...lines] });
    if (why) { said.push(`Not bought: ${w.item} (${why}).`); continue; }
    const line = { time: iso(now), day, team: teamId, agent: spec.agent, item: item.id, coins: item.price, note: w.note };
    if (item.kind === 'session') {
      const agent = agentsOf(facts, teamId).find((a) => a.id === w.for || a.role === w.for)?.id ?? spec.agent;
      ((notebook(state).bought ??= {})[teamId] ??= []).push({ id: `${line.time}#${k}`, item: item.id, agent, session: item.session, effort: item.effort ?? null });
    } else if (item.kind === 'petition') {
      line.petition = `${teamId}-buy-${now}-${k}`;
      state.petitions.push(newPetition(facts, { id: line.petition, team: teamId, kind: item.petition, text: `${w.note} (paid ${coinsText(item.price)})` }, now));
    } else if (item.kind === 'weekend') line.week = mondayOf(day);
    lines.push(line);
    said.push(`Bought: ${item.name}, for ${coinsText(item.price)}.`);
  }
  if ((wanted?.length ?? 0) > BUYS_PER_SESSION) said.push(`Only the first ${BUYS_PER_SESSION} purchases of a session are looked at.`);
  state.teams[teamId].purse = purseNow();
  tell(state, spec.agent, 'buy', `${said.join(' ')} The purse now holds ${coinsText(state.teams[teamId].purse.coins)}.`);
  return lines;
}

/** A paid petition the Patron refused gives its coins back, once. Returns the journal's new lines. */
export function refunds(state, journal, now) {
  const back = new Set(journal.filter((l) => l.refund).map((l) => l.petition));
  return journal
    .filter((l) => l.petition && !l.refund && !back.has(l.petition) && state.petitions.find((p) => p.id === l.petition)?.state === 'refused')
    .map((l) => ({ time: iso(now), day: l.day, team: l.team, agent: l.agent, item: l.item, coins: -l.coins, note: 'the Patron refused the petition: the coins came back', petition: l.petition, refund: true }));
}

/** The session a team bought that should start now, as a candidate of the tick ({ agent, kind, slot, bought }), or null. */
export function boughtStep(state, teamId) {
  const next = notebook(state).bought?.[teamId]?.[0];
  return next ? { agent: next.agent, kind: next.session, slot: `bought@${next.id}`, bought: { item: next.item, effort: next.effort } } : null;
}

/** A bought session has started: it leaves the queue. */
export const boughtTaken = (state, teamId) => notebook(state).bought[teamId].shift();

/** A team's weekend off is earned by a positive week, or bought. */
export const weekendEarned = (team) => team.week.verdict === 'positive' || Boolean(team.purse?.passes.includes(team.week.start));

/** What an agent is told of the purse in every session that works on the team's book. */
export function purseLine(purse) {
  if (!purse) return null;
  const pay = purse.lastPay ? ` The last week judged (of ${purse.lastPay.week}) paid ${coinsText(purse.lastPay.coins)}.` : ' No week has been judged for pay yet.';
  const short = purse.shortUsd > 0 ? ` The team is $${purse.shortUsd.toFixed(2)} of excess below its best mark: that is made up before anything is paid again.` : '';
  const n = (x) => cents(x).toFixed(2);
  return `Your team's purse holds ${coinsText(purse.coins)} (earned ${n(purse.earned)}, grown ${purse.grown < 0 ? '−' : '+'}${n(Math.abs(purse.grown))} with the team's return, spent ${n(purse.spent)}).${pay}${short}`;
}

/** How the salary is paid and what the shop sells, told at a work turn and at the close. */
export function shopLines(facts) {
  const { share, coinUsd, shop } = facts.purse;
  return [
    `The salary: at each week's close the team earns ${Math.round(share * 100)} % of the dollars by which it beat its benchmark that week (the excess return times the wallet's value at the week's start, as the judge has them), in coins of $${coinUsd}, above its best past mark. The purse grows and shrinks with the team's weekly return. Coins are not money: they are what the team earned, to spend in the shop.`,
    `To buy, leave ${BUY_FILE} as a list of { "item", "for" (for a session: an agent's id or role, you by default), "note" (why; for a petition, what the Patron is asked for) }, ${BUYS_PER_SESSION} at most; you are told the outcome at your next session. A bought session is beyond the day's allowance; a refused petition's coins come back. The shop, in coins: ${shop.map((i) => `${i.id} ${i.price}, ${i.name}${i.perDay ? ` (${i.perDay} a day)` : ''}`).join('; ')}.`,
  ];
}
