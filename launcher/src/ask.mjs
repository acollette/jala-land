// A question between teammates within a work turn. At the end of its work an agent may leave one question for a
// teammate (desk/ask.json); the teammate is woken at once for a short session of kind `answer`, which resumes its own
// session of this turn if it had one, and answers in desk/answer.json; then the asker's session is resumed with the
// answer, also as a session of kind `answer`, and it may ask again: `askRounds` questions a turn at most. The
// exchange in progress is in the launcher's notebook (state.launcher.asks, by team), and a question that was not
// passed on is told to its agent at its next session (conversation.mjs, `tell`). A wake (wake.mjs) is a turn of its
// own here, like a work turn. Pure steps over a state.

import { agentsOf } from '../../land/index.mjs';
import { notebook, tell } from './conversation.mjs';
import { parseAsk, parseAnswer, ASK_FILE } from './desk-read.mjs';

/** The turn a session belongs to (its slot), or null: a work turn of the schedule, a wake, or an exchange in one. */
const turnOf = (spec) => spec.ask?.turn ?? ((spec.kind === 'work' && spec.part) || spec.kind === 'wake' ? spec.slot : null);

/** A team's exchange in a turn: the questions each agent asked, each agent's last session that ended well, the session to start. */
function exchangeOf(state, teamId, turn) {
  const asks = (notebook(state).asks ??= {});
  if (asks[teamId]?.turn !== turn) asks[teamId] = { turn, rounds: {}, last: {}, next: null };
  return asks[teamId];
}

/**
 * A session has ended (`well`: whether it ended well); `desk` is what was taken off its team's desk, { ask, answer },
 * texts (one not there is missing). Its session is remembered for its turn; an answer goes back to the asker; a
 * question to the teammate it names, when it was asked at the end of the asker's own work and the asker has
 * questions left.
 */
export function askEnded(state, { facts, config }, spec, well, desk) {
  const turn = turnOf(spec), ex = turn ? exchangeOf(state, spec.team, turn) : null;
  if (ex && well) ex.last[spec.agent] = spec.sessionId;
  if (spec.part === 'answer') ex.next = { ...spec.ask, part: 'resume', answer: parseAnswer(desk.answer) };
  if (!desk.ask) return;
  const refuse = (why) => tell(state, spec.agent, 'ask', `Your last question (${ASK_FILE}) was not passed on: ${why}.`);
  if (!ex || spec.part === 'answer') return refuse('a question is read only at the end of your own work in a work turn');
  if (!well) return refuse('your session did not end well');
  const ask = parseAsk(desk.ask), mates = agentsOf(facts, spec.team).filter((a) => a.id !== spec.agent), to = mates.find((a) => a.id === ask?.to || a.role === ask?.to);
  if (!to) return refuse(`it must be { "to": "<a teammate's id or role>", "text": "<the question>" }, to one of ${mates.map((a) => a.id).join(', ') || 'nobody: you have no teammate'}`);
  const round = (ex.rounds[spec.agent] ?? 0) + 1;
  if (round > config.askRounds) return refuse(`you had asked ${config.askRounds} question${config.askRounds === 1 ? '' : 's'} in this turn already`);
  ex.rounds[spec.agent] = round;
  ex.next = { turn, day: spec.day, part: 'answer', asker: spec.agent, to: to.id, question: ask.text, round, answer: null };
}

/**
 * The session a team's exchange calls for now, as a candidate of the tick ({ agent, kind, part, slot, ask, resume }),
 * or null. `resume` is the session of this turn to resume, or null for a fresh one. One left from another day is dropped.
 */
export function askStep(state, teamId, day) {
  const ex = notebook(state).asks?.[teamId], step = ex?.next;
  if (!step) return null;
  if (step.day !== day) { ex.next = null; return null; }
  const agent = step.part === 'answer' ? step.to : step.asker;
  return { agent, kind: 'answer', part: step.part, slot: `${ex.turn}/ask:${step.asker}#${step.round}${step.part === 'resume' ? '/resume' : ''}`, ask: step, resume: ex.last[agent] ?? null };
}

/** An exchange's session is given once: it was started, or it could not be paid and the exchange ends. */
export const askTaken = (state, teamId) => { notebook(state).asks[teamId].next = null; };
