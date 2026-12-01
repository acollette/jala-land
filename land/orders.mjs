// The Patron's orders that change only the land's record: a petition's answer, a decree, a pause, a resume. Whoever
// carries the orders out (the launcher, the simulator) does these the same way; the orders about the tavern depend
// on who runs the table and stay with them. Pure steps over a state.

import { answerPetition } from './petitions.mjs';

const KEPT_DECREES = 50;

/**
 * Carry out one such order at the land's time `t`. Returns what was done, in words, or null when the order is of
 * another kind or names nothing known.
 */
export function carryOut(state, order, t, facts) {
  const team = state.teams[order.team];
  if (order.kind === 'petition.answer') {
    const p = answerPetition(state, order.petition, order.answer, t, facts.patron.id);
    return p ? `petition ${p.id} ${p.state}` : null;
  }
  if (order.kind === 'decree' && team && typeof order.text === 'string') {
    state.decrees.push({ id: order.id, team: order.team, text: order.text, time: new Date(t).toISOString(), readAt: null });
    if (state.decrees.length > KEPT_DECREES) state.decrees.shift();
    return `decree recorded for ${order.team}`;
  }
  if (order.kind === 'team.pause' && team) { team.status = 'paused'; return `${order.team} paused`; }
  if (order.kind === 'team.resume' && team) { team.status = 'working'; return `${order.team} resumed`; }
  return null;
}

/** The state remembers the last order carried out, so that the map can say it was done and no order is done twice. */
export function markCarriedOut(state, order) {
  state.orders = { lastCarriedOut: order.id, count: state.orders.count + 1 };
}
