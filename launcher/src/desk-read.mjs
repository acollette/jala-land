// What a team leaves on its desk for the launcher and the Patron, read as the team's desk/README.md describes it: the
// wishes of next.json, the day's recap, the petitions, its own view of its book, a question for a teammate and its
// answer, its program's call for a wake, what it buys with its coins. And how they enter the state. Pure: the files'
// text is given.

import { newPetition, PETITION_KINDS, VIEW_SHAPE } from '../../land/index.mjs';

const FIELD_MAX = 600, PETITION_MAX = 300, RECAPS_KEPT = 30, PETITIONS_KEPT = 100;
const trim = (s, max) => { const t = s.trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t; };
const text = (v) => (typeof v === 'string' ? v : null);

/** A team that has written no wish, or one that cannot be read, asks for nothing: the default session, and rest. */
export const NO_WISH = Object.freeze({ model: null, effort: null, tonight: 'rest', note: '' });

/** desk/next.json: { model, effort, tonight, note }. */
export function parseWish(json) {
  let w;
  try { w = JSON.parse(json); } catch { return NO_WISH; }
  if (w === null || typeof w !== 'object') return NO_WISH;
  return { model: text(w.model), effort: text(w.effort), tonight: text(w.tonight)?.trim() || NO_WISH.tonight, note: trim(text(w.note) ?? '', FIELD_MAX) };
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isTexts = (list) => Array.isArray(list) && list.every((t) => typeof t === 'string');

/**
 * desk/view.json: what the team says of its own book (land/README.md, "A team's own view"), cut to the land's sizes.
 * A file that is not as described is null as a whole: no field of it is half trusted.
 */
export function parseView(json) {
  let v;
  try { v = JSON.parse(json); } catch { return null; }
  const S = VIEW_SHAPE, at = isObject(v) && typeof v.updatedAt === 'string' ? Date.parse(v.updatedAt) : NaN;
  if (Number.isNaN(at) || typeof v.summary !== 'string' || !isTexts(v.watching) || !Array.isArray(v.positions)) return null;
  if (!v.positions.every((p) => isObject(p) && isTexts(S.positionFields.map((f) => p[f])))) return null;
  return {
    updatedAt: new Date(at).toISOString(),
    summary: trim(v.summary, S.summary),
    positions: v.positions.slice(0, S.positions).map((p) => Object.fromEntries(S.positionFields.map((f) => [f, trim(p[f], S.text)]))),
    watching: v.watching.slice(0, S.watching).map((w) => trim(w, S.text)),
  };
}

const HEADING = /^\s*(?:#+\s*)?(?:\*\*|__)?\s*(did|discussed|plan)\b\s*(?:\*\*|__)?\s*[:.–—-]?\s*(?:\*\*|__)?\s*(.*)$/i;

/**
 * desk/recap/YYYY-MM-DD.md: the three headings Did, Discussed, Plan, each with its lines as written, trimmed to a
 * sane length. A recap without these headings is kept whole under "did" rather than lost.
 */
export function parseRecap(day, markdown) {
  const parts = { did: [], discussed: [], plan: [] };
  let current = null;
  for (const line of markdown.split('\n')) {
    const heading = HEADING.exec(line);
    if (heading) { current = heading[1].toLowerCase(); if (heading[2].trim()) parts[current].push(heading[2]); } else if (current) parts[current].push(line);
  }
  if (current === null) parts.did = [markdown];
  return { day, did: trim(parts.did.join('\n'), FIELD_MAX), discussed: trim(parts.discussed.join('\n'), FIELD_MAX), plan: trim(parts.plan.join('\n'), FIELD_MAX) };
}

/** desk/petitions/NNN-short-title.md: its first line gives the kind and what is asked. A kind the land does not know is `other`. */
export function parsePetition(markdown) {
  const first = (markdown.split('\n').find((l) => l.trim()) ?? '').replace(/^[\s#>*_`-]+/, '').replace(/^kind\s*[:=]?\s*/i, '');
  const word = /^[`*_"']*([a-z]+)[`*_"']*\s*[:.,–—-]*\s*(.*)$/i.exec(first), kind = word ? word[1].toLowerCase() : null;
  return PETITION_KINDS.includes(kind) ? { kind, text: trim(word[2] || first, PETITION_MAX) } : { kind: 'other', text: trim(first, PETITION_MAX) };
}

// A day's recap as the state holds it: what the desk's file says, and under "discussed" what was said of the day's talks.
const told = (talk) => `At the table: ${talk}`;
const withTalks = (recap, talks) => ({ ...recap, discussed: [recap.discussed, ...talks.map(told)].filter(Boolean).join('\n'), ...(talks.length ? { talks } : {}) });

/** The recaps read from a team's desk become the team's recaps in the state; what was said of a day's talks stays. */
export function mergeRecaps(team, recaps) {
  for (const recap of recaps) {
    const k = team.recaps.findIndex((r) => r.day === recap.day), entry = withTalks(recap, k >= 0 ? team.recaps[k].talks ?? [] : []);
    if (k >= 0) team.recaps[k] = entry; else team.recaps.push(entry);
  }
  team.recaps.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  team.recaps.splice(0, Math.max(0, team.recaps.length - RECAPS_KEPT));
}

/** A summary of a talk (three lines at most) is added to the team's recap of that day, which is made if there is none yet. */
export function addTalkSummary(team, day, summary) {
  const talk = trim(summary.split('\n').filter((l) => l.trim()).slice(0, 3).join(' '), FIELD_MAX);
  if (!talk) return;
  if (!team.recaps.some((r) => r.day === day)) mergeRecaps(team, [{ day, did: '', discussed: '', plan: '' }]);
  const recap = team.recaps.find((r) => r.day === day);
  recap.talks = [...(recap.talks ?? []), talk];
  recap.discussed = [recap.discussed, told(talk)].filter(Boolean).join('\n');
}

/** The petition files of a team's desk that the state does not hold yet become petitions waiting for the Patron. */
export function mergePetitions(state, facts, teamId, files, t) {
  for (const { name, markdown } of files) {
    const id = `${teamId}-${name.replace(/\.md$/, '')}`;
    if (!state.petitions.some((p) => p.id === id)) state.petitions.push(newPetition(facts, { id, team: teamId, ...parsePetition(markdown) }, t));
  }
  // The oldest answered ones leave when the list grows too long; one that waits is never dropped.
  while (state.petitions.length > PETITIONS_KEPT) {
    const k = state.petitions.findIndex((p) => p.state !== 'waiting');
    if (k < 0) break;
    state.petitions.splice(k, 1);
  }
}

/** Where an agent leaves a question for a teammate within a work turn, and where the teammate answers; how long each may be. */
export const ASK_FILE = 'desk/ask.json', ANSWER_FILE = 'desk/answer.json', ASK_MAX = 1500;
const said = (v) => (typeof v === 'string' && v.trim() ? trim(v, ASK_MAX) : null);
const json = (text) => { try { const v = JSON.parse(text); return isObject(v) ? v : null; } catch { return null; } };

/** desk/ask.json: { to, text }, `to` a teammate's id or role. Null when it is not that. */
export function parseAsk(text) {
  const a = json(text), to = said(a?.to), question = said(a?.text);
  return to && question ? { to, text: question } : null;
}

/** desk/answer.json: { text }. Null when it is not that. */
export const parseAnswer = (text) => said(json(text)?.text);

/** Where a team's program asks for its decider to be woken (wake.mjs), and how long its reason may be. */
export const WAKE_FILE = 'desk/wake.json', WAKE_MAX = 500;

/** desk/wake.json: { reason }, cut to WAKE_MAX. Null when it is not that. */
export function parseWake(text) {
  const reason = json(text)?.reason;
  return typeof reason === 'string' && reason.trim() ? trim(reason, WAKE_MAX) : null;
}

/** Where a session leaves what the team buys with its coins (purse.mjs), and how long a purchase's note may be. */
export const BUY_FILE = 'desk/buy.json', BUY_NOTE_MAX = 300;

/**
 * desk/buy.json: one purchase { item, for, note } or a list of them, `for` and `note` optional. Null when it is not
 * that: no purchase of it is half trusted.
 */
export function parseBuys(text) {
  let v;
  try { v = JSON.parse(text); } catch { return null; }
  const list = Array.isArray(v) ? v : [v];
  const one = (b) => (isObject(b) && said(b.item) && (b.for === undefined || said(b.for)) && (b.note === undefined || typeof b.note === 'string')
    ? { item: b.item.trim(), for: b.for === undefined ? null : b.for.trim(), note: trim(b.note ?? '', BUY_NOTE_MAX) } : null);
  const buys = list.map(one);
  return buys.length && buys.every(Boolean) ? buys : null;
}

/** A decree as the file the team reads, and where it is in the team's repository: desk/decrees/<its order's id>.md. */
export const decreeFile = (decree, when) => `# The Patron's decree of ${when}\n\n${decree.text.trim()}\n`;
export const decreePath = (decree) => `desk/decrees/${String(decree.id).replace(/[^A-Za-z0-9._-]/g, '_')}.md`;
