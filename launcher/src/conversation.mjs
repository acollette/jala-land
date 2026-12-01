// A conversation between agents (a night at the tavern, a sailing trip, a summons by the Patron), one mechanism: the
// speakers take turns for a declared number of rounds, each turn one small session whose answer is the speaker's
// line; then each takes home what it keeps. The talk in progress is in the launcher's notebook (state.launcher.talk)
// and its lines in the state's conversation. Pure steps over a state.

const LINES_KEPT = 60, TALKS_REMEMBERED = 30;
export const LINE_MAX = 900;
const iso = (ms) => new Date(ms).toISOString();

/**
 * The launcher's notebook in the state: since when it has run this land, the talk in progress, the talks already
 * held, the night everyone was sent home.
 */
export const notebook = (state) => (state.launcher ??= { since: state.updatedAt, talk: null, talked: [], sentHome: null });

/**
 * Tell an agent something at the top of its next session (a question not passed on, a wake refused): kept in the
 * notebook (state.launcher.notices) until then, the latest one `about` each thing.
 */
export function tell(state, agentId, about, text) {
  const notices = (notebook(state).notices ??= {});
  notices[agentId] = { ...notices[agentId], [about]: text };
}

/** What an agent is to be told, once, or null. */
export function noticeOf(state, agentId) {
  const notices = notebook(state).notices, said = Object.values(notices?.[agentId] ?? {});
  if (notices) delete notices[agentId];
  return said.length ? said.join(' ') : null;
}

/** The id of the talk a summons calls for. */
export const summonsTalk = (state) => (state.tavern.summons ? `summons@${state.tavern.summons.time}` : null);

/** Open a talk. What the Patron said while the speakers were on their way stays, and the first speaker hears it. */
export function openTalk(state, facts, { id, kind, place, speakers, topic, until, day }, rounds) {
  const lines = state.tavern.conversation;
  let from = lines.length;
  while (from > 0 && lines[from - 1].who === facts.patron.id) from--;
  state.tavern.conversation = lines.slice(from);
  state.tavern.topic = topic;
  notebook(state).talk = { id, kind, place, speakers, topic, day, until, turn: 0, turns: rounds * speakers.length, phase: 'talking', took: [] };
}

/** Whose turn it is. */
export const speakerAt = (talk) => talk.speakers[talk.turn % talk.speakers.length];

/** A line said at the table, by an agent or by the Patron. */
export function addLine(state, who, text, t) {
  const said = text.trim();
  if (!said) return;
  state.tavern.conversation.push({ who, text: said.length > LINE_MAX ? `${said.slice(0, LINE_MAX - 1)}…` : said, time: iso(t) });
  state.tavern.conversation.splice(0, Math.max(0, state.tavern.conversation.length - LINES_KEPT));
}

/** The Patron speaks: his line is in the conversation, he sits at the table, and the talk lasts until someone has answered. */
export function patronSpeaks(state, facts, text, t) {
  const talk = notebook(state).talk, patron = facts.patron.id;
  addLine(state, patron, text, t);
  if (!state.tavern.table.includes(patron)) state.tavern.table.push(patron);
  if (talk?.phase === 'talking') talk.turns = Math.max(talk.turns, talk.turn + 1);
}

/** The talk is over: it is remembered as held, and the summons that called it is no longer in force. */
export function endTalk(state) {
  const book = notebook(state), talk = book.talk;
  if (!talk) return;
  if (talk.id === summonsTalk(state)) state.tavern.summons = null;
  book.talked = [...book.talked, talk.id].slice(-TALKS_REMEMBERED);
  book.talk = null;
}

/** The Patron sends everyone home: the talk ends where it is, the summons too, and tonight's table stays empty. */
export function sendHome(state, facts, day) {
  endTalk(state);
  state.tavern.summons = null;
  state.tavern.table = state.tavern.table.filter((who) => who !== facts.patron.id);
  notebook(state).sentHome = day;
}
