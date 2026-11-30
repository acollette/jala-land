// The simulator: the land's life before real agents exist. It owns state.json while it runs and plays the days on a
// fast clock: the working day, the 18:00 verdict, the tavern night for the teams with a positive day and night work
// for the others, the sail back at dawn, and a weekend off after a positive week. It carries out the king's orders
// from orders.jsonl as the launcher will. Every figure, recap, line of conversation, petition and postcard it writes
// is invented and marked `simulated: true`, and so is the state as a whole.
//
//   node land/sim.mjs [--day-seconds 240] [--start mon-15:00] [--seed 1] [--force]
//   node world/server.mjs --sim [the same options]
//
// The core (createSimLand, advance, applyOrder) is pure: a state in, the same state changed, no clock and no disk.

import { readFile, copyFile, rename, stat, open } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { landTime, zoned, instantOf, addDays, parseClose } from '../world/src/clock.js';
import { crossingSeconds, defaultSpot, island } from '../world/src/geo.js';
import { emptyLand, writeState, STATE_PATH, ORDERS_PATH, BACKUP_PATH } from './state.mjs';
import { validateOrder } from './orders.mjs';

const MIN = 60000, HOUR = 3600000, DAY = 86400000;
const iso = (ms) => new Date(ms).toISOString();

// ---------------------------------------------------------------- invented words

const WORK = { amm: { quant: 'watchtower', 'asset-manager': 'harbour house', programs: 'mill' }, lend: { quant: "oracle's gate", 'asset-manager': 'counting house', programs: 'mine' } };
// A weekend off without a sailing trip: where each agent goes on Saturday, then on Sunday.
const LEISURE = { 'amm-quant': ['light', 'tavern'], 'amm-manager': ['scrolls', 'meadow'], 'lend-quant': ['meadow', 'tavern'], 'lend-manager': ['market', 'light'] };
// The first week is scripted so that every scene is seen (Monday as the draft drew it: the AMM team at the tavern,
// the lending team at work; both weeks positive): one mark per weekday, Monday first. After it, the seed decides.
const FIRST_WEEK = { amm: '+-++++-', lend: '-++-+-+' };

const RECAPS = {
  amm: {
    did: ['Moved the range on the stable pair two ticks up and collected fees twice.', 'Rebalanced the volatile pool after the morning move; one hedge on Hyperliquid.', 'Kept the ranges; closed the thin pool where fees no longer paid the gas.', 'Widened the range before the data release and narrowed it after.'],
    discussed: ['Whether the fill model overstates flow at the 5 bps tier.', 'How much of the day came from fees and how much from the hedge.', 'A second pool on Base with deeper stable liquidity.', 'Gas spent on rebalancing against the fees it protects.'],
    plan: ['Refit the model on this week\'s swaps and try a slower rebalance.', 'Test the wider range on a tenth of the funds.', 'Keep the hedge smaller overnight.', 'Ask the king for the new router if the numbers hold.'],
  },
  lend: {
    did: ['Moved a third of the USDC from Aave to the better market at noon.', 'Stayed in Aave: no market paid enough over it for the risk.', 'Split the funds across two markets and watched utilisation hourly.', 'Withdrew from the market whose rate fell under Aave after a large deposit.'],
    discussed: ['Whether the extra yield survives the gas of moving twice a day.', 'How fast utilisation falls after a large deposit.', 'A cap per market so that one exit never costs a day.', 'Reading the rate curve ahead instead of the current rate.'],
    plan: ['Move only when the gap pays the gas within a day.', 'Model the rate after our own deposit before moving.', 'Keep a fifth in Aave as the floor.', 'Propose the new market to the king with its audit.'],
  },
};
const LINES = {
  'amm-quant': ['Our fill model was off by a tick on the volatile pair; I am refitting it.', 'Fees per dollar were best in the first hour after the close of New York.', 'I would rather hold a wide range than chase every move with gas.', 'The 5 bps tier took more flow than the model said. Twice now.', 'If I could read your rate curves I could time our stable deposits better.'],
  'amm-manager': ['I closed the thin pool. It was costing more gas than it earned.', 'The hedge paid for the day, not the fees. That worries me a little.', 'We beat holding by a hair; I will take a hair every day.', 'I want one more pool, not five. Each one is a thing to watch.', 'What do you do with idle USDC between two positions?'],
  'lend-quant': ['Utilisation fell a full point after our own deposit. We are large for that market.', 'Aave is a dull benchmark and a hard one. It never makes a mistake.', 'I now model the rate after we move, not before.', 'Half of our edge is knowing when not to move.', 'Your idle USDC could sit in our market overnight. I have the numbers.'],
  'lend-manager': ['Two moves a day is one too many at today\'s gas.', 'I keep a fifth in Aave. It lets me sleep, if I slept.', 'The new market pays more because fewer people trust it yet.', 'We missed the benchmark by two thousandths of a percent. It still counts as a miss.', 'Show me the audit and I will take it to the king.'],
};
const OPENERS = ['To the table: {topic}.', 'First round on the day\'s winners. The matter: {topic}.', 'Sit down, sit down. So: {topic}.'];
const TOPICS = ['what worked today and why', 'gas, and when a move pays for itself', 'what we would do with twice the funds', 'one thing each of us got wrong this week'];
const REPLIES = ['Understood, Your Majesty. We will have numbers on that by the next close.', 'A fair point, Sire. I would rather disagree with data than without.', 'With respect, Your Majesty, I am not sure yet. Give us a day.', 'Noted, Sire. It changes what I planned for tomorrow.'];
const POSTCARDS = {
  scrolls: 'Read an old treatise on tides for an hour. Nobody asked me for a number. I may come back.',
  light: 'From the rock the whole sea is one chart. Our island looks small and well kept.',
  meadow: 'Lay in the grass under the mill and counted nothing at all.',
  market: 'Walked between the stalls and priced everything in my head anyway. Bought nothing.',
  reef: 'We reached the wreck at noon. Whoever sank here was overleveraged.',
};
const PETITIONS = [
  { team: 'amm', kind: 'contract', text: 'Allow the Slipstream router on Base: deeper stable pools for the range strategy.' },
  { team: 'lend', kind: 'rpc', text: 'A dedicated Base RPC: the public endpoint drops one call in twenty at the close.' },
  { team: 'lend', kind: 'contract', text: 'Allow the USDC market on Morpho Blue: about one point over Aave for the same collateral.' },
  { team: 'amm', kind: 'funds', text: 'Fifty dollars more: the smallest position on the new pool is above our free balance.' },
  { team: 'amm', kind: 'rpc', text: 'An archive RPC for a week, to refit the fill model on old swaps.' },
  { team: 'lend', kind: 'funds', text: 'A hundred dollars more, to hold two markets without starving either.' },
];

// ---------------------------------------------------------------- chance

/** A number in [0,1) from the state's own generator (mulberry32), so that the same seed plays the same land. */
function rand(state) {
  let t = (state.sim.rng = (state.sim.rng + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const between = (state, lo, hi) => lo + (hi - lo) * rand(state);
const pick = (state, list) => list[Math.floor(rand(state) * list.length)];

/** Invent a day for a team: its return and its benchmark's, positive or not. */
function drawDay(state, teamId, weekday) {
  const scripted = state.sim.firstWeek, positive = scripted ? FIRST_WEEK[teamId][weekday] === '+' : rand(state) < 0.6;
  if (teamId === 'lend') {
    // Plain Aave USDC: about 4.5 % a year, a little over a hundredth of a percent a day.
    const benchmark = between(state, 0.00011, 0.00014);
    const margin = positive ? between(state, 0.00003, 0.00008) : -between(state, 0.000005, scripted ? 0.00002 : 0.00006);
    return { return: benchmark + margin, benchmark };
  }
  // Holding what the wallet held: it moves with the market.
  const benchmark = between(state, -0.006, 0.006);
  const margin = positive ? between(state, 0.001, 0.0045) : -between(state, 0.0002, scripted ? 0.0006 : 0.0035);
  return { return: benchmark + margin, benchmark };
}

// ---------------------------------------------------------------- the land at the start

const WEEKDAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
/** "fri-17:30" as the land's time in the week of `realNow`. */
export function parseStart(text, realNow, tz = 'Europe/Lisbon') {
  const m = /^(mon|tue|wed|thu|fri|sat|sun)-(\d{1,2}):(\d{2})$/i.exec(String(text));
  if (!m) throw new Error(`--start must look like mon-15:00, not "${text}"`);
  const z = zoned(realNow, tz), monday = addDays(z.date, -z.weekday);
  return instantOf(addDays(monday, WEEKDAY_KEYS.indexOf(m[1].toLowerCase())), Number(m[2]), Number(m[3]), tz);
}

/** The date of the land's day an instant belongs to: a day runs from one close to the next and bears the date of its close. */
function dayOf(ms, clock) {
  const z = zoned(ms, clock.timezone);
  return z.hours >= parseClose(clock) ? addDays(z.date, 1) : z.date;
}
const weekdayOf = (date) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
const mondayOf = (date) => addDays(date, -weekdayOf(date));
const closeOf = (date, clock) => { const [h, m] = clock.dayClosesAt.split(':').map(Number); return instantOf(date, h, m, clock.timezone); };
const compound = (days, key) => days.reduce((acc, d) => acc * (1 + d[key]), 1) - 1;

/**
 * A simulated land starting at the land's time `landStart`, running `speed` times faster than the real clock from
 * the real instant `realNow`. The days of the week already past are invented with it.
 */
export function createSimLand({ realNow, landStart, speed = 360, seed = 1 }) {
  const state = emptyLand(realNow);
  state.simulated = true;
  state.clock.speed = speed;
  state.clock.epoch = { real: iso(realNow), land: iso(landStart) };
  state.sim = { seed, rng: seed >>> 0, cursor: Math.floor(landStart / MIN) * MIN, firstWeek: true, teams: {}, trip: null, talk: { open: false, king: false, fresh: false, said: 0, bound: 0, nextAt: 0, turn: 0, reply: false, used: {} }, petitions: 0 };
  const clock = state.clock, today = dayOf(landStart, clock), monday = mondayOf(today);
  const z = zoned(landStart, clock.timezone), close = parseClose(clock);
  for (const [id, team] of Object.entries(state.teams)) {
    const st = (state.sim.teams[id] = { night: 'work', leave: false, summoned: false, closed: [], target: null, startValue: 200 });
    team.programs.running = true;
    team.simulated = true;
    // The closed days of this week, then the day in progress.
    for (let date = monday; date < today; date = addDays(date, 1)) {
      const day = { date, ...drawDay(state, id, weekdayOf(date)) };
      st.closed.push(day);
      st.startValue *= 1 + day.return;
      team.recaps.push(recap(state, id, date, day.return > day.benchmark));
    }
    st.target = drawDay(state, id, weekdayOf(today));
    team.day = { date: today, return: null, benchmark: null, verdict: null };
    team.week = { start: monday, return: null, benchmark: null, verdict: null };
    team.value = st.startValue;
    const weekDays = st.closed.filter((d) => weekdayOf(d.date) < 5), last = st.closed[st.closed.length - 1];
    if (weekDays.length) { team.week.return = compound(weekDays, 'return'); team.week.benchmark = compound(weekDays, 'benchmark'); }
    if (weekdayOf(today) >= 5) team.week.verdict = team.week.return > team.week.benchmark ? 'positive' : 'negative';
    if (last && (z.hours >= close || z.hours < 7)) {
      // Started between a close and the morning: the closed day stands on the plaque, and its night is being spent.
      const positive = last.return > last.benchmark;
      team.day = { ...last, verdict: positive ? 'positive' : 'negative' };
      if (z.hours >= close || z.hours < 5.5) st.night = positive ? 'tavern' : 'work';
    } else value(state, id, landStart);
  }
  // Everyone starts where the hour puts them, with no crossing to make first.
  for (const [id, agent] of Object.entries(state.agents)) agent.where = { kind: 'at', ...(desired(state, id, z) ?? workPlace(agent, z)) };
  petition(state, landStart - 3 * HOUR, PETITIONS[0]);
  petition(state, landStart - HOUR, PETITIONS[1]);
  talk(state, state.sim.cursor);
  return state;
}

function recap(state, teamId, date, positive) {
  const r = RECAPS[teamId];
  return { day: date, did: `${pick(state, r.did)} ${positive ? 'Ahead of the benchmark.' : 'Behind the benchmark.'}`, discussed: pick(state, r.discussed), plan: pick(state, r.plan), simulated: true };
}
function petition(state, t, { team, kind, text }) {
  state.petitions.push({ id: `p-${++state.sim.petitions}`, team, kind, text, time: iso(t), usableAt: kind === 'contract' ? iso(t + DAY) : null, state: 'waiting', simulated: true });
}

// ---------------------------------------------------------------- the judge

/** The judge's hourly valuation: the day so far, on its way to what the day will be. */
function value(state, teamId, t) {
  const team = state.teams[teamId], st = state.sim.teams[teamId], clock = state.clock;
  if (team.day.verdict !== null) return; // the closed day stands until the morning
  const closes = closeOf(team.day.date, clock), share = Math.min(1, Math.max(0, 1 - (closes - t) / DAY));
  const jitter = (x) => x * share + (rand(state) - 0.5) * Math.abs(x) * 0.5 * (1 - share);
  team.day.return = jitter(st.target.return);
  team.day.benchmark = teamId === 'lend' ? st.target.benchmark * share : jitter(st.target.benchmark);
  team.value = st.startValue * (1 + team.day.return);
  if (weekdayOf(team.day.date) < 5) {
    const week = st.closed.filter((d) => d.date >= team.week.start);
    team.week.return = (1 + compound(week, 'return')) * (1 + team.day.return) - 1;
    team.week.benchmark = (1 + compound(week, 'benchmark')) * (1 + team.day.benchmark) - 1;
  }
}

/** 18:00: the verdict, the recap, and what the team does with its night. On Friday, the week's verdict as well. */
function closeDay(state, t) {
  for (const [id, team] of Object.entries(state.teams)) {
    const st = state.sim.teams[id], date = team.day.date, weekday = weekdayOf(date);
    const day = { date, return: st.target.return, benchmark: st.target.benchmark };
    const positive = day.return > day.benchmark;
    team.day = { ...day, verdict: positive ? 'positive' : 'negative' };
    st.closed.push(day);
    if (st.closed.length > 14) st.closed.shift();
    st.startValue *= 1 + day.return;
    team.value = st.startValue;
    team.recaps.push(recap(state, id, date, positive));
    if (team.recaps.length > 30) team.recaps.shift();
    if (weekday < 5) {
      const week = st.closed.filter((d) => d.date >= team.week.start);
      team.week.return = compound(week, 'return');
      team.week.benchmark = compound(week, 'benchmark');
      if (weekday === 4) team.week.verdict = team.week.return > team.week.benchmark ? 'positive' : 'negative';
    }
    st.night = positive ? 'tavern' : 'work';
    st.target = drawDay(state, id, (weekday + 1) % 7);
  }
  const waiting = state.petitions.filter((p) => p.state === 'waiting').length;
  if (waiting < 3 && rand(state) < 0.4) petition(state, t, PETITIONS[(state.sim.petitions) % PETITIONS.length]);
}

/** 07:00: the day in progress takes the plaque, with no figure until the judge's next valuation. */
function morning(state, t, z) {
  for (const team of Object.values(state.teams)) {
    team.day = { date: z.date, return: null, benchmark: null, verdict: null };
    if (z.weekday === 0) team.week = { start: z.date, return: null, benchmark: null, verdict: null };
  }
  if (z.weekday === 0) state.sim.firstWeek = false;
}

// ---------------------------------------------------------------- where everyone should be

const working = (state, teamId) => state.teams[teamId].status === 'working';
const atPlace = (a, islandId) => a.where.kind === 'at' && a.where.island === islandId;

function workPlace(agent, z) {
  const hm = z.hour * 60 + z.minute, spots = WORK[agent.team];
  // A visit to the programs before noon, and the two meet at the treasury stone in the afternoon.
  if (agent.role === 'asset-manager' && hm >= 11 * 60 && hm < 12 * 60) return { island: agent.team, spot: spots.programs };
  if (hm >= 14 * 60 && hm < 15 * 60) return { island: agent.team, spot: 'treasury' };
  return { island: agent.team, spot: spots[agent.role] };
}

/** Where an agent should be now, or null if it stays where it is (a paused team's agents stop). */
function desired(state, id, z) {
  const agent = state.agents[id], st = state.sim.teams[agent.team], table = { island: 'tavern', spot: 'table' };
  if (!working(state, agent.team)) return null;
  if (st.summoned) return table;
  if (st.leave) {
    const trip = state.sim.trip;
    if (trip?.members.includes(id)) {
      if (trip.stage === 'gather' || trip.stage === 'back') return table;
      if (trip.stage === 'out' || trip.stage === 'there') return { island: 'reef', spot: 'wreck' };
      return workPlace(agent, z);
    }
    const [saturday, sunday] = LEISURE[id] ?? ['tavern', 'tavern'];
    const to = z.weekday === 6 && z.hour >= 9 ? sunday : saturday;
    return { island: to, spot: defaultSpot(to) };
  }
  if (st.night === 'tavern') return table;
  return workPlace(agent, z);
}

/** The weekend off: who leaves on Saturday morning, the stages of the sailing trip, the return on Sunday. */
function weekend(state, z) {
  const sim = state.sim, hm = z.hour * 60 + z.minute;
  if (z.weekday === 5 && hm === 8 * 60) {
    const off = Object.keys(state.teams).filter((id) => state.teams[id].week.verdict === 'positive' && working(state, id));
    for (const id of off) sim.teams[id].leave = true;
    // A sailing trip is taken with agents of the other team: it needs both teams off.
    if (off.length > 1) sim.trip = { members: Object.keys(state.agents).filter((id) => state.agents[id].role === 'quant' && off.includes(state.agents[id].team)), stage: 'gather' };
  }
  if (z.weekday === 6 && hm === 15 * 60 + 30) { for (const st of Object.values(sim.teams)) st.leave = false; sim.trip = null; }
  const trip = sim.trip;
  if (!trip) return;
  const all = (islandId) => trip.members.every((id) => atPlace(state.agents[id], islandId));
  if (trip.stage === 'gather' && all('tavern')) trip.stage = 'out';
  else if (trip.stage === 'gather' && z.weekday === 5 && hm >= 14 * 60) sim.trip = null; // someone never came
  else if (trip.stage === 'out' && all('reef')) trip.stage = 'there';
  else if (trip.stage === 'there' && z.weekday === 6 && hm >= 8 * 60) trip.stage = 'back';
  else if (trip.stage === 'back' && all('tavern') && z.weekday === 6 && hm >= 13 * 60) trip.stage = 'home';
}

/** Send everyone towards where they should be: a walk on the same island, a crossing to another. */
function settle(state, t) {
  const z = zoned(t, state.clock.timezone), groups = new Map();
  for (const [id, agent] of Object.entries(state.agents)) {
    if (agent.where.kind !== 'at') continue;
    const to = desired(state, id, z);
    if (!to) continue;
    if (to.island === agent.where.island) { agent.where.spot = to.spot; continue; }
    // Two of a team leave on the team's boat; a sailing trip takes everyone bound for the reef, or back from it.
    const ship = to.island === 'reef' || agent.where.island === 'reef';
    const key = `${agent.where.island}>${to.island}>${to.spot}>${ship ? 'ship' : agent.team}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ id, to });
  }
  for (const group of groups.values()) {
    for (const { id, to } of group) {
      const agent = state.agents[id], from = { island: agent.where.island, spot: agent.where.spot };
      // In the viewer's time a crossing lasts in proportion to the distance; in the land's time, that times the speed.
      const lasts = crossingSeconds(from.island, to.island) * 1000 * Math.max(1, state.clock.speed);
      agent.where = { kind: 'travelling', from, to, with: group.map((g) => g.id).filter((o) => o !== id), departedAt: iso(t), arrivesAt: iso(t + lasts) };
    }
  }
}

function arrivals(state, t) {
  for (const [id, agent] of Object.entries(state.agents)) {
    const w = agent.where;
    if (w.kind !== 'travelling' || Date.parse(w.arrivesAt) > t) continue;
    agent.where = { kind: 'at', island: w.to.island, spot: w.to.spot };
    if (island(w.to.island).kind === 'touristic' && POSTCARDS[w.to.island]) {
      state.postcards.push({ agent: id, island: w.to.island, text: POSTCARDS[w.to.island], time: iso(t), simulated: true });
      if (state.postcards.length > 40) state.postcards.shift();
    }
  }
}

// ---------------------------------------------------------------- the tavern table

function talk(state, t) {
  const tavern = state.tavern, st = state.sim.talk;
  const seated = Object.keys(state.agents).filter((id) => { const w = state.agents[id].where; return w.kind === 'at' && w.island === 'tavern' && w.spot === 'table'; });
  if (!seated.length) {
    if (st.open) { st.open = false; st.king = false; }
    tavern.table = st.king ? ['king'] : [];
    return;
  }
  if (!st.open) {
    // A new evening: yesterday's talk is cleared at its first word, unless the king is already at the table.
    st.open = true; st.said = 0; st.turn = 0; st.reply = false; st.bound = 8 + 2 * seated.length; st.used = {};
    st.fresh = !st.king;
    tavern.topic = tavern.summons?.topic ?? pick(state, TOPICS);
    st.nextAt = t + 2 * MIN;
  }
  tavern.table = [...seated, ...(st.king ? ['king'] : [])];
  const speakers = seated.filter((id) => working(state, state.agents[id].team));
  if (!speakers.length || t < st.nextAt || st.said >= st.bound) return;
  const who = speakers[st.turn++ % speakers.length];
  let text;
  if (st.reply) text = pick(state, REPLIES);
  else if (st.said === 0) text = pick(state, OPENERS).replace('{topic}', tavern.topic);
  else {
    // Nobody says the same thing twice in an evening.
    const lines = LINES[who] ?? LINES['amm-quant'], used = (st.used[who] ??= []);
    const left = lines.map((_, k) => k).filter((k) => !used.includes(k)), k = left.length ? pick(state, left) : Math.floor(rand(state) * lines.length);
    used.push(k); text = lines[k];
  }
  st.reply = false;
  if (st.fresh) { tavern.conversation = []; st.fresh = false; }
  tavern.conversation.push({ who, text, time: iso(t), simulated: true });
  if (tavern.conversation.length > 60) tavern.conversation.shift();
  st.said++;
  // One line every four seconds or so of the viewer's time.
  st.nextAt = t + Math.max(2, Math.round((4 * Math.max(1, state.clock.speed)) / 60)) * MIN;
}

// ---------------------------------------------------------------- one minute, then many

function minute(state, t) {
  const clock = state.clock, z = zoned(t, clock.timezone), hm = z.hour * 60 + z.minute, close = Math.round(parseClose(clock) * 60);
  arrivals(state, t);
  if (hm === 7 * 60) morning(state, t, z);
  else if (hm === close) closeDay(state, t);
  else if (z.minute === 0) for (const id of Object.keys(state.teams)) value(state, id, t);
  // Dawn: the night at the tavern is over, and so is a summons nobody ended.
  if (hm === 5 * 60 + 30) { for (const st of Object.values(state.sim.teams)) { st.night = 'work'; st.summoned = false; } state.tavern.summons = null; state.sim.talk.king = false; }
  weekend(state, z);
  for (const p of state.petitions) {
    // A contract nobody refused is usable after its delay.
    if (p.state === 'waiting' && p.usableAt && Date.parse(p.usableAt) <= t) { p.state = 'granted'; p.answeredAt = iso(t); p.by = 'delay'; }
  }
  if (z.minute === 0 && z.hour >= 7 && z.hour < 18) {
    // A decree is read at the team's next session.
    for (const d of state.decrees) if (!d.readAt && working(state, d.team)) d.readAt = iso(t);
  }
  settle(state, t);
  talk(state, t);
}

/** Play the land forward to the land's time `landNow`, a minute at a time. Returns how many minutes were played. */
export function advance(state, landNow) {
  let played = 0;
  while (state.sim.cursor + MIN <= landNow) { state.sim.cursor += MIN; minute(state, state.sim.cursor); played++; }
  return played;
}

/** Carry out one of the king's orders at the land's time `t`, as the launcher will. Returns what was done, in words. */
export function applyOrder(state, order, t) {
  const sim = state.sim;
  let done;
  switch (order.kind) {
    case 'petition.answer': {
      const p = state.petitions.find((q) => q.id === order.petition);
      if (!p) { done = `no petition ${order.petition}`; break; }
      p.state = order.answer === 'grant' ? 'granted' : 'refused'; p.answeredAt = iso(t); p.by = 'king';
      done = `petition ${p.id} ${p.state}`; break;
    }
    case 'decree':
      state.decrees.push({ id: order.id, team: order.team, text: order.text, time: iso(t), readAt: null });
      if (state.decrees.length > 50) state.decrees.shift();
      done = `decree recorded for ${order.team}`; break;
    case 'team.pause': state.teams[order.team].status = 'paused'; done = `${order.team} paused`; break;
    case 'team.resume': state.teams[order.team].status = 'working'; done = `${order.team} resumed`; break;
    case 'tavern.summon':
      for (const id of order.teams) sim.teams[id].summoned = true;
      state.tavern.summons = { teams: order.teams, topic: order.topic ?? null, time: iso(t) };
      if (order.topic) { state.tavern.topic = order.topic; sim.talk.bound = Math.max(sim.talk.bound, sim.talk.said + 6); }
      done = `summoned ${order.teams.join(' and ')}`; break;
    case 'tavern.dismiss':
      for (const st of Object.values(sim.teams)) { st.summoned = false; st.night = 'work'; }
      state.tavern.summons = null; sim.talk.king = false;
      done = 'everyone sent home'; break;
    case 'tavern.say':
      sim.talk.king = true; sim.talk.reply = true; sim.talk.fresh = false; sim.talk.bound = Math.max(sim.talk.bound, sim.talk.said + 2);
      state.tavern.conversation.push({ who: 'king', text: order.text, time: iso(t) });
      sim.talk.nextAt = Math.min(sim.talk.nextAt || Infinity, t + 3 * MIN);
      done = 'the king spoke'; break;
    default: done = `unknown order ${order.kind}`;
  }
  state.orders = { lastCarriedOut: order.id, count: (state.orders?.count ?? 0) + 1 };
  // At once, not at the next minute: a summons sends the agents to the tavern now.
  settle(state, t);
  talk(state, t);
  return done;
}

// ---------------------------------------------------------------- running it

const exists = (path) => stat(path).then(() => true, () => false);

/** The orders appended to orders.jsonl since `offset`, and the new offset. Half a line is left for the next read. */
export async function readOrders(path, offset) {
  let file;
  try { file = await open(path, 'r'); } catch { return { orders: [], offset }; }
  try {
    const { size } = await file.stat();
    if (size <= offset) return { orders: [], offset: Math.min(offset, size) };
    const buffer = Buffer.alloc(size - offset);
    await file.read(buffer, 0, buffer.length, offset);
    const text = buffer.toString('utf8'), end = text.lastIndexOf('\n');
    if (end < 0) return { orders: [], offset };
    const orders = [];
    for (const line of text.slice(0, end).split('\n')) {
      if (!line.trim()) continue;
      try { orders.push(JSON.parse(line)); } catch { /* a line that is not JSON is not an order */ }
    }
    return { orders, offset: offset + Buffer.byteLength(text.slice(0, end + 1)) };
  } finally { await file.close(); }
}

/**
 * Start the simulator. It replaces state.json with a simulated land (a real land already there is kept aside and
 * put back on stop; a real land with wallets or sessions is never replaced unless `force`), then plays it and
 * carries out the orders recorded from now on. Returns { stop }.
 */
export async function startSimulator({ statePath = STATE_PATH, ordersPath = ORDERS_PATH, backupPath = BACKUP_PATH, daySeconds = 240, start = 'mon-15:00', seed = 1, force = false, tickMs = 500, log = console.log } = {}) {
  if (await exists(statePath)) {
    let present = null;
    try { present = JSON.parse(await readFile(statePath, 'utf8')); } catch { /* unreadable: nothing to keep */ }
    if (present && present.simulated !== true) {
      const live = Object.values(present.agents ?? {}).some((a) => a.session) || Object.values(present.teams ?? {}).some((t) => t.wallet);
      if (live && !force) throw new Error('state.json holds a real land (wallets or sessions): the simulator will not replace it. Use --force to do it anyway.');
      if (!(await exists(backupPath))) await copyFile(statePath, backupPath);
    }
  }
  const realStart = Date.now(), speed = DAY / 1000 / daySeconds;
  const state = createSimLand({ realNow: realStart, landStart: parseStart(start, realStart), speed, seed });
  let offset = (await stat(ordersPath).catch(() => ({ size: 0 }))).size;
  let busy = false, stopped = false;
  const save = async () => { state.updatedAt = iso(Date.now()); await writeState(state, statePath); };
  await save();
  log(`simulator: one land day in ${daySeconds} s (speed ${speed}), starting ${start}, seed ${seed}`);

  const tick = async () => {
    if (busy || stopped) return;
    busy = true;
    try {
      const landNow = landTime(state.clock, Date.now());
      const read = await readOrders(ordersPath, offset);
      offset = read.offset;
      let changed = advance(state, landNow) > 0;
      for (const raw of read.orders) {
        const checked = validateOrder(raw, { teams: Object.keys(state.teams) });
        if (!checked.ok || typeof raw.id !== 'string') { log(`simulator: order ignored (${checked.problems?.join('; ') ?? 'no id'})`); continue; }
        log(`simulator: ${raw.id} ${applyOrder(state, { ...checked.order, id: raw.id }, landNow)}`);
        changed = true;
      }
      if (changed) await save();
    } catch (error) { log(`simulator: ${error.message}`); } finally { busy = false; }
  };
  const timer = setInterval(tick, tickMs);
  return {
    state,
    async stop() {
      if (stopped) return;
      stopped = true; clearInterval(timer);
      // The real land comes back as it was.
      if (await exists(backupPath)) await rename(backupPath, statePath);
      log('simulator: stopped');
    },
  };
}

/** The simulator's options out of a command line. */
export function simOptions(argv) {
  const get = (name) => { const k = argv.indexOf(`--${name}`); return k >= 0 ? argv[k + 1] : undefined; };
  const options = { force: argv.includes('--force') };
  if (get('day-seconds')) options.daySeconds = Number(get('day-seconds'));
  if (get('start')) options.start = get('start');
  if (get('seed')) options.seed = Number(get('seed'));
  if (options.daySeconds !== undefined && !(options.daySeconds >= 10)) throw new Error('--day-seconds must be 10 or more');
  return options;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const sim = await startSimulator(simOptions(process.argv.slice(2)));
  const stop = async () => { await sim.stop(); process.exit(0); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}
