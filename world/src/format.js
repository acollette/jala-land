// How the land's figures and people are written. An unknown figure is "–", never zero.

import { island, teamFact, roleLabel } from './geo.js';

export const DASH = '–';

/** A return given as a fraction (0.0042) written as "+0.42 %". Small figures keep a third decimal. */
export function pct(x) {
  if (x == null || !Number.isFinite(x)) return DASH;
  const p = x * 100, digits = Math.abs(p) < 0.1 ? 3 : 2;
  return `${p < 0 ? '−' : '+'}${Math.abs(p).toFixed(digits)} %`;
}
export const usd = (x) => (x == null || !Number.isFinite(x) ? DASH : `$${x.toFixed(2)}`);
/** A team's coins (its purse, purse.js): "12.40 coins", or a dash when unknown. */
export const coins = (x) => (x == null || !Number.isFinite(x) ? DASH : `${x.toFixed(2)} coin${x === 1 ? '' : 's'}`);

/** What is written over an agent's head: its name when it has one, else its team and role as the facts word them. */
export const agentLabel = (agent) => agent.name ?? `${teamFact(agent.team)?.short ?? agent.team} ${roleLabel(agent.role)}`;
/** Who sits or speaks at the tavern: an agent, or the Patron as the facts name him. */
export const speakerLabel = (who, agents, patron) => (who === patron.id ? patron.name : agents[who] ? agentLabel(agents[who]) : String(who));

const titleCase = (s) => s.toLowerCase().replace(/(^|[\s'])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace("'S", "'s");
export const islandName = (id) => { const i = island(id); return i ? titleCase(i.name).replace(/^The /, 'the ') : String(id); };

/** Where an agent is, in words. */
export function placeText(where, agents) {
  if (where.kind === 'travelling') {
    const others = (where.with ?? []).map((id) => (agents[id] ? agentLabel(agents[id]) : id));
    return `sailing from ${islandName(where.from.island)} to ${islandName(where.to.island)}${others.length ? ` with ${others.join(' and ')}` : ''}`;
  }
  return `at the ${where.spot}, ${islandName(where.island)}`;
}

/** The mark of a day or a week against its benchmark: 'ahead', 'behind' or 'unknown'. A verdict, once given, rules. */
export function standing(period) {
  if (period.verdict === 'positive') return 'ahead';
  if (period.verdict === 'negative') return 'behind';
  if (period.return == null || period.benchmark == null) return 'unknown';
  return period.return > period.benchmark ? 'ahead' : 'behind';
}

/**
 * The lines of a team's plaque under its island's name: the value is the judge's (`judged`, its entry in judge.json,
 * or null), the coins the team's purse's.
 */
export function plaqueLines(team, judged) {
  return [
    { text: `value ${usd(judged?.value ?? null)}`, mark: 'plain' },
    { text: `day ${pct(team.day.return)}  ·  benchmark ${pct(team.day.benchmark)}`, mark: standing(team.day) },
    { text: `week ${pct(team.week.return)}  ·  benchmark ${pct(team.week.benchmark)}`, mark: standing(team.week) },
    { text: `purse ${coins(team.purse?.coins ?? null)}`, mark: 'plain' },
  ];
}

export const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** What a live session is doing, in a few words: its current tool, else its last line. Null when there is nothing. */
export function sessionLine(session, max = 34) {
  if (!session) return null;
  const tool = session.pendingTool?.name ?? (typeof session.pendingTool === 'string' ? session.pendingTool : null) ?? session.lastTool;
  let text = null;
  if (tool) text = session.lastToolInput ? `${tool}: ${session.lastToolInput}` : String(tool);
  else if (session.lastMessage) text = String(session.lastMessage);
  if (!text) return null;
  text = text.replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** The sessions that are live, by session id. A session is live when claude-ville lists it and saw it move lately. */
export const LIVE_WINDOW_MS = 120000;

/**
 * What an agent's session is doing now, or null. The land says it itself when its writer follows the sessions: the
 * agent's `activity` in the state ({ tool, text, at }, `at` in the land's time), taken when it is recent. Otherwise
 * (a state without it, or one that says nothing now) it is what claude-ville observed of the agent's session, if anything.
 */
export function workOf(agent, live, landNow) {
  const a = agent?.activity, at = a ? Date.parse(a.at) : NaN;
  if (Number.isFinite(at) && landNow - at <= LIVE_WINDOW_MS) return { lastTool: a.tool ?? null, lastToolInput: a.tool ? a.text ?? null : null, lastMessage: a.tool ? null : a.text ?? null };
  return agent?.session ? live.get(agent.session) ?? null : null;
}
/** Does the land itself say what its agents are doing? Then an agent without activity is resting, whether or not claude-ville answers. */
export const tellsActivity = (state) => Object.values(state?.agents ?? {}).some((a) => a.activity !== undefined);
export function liveSessions(payload, now) {
  const live = new Map();
  if (!payload || payload.available === false || !Array.isArray(payload.sessions)) return live;
  for (const s of payload.sessions) {
    if (!s?.sessionId || s.sessionEndedAt) continue;
    if (Number.isFinite(s.lastActivity) && now - s.lastActivity > LIVE_WINDOW_MS) continue;
    live.set(String(s.sessionId), s);
  }
  return live;
}
