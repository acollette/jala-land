// What a state of the land is: the check every writer runs before writing state.json, and the empty land before any
// agent exists. Pure: the facts (facts.json) are given, nothing is read from the disk here.

import { islandOf, spotNames, spotFor } from './facts.mjs';
import { mondayOf } from './clock.mjs';

const TEAM_STATUSES = ['working', 'paused'], VERDICTS = ['positive', 'negative'];
export const PETITION_KINDS = ['contract', 'rpc', 'funds', 'platform', 'other'];
const PETITION_STATES = ['waiting', 'granted', 'refused'];

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isTime = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isNumberOrNull = (v) => v === null || (typeof v === 'number' && Number.isFinite(v));
const isText = (v) => typeof v === 'string';
const isShort = (v, max) => isText(v) && v.length <= max;

/** A team's own view (its desk/view.json) as the state holds it: the fields of a position, and the sizes it is cut to. */
export const VIEW_SHAPE = Object.freeze({ summary: 300, positions: 12, watching: 5, text: 160, positionFields: Object.freeze(['chain', 'protocol', 'what', 'note']) });
const isView = (v) => isObject(v) && isTime(v.updatedAt) && isShort(v.summary, VIEW_SHAPE.summary)
  && Array.isArray(v.positions) && v.positions.length <= VIEW_SHAPE.positions && v.positions.every((p) => isObject(p) && VIEW_SHAPE.positionFields.every((f) => isShort(p[f], VIEW_SHAPE.text)))
  && Array.isArray(v.watching) && v.watching.length <= VIEW_SHAPE.watching && v.watching.every((w) => isShort(w, VIEW_SHAPE.text));

/**
 * A team's purse as the state holds it (the launcher's purse.mjs makes it): its coins and how they came and went, the
 * last pay, what it owns (the buildings by the shop's ids, in the order bought; its boat, or null for the one the facts
 * give it), the weeks whose weekend off it bought (their Mondays) and its last purchases.
 */
const isPurse = (p) => isObject(p) && ['coins', 'earned', 'grown', 'spent'].every((k) => typeof p[k] === 'number' && Number.isFinite(p[k]))
  && (p.lastPay === null || (isObject(p.lastPay) && isDate(p.lastPay.week) && typeof p.lastPay.coins === 'number'))
  && Array.isArray(p.builds) && p.builds.every(isText) && (p.boat === null || isText(p.boat)) && Array.isArray(p.passes) && p.passes.every(isDate)
  && Array.isArray(p.recent) && p.recent.every((r) => isObject(r) && isTime(r.time) && isText(r.item) && typeof r.coins === 'number' && isText(r.note));

/** Everything wrong with a state, one sentence each. An empty list is a valid state. */
export function validateState(s, facts) {
  const bad = [], need = (ok, what) => { if (!ok) bad.push(what); return ok; };
  if (!need(isObject(s), 'the state is not an object')) return bad;
  need(s.version === 1, 'version must be 1');
  need(typeof s.simulated === 'boolean', 'simulated must be true or false');
  need(isTime(s.updatedAt), 'updatedAt must be a time');

  if (need(isObject(s.clock), 'clock is missing')) {
    const c = s.clock;
    let zoneOk = isText(c.timezone);
    if (zoneOk) { try { new Intl.DateTimeFormat('en-GB', { timeZone: c.timezone }); } catch { zoneOk = false; } }
    need(zoneOk, 'clock.timezone must be a time zone');
    need(isText(c.dayClosesAt) && /^([01]\d|2[0-3]):[0-5]\d$/.test(c.dayClosesAt), 'clock.dayClosesAt must be HH:MM');
    need(typeof c.speed === 'number' && c.speed >= 0, 'clock.speed must be a number, 0 or more');
    need(c.epoch === null || (isObject(c.epoch) && isTime(c.epoch.real) && isTime(c.epoch.land)), 'clock.epoch must be null or { real, land }');
  }

  const teams = isObject(s.teams) ? s.teams : {};
  need(isObject(s.teams) && Object.keys(teams).length > 0, 'teams must hold at least one team');
  const period = (p, key, where) => {
    if (!need(isObject(p), `${where} is missing`)) return;
    need(isDate(p[key]), `${where}.${key} must be a date (YYYY-MM-DD)`);
    need(isNumberOrNull(p.return), `${where}.return must be a number or null`);
    need(isNumberOrNull(p.benchmark), `${where}.benchmark must be a number or null`);
    need(p.verdict === null || VERDICTS.includes(p.verdict), `${where}.verdict must be positive, negative or null`);
  };
  for (const [id, t] of Object.entries(teams)) {
    const w = `teams.${id}`;
    if (!need(isObject(t), `${w} is not an object`)) continue;
    need(isText(t.name), `${w}.name must be a text`);
    need(islandOf(facts, t.island)?.kind === 'team', `${w}.island must be a team island`);
    need(TEAM_STATUSES.includes(t.status), `${w}.status must be working or paused`);
    period(t.day, 'date', `${w}.day`);
    period(t.week, 'start', `${w}.week`);
    need(isObject(t.programs) && [true, false, null].includes(t.programs.running), `${w}.programs.running must be true, false or null`);
    need(isText(t.repository), `${w}.repository must be a path`);
    need(t.note == null || isText(t.note), `${w}.note must be a text or null`);
    need(t.view == null || isView(t.view), `${w}.view must be null or { updatedAt, summary, positions, watching } within its sizes`);
    need(t.purse == null || isPurse(t.purse), `${w}.purse must be null or { coins, earned, grown, spent, lastPay, builds, boat, passes, recent }`);
    need(t.allowance == null || (isObject(t.allowance) && isDate(t.allowance.day) && isNumberOrNull(t.allowance.spentUsd) && isNumberOrNull(t.allowance.capUsd)), `${w}.allowance must be null or { day, spentUsd, capUsd }`);
    if (need(Array.isArray(t.recaps), `${w}.recaps must be a list`)) {
      for (const [k, r] of t.recaps.entries()) need(isObject(r) && isDate(r.day) && isText(r.did) && isText(r.discussed) && isText(r.plan), `${w}.recaps[${k}] must have day, did, discussed and plan`);
    }
  }

  const agents = isObject(s.agents) ? s.agents : {};
  need(isObject(s.agents), 'agents must be an object');
  const place = (p, where) => {
    if (!need(isObject(p), `${where} is missing`)) return;
    const names = spotNames(islandOf(facts, p.island));
    if (!need(names.length > 0, `${where}.island is not an island of the land`)) return;
    need(names.includes(p.spot), `${where}.spot is not a spot of that island (${names.join(', ')})`);
  };
  for (const [id, a] of Object.entries(agents)) {
    const w = `agents.${id}`;
    if (!need(isObject(a), `${w} is not an object`)) continue;
    need(id !== facts.patron.id, `${w}: "${facts.patron.id}" names the Patron, not an agent`);
    need(Boolean(teams[a.team]), `${w}.team is not a team`);
    need(Boolean(facts.roles[a.role]), `${w}.role must be one of: ${Object.keys(facts.roles).join(', ')}`);
    need(a.name === null || isText(a.name), `${w}.name must be a text or null`);
    need(isText(a.sprite) && /^[a-z0-9.-]+$/i.test(a.sprite), `${w}.sprite must name a character sheet`);
    need(a.session === null || isText(a.session), `${w}.session must be a session id or null`);
    const act = a.activity;
    need(act == null || (isObject(act) && (act.tool === null || isText(act.tool)) && (act.text === null || isText(act.text)) && isTime(act.at)), `${w}.activity must be null or { tool, text, at }`);
    const at = a.where;
    if (!need(isObject(at), `${w}.where is missing`)) continue;
    if (at.kind === 'at') place(at, `${w}.where`);
    else if (at.kind === 'travelling') {
      place(at.from, `${w}.where.from`); place(at.to, `${w}.where.to`);
      need(Array.isArray(at.with) && at.with.every((o) => o !== id && Boolean(agents[o])), `${w}.where.with must list other agents`);
      need(isTime(at.departedAt) && isTime(at.arrivesAt) && Date.parse(at.arrivesAt) > Date.parse(at.departedAt), `${w}.where must arrive after it departs`);
    } else need(false, `${w}.where.kind must be at or travelling`);
  }

  const speaker = (who) => who === facts.patron.id || Boolean(agents[who]);
  if (need(isObject(s.tavern), 'tavern is missing')) {
    const t = s.tavern;
    need(Array.isArray(t.table) && t.table.every(speaker), 'tavern.table must list agents, and the Patron if he sits');
    need(t.topic === null || isText(t.topic), 'tavern.topic must be a text or null');
    need(t.summons === null || (isObject(t.summons) && Array.isArray(t.summons.teams) && t.summons.teams.every((id) => teams[id]) && (t.summons.topic === null || isText(t.summons.topic)) && isTime(t.summons.time)), 'tavern.summons must be null or { teams, topic, time }');
    if (need(Array.isArray(t.conversation), 'tavern.conversation must be a list')) {
      for (const [k, l] of t.conversation.entries()) need(isObject(l) && speaker(l.who) && isText(l.text) && isTime(l.time), `tavern.conversation[${k}] must have who, text and time`);
    }
  }

  if (need(Array.isArray(s.petitions), 'petitions must be a list')) {
    const seen = new Set();
    for (const [k, p] of s.petitions.entries()) {
      const w = `petitions[${k}]`;
      if (!need(isObject(p), `${w} is not an object`)) continue;
      need(isText(p.id) && p.id.length > 0 && !seen.has(p.id), `${w}.id must be a text of its own`); seen.add(p.id);
      need(Boolean(teams[p.team]), `${w}.team is not a team`);
      need(PETITION_KINDS.includes(p.kind), `${w}.kind must be one of: ${PETITION_KINDS.join(', ')}`);
      need(isText(p.text), `${w}.text must be a text`);
      need(isTime(p.time), `${w}.time must be a time`);
      need(p.kind === 'contract' ? isTime(p.usableAt) : p.usableAt == null || isTime(p.usableAt), `${w}.usableAt must be a time for a contract`);
      need(PETITION_STATES.includes(p.state), `${w}.state must be waiting, granted or refused`);
    }
  }
  if (need(Array.isArray(s.decrees), 'decrees must be a list')) {
    for (const [k, d] of s.decrees.entries()) need(isObject(d) && isText(d.id) && Boolean(teams[d.team]) && isText(d.text) && isTime(d.time) && (d.readAt == null || isTime(d.readAt)), `decrees[${k}] must have id, team, text, time and readAt`);
  }
  if (need(Array.isArray(s.postcards), 'postcards must be a list')) {
    for (const [k, p] of s.postcards.entries()) need(isObject(p) && Boolean(agents[p.agent]) && Boolean(islandOf(facts, p.island)) && isText(p.text) && isTime(p.time), `postcards[${k}] must have agent, island, text and time`);
  }
  need(isObject(s.orders) && (s.orders.lastCarriedOut === null || isText(s.orders.lastCarriedOut)), 'orders.lastCarriedOut must be an order id or null');
  need(s.backoff == null || (isObject(s.backoff) && isTime(s.backoff.until) && isText(s.backoff.reason)), 'backoff must be null or { until, reason }');
  need(s.launcher === undefined || isObject(s.launcher), 'launcher must be an object');
  return bad;
}

/**
 * The land before any agent exists: the teams and agents the facts declare, at rest on their islands, with every
 * figure unknown. Nothing in it is invented, so it is not marked as simulated.
 */
export function emptyLand(facts, nowMs = Date.now()) {
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: facts.clock.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(nowMs));
  const teams = {}, agents = {};
  for (const t of facts.teams) {
    teams[t.id] = {
      name: t.name, island: t.island, status: 'working',
      day: { date, return: null, benchmark: null, verdict: null },
      week: { start: mondayOf(date), return: null, benchmark: null, verdict: null },
      programs: { running: null }, repository: t.repository, recaps: [],
    };
  }
  for (const a of facts.agents) {
    const home = islandOf(facts, teams[a.team].island);
    agents[a.id] = { team: a.team, role: a.role, name: null, sprite: a.sprite, session: null, where: { kind: 'at', island: home.id, spot: spotFor(home, 'rest') } };
  }
  return {
    version: 1,
    simulated: false,
    updatedAt: new Date(nowMs).toISOString(),
    clock: { ...facts.clock, speed: 1, epoch: null },
    teams, agents,
    tavern: { table: [], topic: null, summons: null, conversation: [] },
    petitions: [],
    decrees: [],
    postcards: [],
    orders: { lastCarriedOut: null, count: 0 },
  };
}
