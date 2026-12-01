// Who is where, frame by frame. The scene is told the land's state at every poll and moves its actors towards what
// the state says; it never decides a place by itself. Between two places it plays a journey (route.js): a walk to
// the boat, the crossing, a walk to the spot. When the state says "travelling", the journey follows the state's own
// departure and arrival times; when the state simply names a new place, the journey is played at the usual pace.

import { facts, standAt, seatIndex, spotOf, isPlace, tablePlace, teamFact, mooring, island, thingAt, isLand, foot } from './geo.js';
import { planJourney, memberPose, boatPose, boatFor } from './route.js';
import { landTime } from './clock.js';
import { dirFromVelocity, shipView, facingForView } from './sprites.js';
import { agentLabel, sessionLine, liveSessions, workOf, tellsActivity } from './format.js';
import { teamBoat } from './purse.js';

// The hull each kind of boat is drawn with (a team's own is named by the facts), how high a passenger stands above
// the boat's foot on it, in world pixels, and how small: at full size two agents hide a sloop, sail and all.
export const SHIP_SPRITES = { ship: 'props/harborShip.brigantine', skiff: 'props/harborShip.skiff' };
const DECK_LIFT = { ship: 22, team: 8, skiff: 2 }, ABOARD_SCALE = 0.5;
const samePlace = (a, b) => Boolean(a && b && a.island === b.island && a.spot === b.spot);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const afar = (id) => island(id).kind === 'sail'; // reached by the ship only

export class Scene {
  constructor() {
    this.actors = new Map();
    this.journeys = [];
    this.state = null;
    this.live = new Map();
    this.offset = 0; // the server's clock minus this browser's
    this.patron = null;
    this.lost = 0; // agents whose place the map does not know
  }

  /** The real time, on the server's clock. */
  now() { return Date.now() + this.offset; }
  landNow() { return landTime(this.state?.clock, this.now()); }

  setSessions(payload) {
    this.sessionsAvailable = Boolean(payload && payload.available !== false);
    this.live = liveSessions(payload, this.now());
  }
  /** What an agent's session is doing, or null: what the state says of it, else what claude-ville observed. */
  sessionOf(agent) { return workOf(agent, this.live, this.landNow()); }
  /** Is it known whether the agents are at work? Yes when the state says so itself, or when claude-ville answers. */
  get activityKnown() { return this.sessionsAvailable || tellsActivity(this.state); }
  homeOf(agent) { return this.state.teams[agent.team]?.island ?? null; }
  /** A team sails the boat it bought, if it bought one. */
  spriteFor(boat, teamId) { return boat === 'team' ? teamBoat(teamFact(teamId), this.state?.teams[teamId]?.purse) : SHIP_SPRITES[boat]; }

  /** Take in a new state of the land. `serverNow` is the server's clock when it answered. */
  update(state, serverNow = null) {
    if (serverNow != null) this.offset = serverNow - Date.now();
    this.state = state; this.lost = 0;
    const now = this.now(), moves = new Map(), trips = new Map(), ids = Object.keys(state.agents);
    const add = (map, key, value) => { if (!map.has(key)) map.set(key, []); map.get(key).push(value); };
    for (const [rank, id] of ids.entries()) {
      const agent = state.agents[id], w = agent.where;
      // A place the facts do not know is shown nowhere: the map invents no position.
      if (!(w.kind === 'at' ? isPlace(w) : isPlace(w.from) && isPlace(w.to))) { this.lost++; this.drop(id); continue; }
      let actor = this.actors.get(id);
      if (!actor) { actor = this.newActor(id, rank); this.actors.set(id, actor); }
      actor.agent = agent; actor.rank = rank;
      if (w.kind === 'at') {
        if (!actor.ready) this.settle(actor, w);
        else if (actor.journey) {
          if (samePlace(actor.bound, w)) this.release(actor.journey, now);
          else add(moves, this.moveKey(actor, w, now), { actor, to: w });
        } else if (!samePlace(actor.place, w)) add(moves, this.moveKey(actor, w, now), { actor, to: w });
      } else {
        const key = `${[id, ...(w.with ?? [])].sort().join('+')}@${w.departedAt}>${w.to.island}`;
        if (actor.journey?.key !== key) add(trips, key, actor);
      }
    }
    for (const id of [...this.actors.keys()]) if (!state.agents[id]) this.drop(id);
    for (const [key, group] of trips) this.startTrip(key, group);
    for (const group of moves.values()) this.startMove(group, now);

    // The Patron has no boat: he is at the table when the state seats him there, and nowhere on the map otherwise.
    const seated = state.tavern.table.includes(facts.patron.id);
    if (seated && !this.patron) { this.patron = this.newActor(facts.patron.id, ids.length); this.patron.agent = { ...facts.patron, team: null, role: null }; this.settle(this.patron, tablePlace()); }
    if (!seated) this.patron = null;
  }

  newActor(id, rank) {
    return { id, rank, agent: null, ready: false, place: null, journey: null, member: 0, bound: null, pos: [0, 0], home: [0, 0], dir: 0, phase: Math.random() * 10, idle: {} };
  }
  drop(id) { const actor = this.actors.get(id); if (actor) { this.leave(actor); this.actors.delete(id); } }

  /** Where an actor stands at a place: its own standing place around the spot. */
  stand(actor, place) {
    const home = actor.agent.team !== null && this.homeOf(actor.agent) === place.island;
    return standAt(place.island, place.spot, seatIndex(place.island, place.spot, { rank: actor.rank, role: actor.agent.role, home }));
  }

  settle(actor, place) {
    this.leave(actor);
    actor.place = { island: place.island, spot: place.spot };
    actor.home = this.stand(actor, place);
    actor.pos = [...actor.home];
    actor.ready = true;
    actor.idle = { until: performance.now() + 4000 + Math.random() * 6000, target: null };
  }

  /** Take an actor out of the journey it is on. A journey nobody is on is forgotten. */
  leave(actor) {
    const j = actor.journey;
    if (!j) return;
    j.actors[actor.member] = null;
    actor.journey = null;
    if (j.actors.every((a) => a === null)) this.journeys = this.journeys.filter((o) => o !== j);
  }

  /** Where an actor is right now: on an island, or afloat on a boat. */
  whereabouts(actor, now) {
    const j = actor.journey;
    if (!j) return { island: actor.place.island, pos: actor.pos, afloat: null };
    const t = this.elapsed(j, now), pose = memberPose(j.plan, actor.member, t), pos = [pose.x, pose.y];
    if (j.plan.walk || pose.doing === 'arrived') return { island: j.plan.toIsland, pos, afloat: null };
    if (pose.doing === 'walk') return { island: t < j.plan.sailStart ? j.plan.fromIsland : j.plan.toIsland, pos, afloat: null };
    const boat = boatPose(j.plan, t);
    return { island: null, pos, afloat: [boat.x, boat.y], journey: j };
  }

  /** Who moves together: those leaving the same place for the same place, by team unless the ship takes them all. */
  moveKey(actor, to, now) {
    const here = this.whereabouts(actor, now), ship = afar(to.island) || (here.island && afar(here.island));
    return `${here.island ?? `sea:${here.journey.key}`}>${to.island}/${to.spot}>${ship ? '' : actor.agent.team}`;
  }

  /** The state names a new place without a crossing: play the way there at the usual pace. */
  startMove(group, now) {
    const first = this.whereabouts(group[0].actor, now), to = group[0].to;
    const members = group.map(({ actor }) => ({ id: actor.id, from: [...this.whereabouts(actor, now).pos], to: this.stand(actor, to) }));
    // Turned round at sea, the same boat makes for the new place from where it is.
    const old = first.afloat ? first.journey.plan : null, boat = old?.boat ?? boatFor(group.map((g) => g.actor.agent), first.island, to.island);
    const plan = planJourney({ members, fromIsland: old?.fromIsland ?? first.island, toIsland: to.island, boat, slot: old?.slot ?? this.slot(boat, group[0].actor), afloat: first.afloat });
    this.begin({ key: `local:${now}:${group.map((g) => g.actor.id).join('+')}`, plan, actors: group.map((g) => g.actor), bound: group.map(() => to), fromState: false, startReal: now });
  }

  /** The state says "travelling": the journey follows the state's departure and arrival. */
  startTrip(key, group) {
    const w = group[0].agent.where, clock = this.state.clock, dep = Date.parse(w.departedAt), arr = Date.parse(w.arrivesAt);
    // Those who cross together share the boat, not the spot they leave from or go to.
    const members = group.map((actor) => {
      const own = actor.agent.where, there = actor.ready && !actor.journey && actor.place?.island === own.from.island;
      return { id: actor.id, from: there ? [...actor.pos] : this.stand(actor, own.from), to: this.stand(actor, own.to) };
    });
    // On a stopped clock (a frozen picture) the journey keeps its usual length and stands still part of the way.
    const speed = clock.epoch ? clock.speed : 1, seconds = speed > 0 ? (arr - dep) / speed / 1000 : null;
    const boat = boatFor(group.map((a) => a.agent), w.from.island, w.to.island);
    const plan = planJourney({ members, fromIsland: w.from.island, toIsland: w.to.island, boat, slot: this.slot(boat, group[0]), seconds });
    this.begin({ key, plan, actors: group, bound: group.map((a) => a.agent.where.to), fromState: true, dep, arr });
  }
  /** Which mooring beside the quay a boat takes: the quay itself, or for a skiff its sailor's own. */
  slot(boat, actor) { return boat === 'skiff' ? 1 + actor.rank : 0; }

  begin(journey) {
    journey.team = journey.actors[0].agent.team;
    journey.view = 'sw';
    journey.actors = [...journey.actors];
    for (const [k, actor] of journey.actors.entries()) { this.leave(actor); actor.journey = journey; actor.member = k; actor.bound = journey.bound[k]; actor.place = null; actor.ready = true; }
    this.journeys.push(journey);
  }

  fraction(j, now) {
    if (j.fromState) return clamp01((this.landNow() - j.dep) / (j.arr - j.dep));
    return clamp01((now - j.startReal) / (j.plan.seconds * 1000));
  }
  elapsed(j, now) { return this.fraction(j, now) * j.plan.seconds; }
  /** The state now says the travellers have arrived: the journey ends at its own pace from where it is. */
  release(j, now) {
    if (!j.fromState) return;
    j.startReal = now - this.fraction(j, now) * j.plan.seconds * 1000;
    j.fromState = false;
  }

  /** Everything that moves, as it is now: { agents, boats, routes }. */
  frame() {
    const now = this.now(), tick = performance.now(), agents = [], boats = [], routes = [];
    if (!this.state) return { agents, boats, routes };
    const teamsAtSea = new Set();
    let shipOut = false;

    for (const j of [...this.journeys]) {
      const t = this.elapsed(j, now);
      let boat = null;
      if (!j.plan.walk) {
        const pose = boatPose(j.plan, t);
        if (pose.sailing) j.view = shipView(pose.vx, pose.vy, j.view);
        boat = { sprite: this.spriteFor(j.plan.boat, j.team), x: pose.x, y: pose.y, view: pose.sailing ? j.view : 'sw', sailing: pose.sailing };
        boats.push(boat);
        if (j.plan.boat === 'team') teamsAtSea.add(j.team);
        if (j.plan.boat === 'ship') shipOut = true;
        if (pose.sailing) routes.push({ line: j.plan.route, from: pose.share });
      }
      for (const [k, actor] of j.actors.entries()) {
        if (!actor) continue;
        const pose = memberPose(j.plan, k, t), moving = pose.doing === 'walk' || pose.doing === 'board' || pose.doing === 'land';
        if (moving) actor.dir = dirFromVelocity(pose.vx, pose.vy) ?? actor.dir;
        else if (pose.doing === 'aboard') actor.dir = facingForView(boat.view);
        actor.pos = [pose.x, pose.y];
        const onBoat = pose.lift > 0;
        agents.push(this.draw(actor, { anim: moving ? 'walk' : 'idle', lift: pose.lift * (DECK_LIFT[j.plan.boat] ?? 0), scale: 1 - (1 - ABOARD_SCALE) * pose.lift, key: onBoat ? boat.x + boat.y + 0.6 : pose.x + pose.y, afloat: pose.doing === 'aboard', tick }));
      }
      // A journey played at the usual pace ends by itself; one that follows the state waits for the state.
      if (!j.fromState && t >= j.plan.seconds) for (const actor of j.actors) if (actor) this.settle(actor, actor.bound);
    }

    const settled = [...this.actors.values(), ...(this.patron ? [this.patron] : [])].filter((a) => a.ready && !a.journey);
    for (const actor of settled) { this.idle(actor, tick); agents.push(this.draw(actor, { anim: actor.idle.target ? 'walk' : 'idle', lift: 0, key: actor.pos[0] + actor.pos[1], afloat: false, tick })); }

    // The boats at rest follow from where the agents are. A team's boat lies at its dock, or where the whole team
    // landed together; an agent alone on another island came by skiff; the ship is seen on a sailing trip only, as
    // in the draft, and waits where it took its passengers.
    const moor = (sprite, at) => boats.push({ sprite, x: at[0], y: at[1], view: 'sw', sailing: false });
    const crews = settled.filter((a) => a.agent.team !== null);
    for (const [teamId, team] of Object.entries(this.state.teams)) {
      const mates = crews.filter((a) => a.agent.team === teamId), size = Object.values(this.state.agents).filter((a) => a.team === teamId).length;
      const where = mates[0]?.place.island, away = mates.length > 1 && mates.length === size && where !== team.island && !afar(where) && mates.every((a) => a.place.island === where);
      for (const a of mates) a.byTeamBoat = away;
      if (!teamsAtSea.has(teamId)) moor(this.spriteFor('team', teamId), away ? mooring(where, team.island) : mooring(team.island, team.island));
    }
    for (const actor of crews) {
      const home = this.homeOf(actor.agent), here = actor.place.island;
      if (!actor.byTeamBoat && home && here !== home && !afar(here)) moor(SHIP_SPRITES.skiff, mooring(here, home, this.slot('skiff', actor)));
    }
    const far = crews.find((a) => afar(a.place.island));
    if (far && !shipOut) moor(SHIP_SPRITES.ship, mooring(far.place.island, far.place.island));
    for (const b of boats) {
      b.key = b.x + b.y;
      b.roll = b.sailing ? Math.round(Math.sin(tick / 520 + b.x) * 1.2) : Math.round(Math.sin(tick / 1500 + b.x) * 0.9 - 0.5);
      b.bob = b.sailing ? Math.round(Math.sin(tick / 400 + b.x)) : 0;
    }
    return { agents, boats, routes };
  }

  /** A settled agent is alive: it breathes, turns, and now and then takes a few steps around its spot. */
  idle(actor, tick) {
    const s = actor.idle, here = island(actor.place.island), spot = spotOf(here, actor.place.spot);
    const still = this.sessionOf(actor.agent) || spot.around || (actor.agent.team && this.state.teams[actor.agent.team]?.status === 'paused');
    const face = () => {
      // Around a table one looks at its middle; elsewhere, towards the viewer.
      if (spot.around) { const [ax, ay] = foot(...actor.pos), [bx, by] = foot(...thingAt(here, { dx: spot.at[0], dy: spot.at[1] })); actor.dir = dirFromVelocity(bx - ax, by - ay) ?? 0; }
      else actor.dir = [0, 0, 1, 7][Math.floor(Math.random() * 4)];
    };
    if (!s.faced) { face(); s.faced = true; }
    if (s.target) {
      const d = Math.hypot(s.target[0] - s.from[0], s.target[1] - s.from[1]), f = clamp01((tick - s.started) / (d * 900 + 1));
      actor.pos = [s.from[0] + (s.target[0] - s.from[0]) * f, s.from[1] + (s.target[1] - s.from[1]) * f];
      const [ax, ay] = foot(...s.from), [bx, by] = foot(...s.target);
      actor.dir = dirFromVelocity(bx - ax, by - ay) ?? actor.dir;
      if (f >= 1) { s.target = null; s.until = tick + 3500 + Math.random() * 8000; s.faceAt = tick + 700; }
      return;
    }
    if (s.faceAt && tick > s.faceAt) { face(); s.faceAt = 0; }
    if (tick < s.until) return;
    const away = Math.hypot(actor.pos[0] - actor.home[0], actor.pos[1] - actor.home[1]) > 0.05;
    let target = actor.home;
    if (!away) {
      // At work, paused or at table it stays at its spot; else a few steps away and, the next time, back.
      if (still) { s.until = tick + 4000; return; }
      const a = Math.random() * Math.PI * 2, r = 0.35 + Math.random() * 0.35;
      target = [actor.home[0] + Math.cos(a) * r, actor.home[1] + Math.sin(a) * r];
      if (!isLand(...target) || !isLand(target[0] + Math.cos(a) * 0.4, target[1] + Math.sin(a) * 0.4)) { s.until = tick + 1500; return; }
    }
    s.from = [...actor.pos]; s.target = [...target]; s.started = tick;
  }

  draw(actor, { anim, lift, key, afloat, tick, scale = 1 }) {
    const agent = actor.agent, session = this.sessionOf(agent);
    const paused = Boolean(agent.team && this.state.teams[agent.team]?.status === 'paused');
    return {
      id: actor.id, sprite: `chars/${agent.sprite}`, x: actor.pos[0], y: actor.pos[1], key, lift, scale, afloat, anim, dir: actor.dir,
      frame: anim === 'walk' ? Math.floor(tick / 95) : Math.floor(tick / 320 + actor.phase),
      label: agentLabel(agent) + (paused ? ' · paused' : ''),
      live: Boolean(session), bubble: sessionLine(session), paused, island: actor.place?.island ?? null,
    };
  }
}
