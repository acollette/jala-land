// The state of the land: what a valid state.json is, the empty land before any agent exists, and how it is read and
// written. Whoever writes state.json writes it whole and atomically (a temporary file, then a rename), so that a
// reader never sees half a state. The places an agent can be are the map's (world/src/geo.js).

import { readFile, writeFile, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { ISLAND_IDS, island, spotNames, TEAM_IDS } from '../world/src/geo.js';

export const STATE_PATH = fileURLToPath(new URL('./state.json', import.meta.url));
export const ORDERS_PATH = fileURLToPath(new URL('./orders.jsonl', import.meta.url));
export const BACKUP_PATH = fileURLToPath(new URL('./state.before-sim.json', import.meta.url));

export const TEAM_STATUSES = ['working', 'paused'];
export const VERDICTS = ['positive', 'negative'];
export const ROLES = ['quant', 'asset-manager'];
export const PETITION_KINDS = ['contract', 'rpc', 'funds', 'other'];
export const PETITION_STATES = ['waiting', 'granted', 'refused'];

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isTime = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isNumberOrNull = (v) => v === null || (typeof v === 'number' && Number.isFinite(v));
const isText = (v) => typeof v === 'string';

/** Everything wrong with a state, one sentence each. An empty list is a valid state. */
export function validateState(s) {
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
    need(island(t.island)?.kind === 'team', `${w}.island must be a team island`);
    need(TEAM_STATUSES.includes(t.status), `${w}.status must be working or paused`);
    need(t.wallet === null || (isText(t.wallet) && /^0x[0-9a-fA-F]{40}$/.test(t.wallet)), `${w}.wallet must be an address or null`);
    need(isNumberOrNull(t.value), `${w}.value must be a number or null`);
    period(t.day, 'date', `${w}.day`);
    period(t.week, 'start', `${w}.week`);
    need(isObject(t.programs) && [true, false, null].includes(t.programs.running), `${w}.programs.running must be true, false or null`);
    need(isText(t.repository), `${w}.repository must be a path`);
    if (need(Array.isArray(t.recaps), `${w}.recaps must be a list`)) {
      for (const [k, r] of t.recaps.entries()) need(isObject(r) && isDate(r.day) && isText(r.did) && isText(r.discussed) && isText(r.plan), `${w}.recaps[${k}] must have day, did, discussed and plan`);
    }
  }

  const agents = isObject(s.agents) ? s.agents : {};
  need(isObject(s.agents), 'agents must be an object');
  const place = (p, where) => {
    if (!need(isObject(p), `${where} is missing`)) return;
    if (!need(ISLAND_IDS.includes(p.island), `${where}.island is not an island of the land`)) return;
    need(spotNames(p.island).includes(p.spot), `${where}.spot is not a spot of that island (${spotNames(p.island).join(', ')})`);
  };
  for (const [id, a] of Object.entries(agents)) {
    const w = `agents.${id}`;
    if (!need(isObject(a), `${w} is not an object`)) continue;
    need(Boolean(teams[a.team]), `${w}.team is not a team`);
    need(ROLES.includes(a.role), `${w}.role must be quant or asset-manager`);
    need(a.name === null || isText(a.name), `${w}.name must be a text or null`);
    need(isText(a.sprite) && /^[a-z0-9.-]+$/i.test(a.sprite), `${w}.sprite must name a character sheet`);
    need(a.session === null || isText(a.session), `${w}.session must be a session id or null`);
    const at = a.where;
    if (!need(isObject(at), `${w}.where is missing`)) continue;
    if (at.kind === 'at') place(at, `${w}.where`);
    else if (at.kind === 'travelling') {
      place(at.from, `${w}.where.from`); place(at.to, `${w}.where.to`);
      need(Array.isArray(at.with) && at.with.every((o) => o !== id && Boolean(agents[o])), `${w}.where.with must list other agents`);
      need(isTime(at.departedAt) && isTime(at.arrivesAt) && Date.parse(at.arrivesAt) > Date.parse(at.departedAt), `${w}.where must arrive after it departs`);
    } else need(false, `${w}.where.kind must be at or travelling`);
  }

  const speaker = (who) => who === 'king' || Boolean(agents[who]);
  if (need(isObject(s.tavern), 'tavern is missing')) {
    const t = s.tavern;
    need(Array.isArray(t.table) && t.table.every(speaker), 'tavern.table must list agents, and the king if he sits');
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
      need(PETITION_KINDS.includes(p.kind), `${w}.kind must be contract, rpc, funds or other`);
      need(isText(p.text), `${w}.text must be a text`);
      need(isTime(p.time), `${w}.time must be a time`);
      need(p.kind === 'contract' ? isTime(p.usableAt) : p.usableAt == null || isTime(p.usableAt), `${w}.usableAt must be a time for a contract`);
      need(PETITION_STATES.includes(p.state), `${w}.state must be waiting, granted or refused`);
    }
  }
  if (need(Array.isArray(s.decrees), 'decrees must be a list')) {
    for (const [k, d] of s.decrees.entries()) need(isObject(d) && isText(d.id) && Boolean(teams[d.team]) && isText(d.text) && isTime(d.time) && (d.readAt == null || isTime(d.readAt)), `decrees[${k}] must have id, team, text, time and readAt`);
  }
  if (s.postcards !== undefined && need(Array.isArray(s.postcards), 'postcards must be a list')) {
    for (const [k, p] of s.postcards.entries()) need(isObject(p) && Boolean(agents[p.agent]) && ISLAND_IDS.includes(p.island) && isText(p.text) && isTime(p.time), `postcards[${k}] must have agent, island, text and time`);
  }
  if (s.orders !== undefined) need(isObject(s.orders) && (s.orders.lastCarriedOut === null || isText(s.orders.lastCarriedOut)), 'orders.lastCarriedOut must be an order id or null');
  return bad;
}

const today = (ms, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
const mondayOf = (date) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };

/**
 * The land before any agent exists: the two teams and their four agents, at rest in their houses, with every figure
 * unknown. Nothing in it is invented, so it is not marked as simulated.
 */
export function emptyLand(nowMs = Date.now()) {
  const tz = 'Europe/Lisbon', date = today(nowMs, tz);
  const team = (name, islandId) => ({
    name, island: islandId, status: 'working', wallet: null, value: null,
    day: { date, return: null, benchmark: null, verdict: null },
    week: { start: mondayOf(date), return: null, benchmark: null, verdict: null },
    programs: { running: null }, repository: `/Users/jala/teams/${islandId === 'lend' ? 'lending' : islandId}`, recaps: [],
  });
  const agent = (teamId, role, sprite) => ({ team: teamId, role, name: null, sprite, session: null, where: { kind: 'at', island: teamId, spot: 'house' } });
  return {
    version: 1,
    simulated: false,
    updatedAt: new Date(nowMs).toISOString(),
    clock: { timezone: tz, dayClosesAt: '18:00', speed: 1, epoch: null },
    teams: { amm: team('the AMM team', 'amm'), lend: team('the lending team', 'lend') },
    agents: {
      'amm-quant': agent('amm', 'quant', 'fable'),
      'amm-manager': agent('amm', 'asset-manager', 'opus'),
      'lend-quant': agent('lend', 'quant', 'sonnet'),
      'lend-manager': agent('lend', 'asset-manager', 'haiku'),
    },
    tavern: { table: [], topic: null, summons: null, conversation: [] },
    petitions: [],
    decrees: [],
    postcards: [],
    orders: { lastCarriedOut: null, count: 0 },
  };
}

export async function readState(path = STATE_PATH) {
  return JSON.parse(await readFile(path, 'utf8'));
}

let writes = 0;
/** Write a JSON document whole: to a temporary file beside it, then a rename, which is atomic on one disk. */
export async function writeJsonAtomic(path, value) {
  const tmp = `${path}.${process.pid}.${++writes}.tmp`;
  await writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  await rename(tmp, path);
}
/** Write the state, refusing one that is not valid: the map trusts nothing else. */
export async function writeState(state, path = STATE_PATH) {
  const bad = validateState(state);
  if (bad.length) throw new Error(`refusing to write an invalid state: ${bad.slice(0, 5).join('; ')}`);
  await writeJsonAtomic(path, state);
}

export { TEAM_IDS };
