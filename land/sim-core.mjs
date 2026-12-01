// The simulated life of the land, as pure steps over a state: the working day, the verdict at the close, the tavern
// night after a positive day and night work otherwise, the sail back at dawn, a weekend off after a positive week,
// and the Patron's orders carried out as the launcher will. No clock and no disk here (sim.mjs has them).
//
// Every team goes through the same steps. What differs between teams and islands is read from the facts: an island's
// kind, a spot's use, a team's mission.

import { zoned, instantOf, addDays, weekdayOf, mondayOf } from './clock.mjs';
import { islandOf, islandsOfKind, teamOf, spotFor } from './facts.mjs';
import { lifeOf } from './life.mjs';
import { emptyLand } from './state.mjs';
import { sendTo, arrive } from './travel.mjs';
import { newPetition, grantByDelay } from './petitions.mjs';
import { carryOut, markCarriedOut } from './orders.mjs';
import { DAYS, FIRST_WEEK, RECAPS, LINES, OPENERS, TOPICS, REPLIES, PETITIONS, POSTCARDS, wordsFor } from './sim-words.mjs';

const MIN = 60000, HOUR = 3600000, DAY = 86400000;
const iso = (ms) => new Date(ms).toISOString();
const at = (h, m = 0) => h * 60 + m;
// The simulator's own hours, in minutes after midnight (the hours of the land's life are facts: life.mjs).
const PROGRAMS = [at(11), at(12)], MEETING = [at(14), at(15)], SECOND_VISIT = at(9), TRIP_BACK = at(8), TRIP_HOME = at(13), TRIP_GIVEN_UP = at(14);
// In the viewer's time: a line at the table.
const LINE_EVERY_S = 4;
const compound = (days, key) => days.reduce((acc, d) => acc * (1 + d[key]), 1) - 1;
const WEEKDAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/** The simulator for a land with these facts: { parseStart, createLand, advance, applyOrder }. */
export function makeSim(facts) {
  const tz = facts.clock.timezone, life = lifeOf(facts), close = life.close;
  // The hours and days of the land's life the simulator plays by.
  const DAWN = life.nightEnds, MORNING = life.dayStarts, FRIDAY = life.weekEndsOn;
  const SATURDAY = life.weekend.leaves.weekday, LEAVE = life.weekend.leaves.minutes, SUNDAY = life.weekend.returns.weekday, RETURN = life.weekend.returns.minutes;
  const hub = islandsOfKind(facts, 'tavern')[0], table = { island: hub.id, spot: spotFor(hub, 'table') };
  const reef = islandsOfKind(facts, 'sail')[0] ?? null, visits = islandsOfKind(facts, 'visit');
  const missionOf = (teamId) => teamOf(facts, teamId)?.mission;
  const PATRON = facts.patron.id; // how the Patron is named among those who sit and speak

  // ---------------------------------------------------------------- chance

  /** A number in [0,1) from the state's own generator (mulberry32), so that the same seed plays the same land. */
  function rand(state) {
    let t = (state.sim.rng = (state.sim.rng + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  const between = (state, [lo, hi]) => lo + (hi - lo) * rand(state);
  const pick = (state, list) => list[Math.floor(rand(state) * list.length)];

  /** Invent a day for a team: its return and its benchmark's, positive or not. */
  function drawDay(state, teamId, weekday) {
    const scripted = state.sim.firstWeek, order = Object.keys(state.teams).indexOf(teamId), day = wordsFor(DAYS, missionOf(teamId));
    const positive = scripted ? FIRST_WEEK[order % FIRST_WEEK.length][weekday] === '+' : rand(state) < 0.6;
    const benchmark = between(state, day.benchmark);
    const margin = positive ? between(state, day.ahead) : -between(state, scripted ? day.justBehind : day.behind);
    return { return: benchmark + margin, benchmark };
  }

  function recap(state, teamId, date, positive) {
    const r = wordsFor(RECAPS, missionOf(teamId));
    return { day: date, did: `${pick(state, r.did)} ${positive ? 'Ahead of the benchmark.' : 'Behind the benchmark.'}`, discussed: pick(state, r.discussed), plan: pick(state, r.plan), simulated: true };
  }
  /** The next petition: the teams ask in turn, each from its mission's list. */
  function petition(state, t) {
    const n = state.sim.petitions++, teamIds = Object.keys(state.teams), team = teamIds[n % teamIds.length];
    const list = wordsFor(PETITIONS, missionOf(team)), { kind, text } = list[Math.floor(n / teamIds.length) % list.length];
    state.petitions.push({ ...newPetition(facts, { id: `p-${n + 1}`, team, kind, text }, t), simulated: true });
  }

  // ---------------------------------------------------------------- the land at the start

  /** "fri-17:30" as the land's time in the week of `realNow`. */
  function parseStart(text, realNow) {
    const m = /^(mon|tue|wed|thu|fri|sat|sun)-(\d{1,2}):(\d{2})$/i.exec(String(text));
    if (!m) throw new Error(`a start looks like mon-15:00, not "${text}"`);
    return instantOf(addDays(mondayOf(zoned(realNow, tz).date), WEEKDAY_KEYS.indexOf(m[1].toLowerCase())), Number(m[2]), Number(m[3]), tz);
  }
  /** The land's day an instant belongs to: a day runs from one close to the next and bears the date of its close. */
  const dayOf = (ms) => { const z = zoned(ms, tz); return z.minutes >= close ? addDays(z.date, 1) : z.date; };
  const closeOf = (date) => instantOf(date, Math.floor(close / 60), close % 60, tz);

  /**
   * A simulated land starting at the land's time `landStart`, running `speed` times faster than the real clock from
   * the real instant `realNow`. The days of the week already past are invented with it.
   */
  function createLand({ realNow, landStart, speed = 360, seed = 1 }) {
    const state = emptyLand(facts, realNow);
    state.simulated = true;
    state.clock.speed = speed;
    state.clock.epoch = { real: iso(realNow), land: iso(landStart) };
    state.sim = { seed, rng: seed >>> 0, cursor: Math.floor(landStart / MIN) * MIN, firstWeek: true, teams: {}, trip: null, petitions: 0, talk: { open: false, patron: false, fresh: false, said: 0, bound: 0, nextAt: 0, turn: 0, reply: false, used: {} } };
    const today = dayOf(landStart), monday = mondayOf(today), z = zoned(landStart, tz);
    for (const [id, team] of Object.entries(state.teams)) {
      const st = (state.sim.teams[id] = { night: 'work', leave: false, summoned: false, closed: [], target: null });
      team.programs.running = true;
      team.simulated = true;
      // The closed days of this week, then the day in progress.
      for (let date = monday; date < today; date = addDays(date, 1)) {
        const day = { date, ...drawDay(state, id, weekdayOf(date)) };
        st.closed.push(day);
        team.recaps.push(recap(state, id, date, day.return > day.benchmark));
      }
      st.target = drawDay(state, id, weekdayOf(today));
      team.day = { date: today, return: null, benchmark: null, verdict: null };
      team.week = { start: monday, return: null, benchmark: null, verdict: null };
      const weekDays = st.closed.filter((d) => weekdayOf(d.date) <= FRIDAY), last = st.closed[st.closed.length - 1];
      if (weekDays.length) { team.week.return = compound(weekDays, 'return'); team.week.benchmark = compound(weekDays, 'benchmark'); }
      if (weekdayOf(today) > FRIDAY) team.week.verdict = team.week.return > team.week.benchmark ? 'positive' : 'negative';
      if (last && (z.minutes >= close || z.minutes < MORNING)) {
        // Started between a close and the morning: the closed day stands on the plaque, and its night is being spent.
        const positive = last.return > last.benchmark;
        team.day = { ...last, verdict: positive ? 'positive' : 'negative' };
        if (z.minutes >= close || z.minutes < DAWN) st.night = positive ? 'table' : 'work';
      } else value(state, id, landStart);
    }
    // Everyone starts where the hour puts them, with no crossing to make first.
    for (const [id, agent] of Object.entries(state.agents)) agent.where = { kind: 'at', ...desired(state, id, z) };
    petition(state, landStart - 3 * HOUR);
    petition(state, landStart - HOUR);
    talk(state, state.sim.cursor);
    return state;
  }

  // ---------------------------------------------------------------- the judge

  /** The judge's hourly valuation: the day so far, on its way to what the day will be. */
  function value(state, teamId, t) {
    const team = state.teams[teamId], st = state.sim.teams[teamId];
    if (team.day.verdict !== null) return; // the closed day stands until the morning
    const share = Math.min(1, Math.max(0, 1 - (closeOf(team.day.date) - t) / DAY));
    const jitter = (x) => x * share + (rand(state) - 0.5) * Math.abs(x) * 0.5 * (1 - share);
    team.day.return = jitter(st.target.return);
    team.day.benchmark = wordsFor(DAYS, missionOf(teamId)).steady ? st.target.benchmark * share : jitter(st.target.benchmark);
    if (weekdayOf(team.day.date) <= FRIDAY) {
      const week = st.closed.filter((d) => d.date >= team.week.start);
      team.week.return = (1 + compound(week, 'return')) * (1 + team.day.return) - 1;
      team.week.benchmark = (1 + compound(week, 'benchmark')) * (1 + team.day.benchmark) - 1;
    }
  }

  /** The close: the verdict, the recap, and what the team does with its night. On Friday, the week's verdict too. */
  function closeDay(state, t) {
    for (const [id, team] of Object.entries(state.teams)) {
      const st = state.sim.teams[id], date = team.day.date, weekday = weekdayOf(date);
      const day = { date, return: st.target.return, benchmark: st.target.benchmark }, positive = day.return > day.benchmark;
      team.day = { ...day, verdict: positive ? 'positive' : 'negative' };
      st.closed.push(day);
      if (st.closed.length > 14) st.closed.shift();
      team.recaps.push(recap(state, id, date, positive));
      if (team.recaps.length > 30) team.recaps.shift();
      if (weekday <= FRIDAY) {
        const week = st.closed.filter((d) => d.date >= team.week.start);
        team.week.return = compound(week, 'return');
        team.week.benchmark = compound(week, 'benchmark');
        if (weekday === FRIDAY) team.week.verdict = team.week.return > team.week.benchmark ? 'positive' : 'negative';
      }
      st.night = positive ? 'table' : 'work';
      st.target = drawDay(state, id, (weekday + 1) % 7);
    }
    if (state.petitions.filter((p) => p.state === 'waiting').length < 3 && rand(state) < 0.4) petition(state, t);
  }

  /** The morning: the day in progress takes the plaque, with no figure until the judge's next valuation. */
  function morning(state, z) {
    for (const team of Object.values(state.teams)) {
      team.day = { date: z.date, return: null, benchmark: null, verdict: null };
      if (z.weekday === 0) team.week = { start: z.date, return: null, benchmark: null, verdict: null };
    }
    if (z.weekday === 0) state.sim.firstWeek = false;
  }

  // ---------------------------------------------------------------- where everyone should be

  const working = (state, teamId) => state.teams[teamId].status === 'working';
  const isAt = (agent, islandId) => agent.where.kind === 'at' && agent.where.island === islandId;
  const within = (z, [from, to]) => z.minutes >= from && z.minutes < to;

  function workPlace(state, agent, z) {
    const home = islandOf(facts, state.teams[agent.team].island);
    // The second of a team looks in on the programs before noon; the team meets in the afternoon.
    const second = Object.values(state.agents).filter((a) => a.team === agent.team).indexOf(agent) > 0;
    const use = within(z, MEETING) ? 'meeting' : second && within(z, PROGRAMS) ? 'programs' : 'work';
    return { island: home.id, spot: spotFor(home, use, use === 'work' ? agent.role : null) };
  }

  /** Where an agent should be now. The agents of a paused team stop where they are. */
  function desired(state, id, z) {
    const agent = state.agents[id], st = state.sim.teams[agent.team];
    if (!working(state, agent.team) && agent.where.kind === 'at') return { island: agent.where.island, spot: agent.where.spot };
    if (st.summoned) return table;
    if (st.leave) {
      const trip = state.sim.trip;
      if (trip?.members.includes(id)) {
        if (trip.stage === 'gather' || trip.stage === 'back') return table;
        if (trip.stage === 'out' || trip.stage === 'there') return { island: reef.id, spot: spotFor(reef, 'visit') };
        return workPlace(state, agent, z);
      }
      // A weekend off without a sailing trip: one island on Saturday, the next on Sunday.
      const k = Object.keys(state.agents).indexOf(id) + (z.weekday === SUNDAY && z.minutes >= SECOND_VISIT ? 1 : 0), to = visits[k % visits.length];
      if (to) return { island: to.id, spot: spotFor(to, 'visit') };
    }
    if (st.night === 'table') return table;
    return workPlace(state, agent, z);
  }

  /** The weekend off: who leaves on Saturday morning, the stages of the sailing trip, the return on Sunday. */
  function weekend(state, z) {
    const sim = state.sim;
    if (z.weekday === SATURDAY && z.minutes === LEAVE) {
      const off = Object.keys(state.teams).filter((id) => state.teams[id].week.verdict === 'positive' && working(state, id));
      for (const id of off) sim.teams[id].leave = true;
      // A sailing trip is taken with agents of another team: the first agent of each team that is off.
      if (reef && off.length > 1) sim.trip = { members: off.map((team) => Object.keys(state.agents).find((id) => state.agents[id].team === team)).filter(Boolean), stage: 'gather' };
    }
    if (z.weekday === SUNDAY && z.minutes === RETURN) { for (const st of Object.values(sim.teams)) st.leave = false; sim.trip = null; }
    const trip = sim.trip;
    if (!trip) return;
    const all = (islandId) => trip.members.every((id) => isAt(state.agents[id], islandId));
    if (trip.stage === 'gather' && all(hub.id)) trip.stage = 'out';
    else if (trip.stage === 'gather' && z.weekday === SATURDAY && z.minutes >= TRIP_GIVEN_UP) sim.trip = null; // someone never came
    else if (trip.stage === 'out' && all(reef.id)) trip.stage = 'there';
    else if (trip.stage === 'there' && z.weekday === SUNDAY && z.minutes >= TRIP_BACK) trip.stage = 'back';
    else if (trip.stage === 'back' && all(hub.id) && z.weekday === SUNDAY && z.minutes >= TRIP_HOME) trip.stage = 'home';
  }

  /** Send everyone towards where they should be (travel.mjs: a walk on the same island, a crossing to another). */
  function settle(state, t) {
    const z = zoned(t, tz);
    sendTo(state, facts, Object.keys(state.agents).filter((id) => state.agents[id].where.kind === 'at').map((id) => [id, desired(state, id, z)]), t);
  }

  function arrivals(state, t) {
    for (const { id, island } of arrive(state, t)) {
      const here = islandOf(facts, island);
      if (here.kind === 'visit' || here.kind === 'sail') {
        // A visit is a postcard, one paragraph by the visitor.
        state.postcards.push({ agent: id, island: here.id, text: pick(state, POSTCARDS).replace('{name}', here.name), time: iso(t), simulated: true });
        if (state.postcards.length > 40) state.postcards.shift();
      }
    }
  }

  // ---------------------------------------------------------------- the tavern table

  function talk(state, t) {
    const tavern = state.tavern, st = state.sim.talk;
    const seated = Object.keys(state.agents).filter((id) => { const w = state.agents[id].where; return w.kind === 'at' && w.island === table.island && w.spot === table.spot; });
    if (!seated.length) {
      if (st.open) { st.open = false; st.patron = false; }
      tavern.table = st.patron ? [PATRON] : [];
      return;
    }
    if (!st.open) {
      // A new evening: yesterday's talk is cleared at its first word, unless the Patron is already at the table.
      st.open = true; st.said = 0; st.turn = 0; st.reply = false; st.bound = life.talkRounds * seated.length; st.used = {};
      st.fresh = !st.patron;
      tavern.topic = tavern.summons?.topic ?? pick(state, TOPICS);
      st.nextAt = t + 2 * MIN;
    }
    tavern.table = [...seated, ...(st.patron ? [PATRON] : [])];
    const speakers = seated.filter((id) => working(state, state.agents[id].team));
    if (!speakers.length || t < st.nextAt || st.said >= st.bound) return;
    const who = speakers[st.turn++ % speakers.length], agent = state.agents[who];
    let text;
    if (st.reply) text = pick(state, REPLIES);
    else if (st.said === 0) text = pick(state, OPENERS).replace('{topic}', tavern.topic);
    else {
      // Nobody says the same thing twice in an evening.
      const lines = wordsFor(wordsFor(LINES, missionOf(agent.team)), agent.role), used = (st.used[who] ??= []);
      const left = lines.map((_, k) => k).filter((k) => !used.includes(k)), k = left.length ? pick(state, left) : Math.floor(rand(state) * lines.length);
      used.push(k); text = lines[k];
    }
    st.reply = false;
    if (st.fresh) { tavern.conversation = []; st.fresh = false; }
    tavern.conversation.push({ who, text, time: iso(t), simulated: true });
    if (tavern.conversation.length > 60) tavern.conversation.shift();
    st.said++;
    st.nextAt = t + Math.max(2, Math.round((LINE_EVERY_S * Math.max(1, state.clock.speed)) / 60)) * MIN;
  }

  // ---------------------------------------------------------------- one minute, then many

  function minute(state, t) {
    const z = zoned(t, tz);
    arrivals(state, t);
    if (z.minutes === MORNING) morning(state, z);
    else if (z.minutes === close) closeDay(state, t);
    else if (z.minute === 0) for (const id of Object.keys(state.teams)) value(state, id, t);
    // Dawn: the night at the tavern is over, and so is a summons nobody ended.
    if (z.minutes === DAWN) { for (const st of Object.values(state.sim.teams)) { st.night = 'work'; st.summoned = false; } state.tavern.summons = null; state.sim.talk.patron = false; }
    weekend(state, z);
    grantByDelay(state, t);
    if (z.minute === 0 && z.minutes >= MORNING && z.minutes < close) {
      // A decree is read at the team's next session.
      for (const d of state.decrees) if (!d.readAt && working(state, d.team)) d.readAt = iso(t);
    }
    settle(state, t);
    talk(state, t);
  }

  /** Play the land forward to the land's time `landNow`, a minute at a time. Returns how many minutes were played. */
  function advance(state, landNow) {
    let played = 0;
    while (state.sim.cursor + MIN <= landNow) { state.sim.cursor += MIN; minute(state, state.sim.cursor); played++; }
    return played;
  }

  /**
   * Carry out one of the Patron's orders (a line of orders.jsonl) at the land's time `t`, as the launcher will.
   * Returns what was done, in words. An order that names nothing known is left alone.
   */
  function applyOrder(state, order, t) {
    const sim = state.sim, teams = (order.teams ?? Object.keys(state.teams)).filter((id) => state.teams[id]);
    // A petition's answer, a decree, a pause, a resume: as everyone carries them out (orders.mjs).
    let done = carryOut(state, order, t, facts);
    if (order.kind === 'tavern.summon' && teams.length) {
      const topic = typeof order.topic === 'string' ? order.topic : null;
      for (const id of teams) sim.teams[id].summoned = true;
      state.tavern.summons = { teams, topic, time: iso(t) };
      if (topic) { state.tavern.topic = topic; sim.talk.bound = Math.max(sim.talk.bound, sim.talk.said + 6); }
      done = `summoned ${teams.join(' and ')}`;
    } else if (order.kind === 'tavern.dismiss') {
      for (const st of Object.values(sim.teams)) { st.summoned = false; st.night = 'work'; }
      state.tavern.summons = null; sim.talk.patron = false;
      done = 'everyone sent home';
    } else if (order.kind === 'tavern.say' && typeof order.text === 'string') {
      sim.talk.patron = true; sim.talk.reply = true; sim.talk.fresh = false; sim.talk.bound = Math.max(sim.talk.bound, sim.talk.said + 2);
      state.tavern.conversation.push({ who: PATRON, text: order.text, time: iso(t) });
      sim.talk.nextAt = Math.min(sim.talk.nextAt || Infinity, t + 3 * MIN);
      done = 'the Patron spoke';
    }
    markCarriedOut(state, order);
    // At once, not at the next minute: a summons sends the agents to the tavern now.
    settle(state, t);
    talk(state, t);
    return done ?? `order ${order.kind} left alone: it names nothing known`;
  }

  return { parseStart, createLand, advance, applyOrder };
}
