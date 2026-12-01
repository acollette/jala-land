// What a team should be doing at an instant of the land's time: where its agents belong and which session, if any,
// is due. One pipeline for every team; what differs is read from the facts (its island, its roster, who decides),
// from its wish (desk/next.json), from the judge's verdicts, from its purse and from what the ledger says was already
// done. Pure: nothing here changes the state.

import { landDay, instantIn, turnAt, instantOf, addDays, weekdayOf, islandOf, islandsOfKind, agentsOf, deciderOf, spotFor, lifeOf } from '../../land/index.mjs';
import { weekendEarned } from './purse.mjs';

const placeOn = (island, use, role = null) => ({ island: island.id, spot: spotFor(island, use, role) });
/** The table where the land's talks are held. */
export const tableOf = (facts) => placeOn(islandsOfKind(facts, 'tavern')[0], 'table');
/** A team's house, where its agents are when they do nothing else, and an agent's own work spot on its island. */
export const houseOf = (facts, team) => placeOn(islandOf(facts, team.island), 'rest');
export const workSpotOf = (facts, team, role) => placeOn(islandOf(facts, team.island), 'work', role);

/** The weekend of the week that starts on `monday`: [when a team that is off leaves, when it is back]. */
export function weekendOf(facts, monday) {
  const { leaves, returns } = lifeOf(facts).weekend, at = (m) => instantOf(addDays(monday, m.weekday), Math.floor(m.minutes / 60), m.minutes % 60, facts.clock.timezone);
  return [at(leaves), at(returns)];
}

/** Where a wish for a weekend off leads: { mode: 'sail' | 'visit', place }, or null when it is no such wish. */
function weekendOff(facts, tonight) {
  const island = tonight === 'sail' ? islandsOfKind(facts, 'sail')[0] : islandsOfKind(facts, 'visit').find((i) => tonight === `visit:${i.id}`);
  return island ? { mode: island.kind, place: placeOn(island, 'visit') } : null;
}

/** Whose session a kind is when nobody is named: the close is the decider's, anything else starts with the roster's first. */
export const firstFor = (facts, teamId, kind) => (kind === 'close' ? deciderOf(facts, teamId) : agentsOf(facts, teamId)[0]).id;

/**
 * A team now: { team, mode, place, due, waiting }. `place` is where its agents belong (null: where they are);
 * `due` is the one session that should start, { agent, kind, slot, ... }, or null; `waiting` says in words what the
 * team waits for or was not given. `done(slot, agent)` is the ledger's memory, `day` the land's day, `sentHome` the
 * day whose night the Patron emptied the tavern, and `since` when the launcher began to run this land: a turn or a
 * close whose hour struck before that is not owed.
 */
export function teamNow({ facts, config, state, now, day, wish, done, sentHome, since }, teamId) {
  const life = lifeOf(facts), team = state.teams[teamId], roster = agentsOf(facts, teamId).map((a) => a.id);
  const plan = { team: teamId, mode: 'rest', place: houseOf(facts, team), due: null, waiting: null };
  // The turn of work in force among declared hours: each of the roster in its order, once.
  const workTurn = (hours, name) => {
    const hour = turnAt(facts, day, hours, now), slot = `${name}@${day}/${hour}`;
    const agent = hour && instantIn(facts, day, hour) >= since && roster.find((id) => !done(slot, id));
    return agent ? { agent, kind: 'work', part: name, slot } : null;
  };

  if (team.status === 'paused') return { ...plan, mode: 'paused', place: null };
  if (state.tavern.summons?.teams.includes(teamId)) return { ...plan, mode: 'summoned', place: tableOf(facts) };

  // The weekend off a positive week earned (or the team bought), if the team asked for one.
  const [leaves, returns] = weekendOf(facts, team.week.start), off = weekendEarned(team) && now >= leaves && now < returns ? weekendOff(facts, wish.tonight) : null;
  if (off) {
    const slot = `postcard@${team.week.start}/${off.place.island}`, here = (id) => state.agents[id].where.kind === 'at' && state.agents[id].where.island === off.place.island;
    // A visit is a postcard from each visitor, once it has landed; a sailing trip is a talk (tick.mjs).
    const writer = off.mode === 'visit' ? roster.find((id) => here(id) && !done(slot, id)) : null;
    return { ...plan, ...off, due: writer ? { agent: writer, kind: 'postcard', slot, island: off.place.island } : null };
  }

  const closesAt = instantIn(facts, day, facts.clock.dayClosesAt);
  if (now < closesAt) return { ...plan, mode: 'day', due: workTurn(life.workTurns, 'day') };

  // After the close: the close itself, once the judge has spoken or has been waited for long enough.
  const closer = firstFor(facts, teamId, 'close'), closeSlot = `close@${day}`;
  if (closesAt < since) return plan; // the launcher came to this land in the night: it owes no close, and the night is rest
  if (!done(closeSlot, closer)) {
    if (team.day.verdict === null && now < closesAt + config.verdictWaitMinutes * 60000) return { ...plan, mode: 'close', waiting: 'waiting for the judge\'s verdict before the close' };
    return { ...plan, mode: 'close', due: { agent: closer, kind: 'close', slot: closeSlot } };
  }
  if (now >= instantIn(facts, day, facts.life.nightEndsAt)) return plan;

  // The night, as the team asked: the tavern after a positive day (or on the weekend of a positive week), work, or rest.
  if (wish.tonight === 'tavern') {
    const earned = team.day.verdict === 'positive' || (weekdayOf(day) > life.weekEndsOn && weekendEarned(team));
    if (!earned) return { ...plan, waiting: 'the tavern is for the night of a positive day: the team rests' };
    return sentHome === day ? plan : { ...plan, mode: 'tavern', place: tableOf(facts) };
  }
  if (wish.tonight === 'work') return { ...plan, mode: 'night', due: workTurn(life.nightTurns, 'night') };
  return plan;
}

/** The declared hours still to come, soonest first: [{ what, at }]. */
export function upcoming(facts, now) {
  const life = lifeOf(facts), today = landDay(facts, now), hours = [];
  for (const day of [today, addDays(today, 1)]) {
    for (const h of life.workTurns) hours.push({ what: 'a work turn', at: instantIn(facts, day, h) });
    hours.push({ what: 'the close', at: instantIn(facts, day, facts.clock.dayClosesAt) });
    for (const h of life.nightTurns) hours.push({ what: 'a night turn, for a team that works the night', at: instantIn(facts, day, h) });
  }
  return hours.filter((h) => h.at > now).sort((a, b) => a.at - b.at);
}
