// The Patron's orders, carried out on the state: the plain ones as the land does them (a petition's answer, a decree,
// a pause, a resume), and those the launcher runs: about the table (a summons, a dismissal, a line he says), and a
// call to work (call.mjs).
// Pure steps over a state; an order the launcher does not know changes nothing but the count.

import { carryOut, markCarriedOut, landDay } from '../../land/index.mjs';
import { patronSpeaks, sendHome } from './conversation.mjs';
import { callGiven } from './call.mjs';

/** Carry out one order at the land's time `now`. Returns what was done, in words, or null when it was left alone. */
export function applyOrder(state, order, { facts, now }) {
  let done = carryOut(state, order, now, facts);
  if (order.kind === 'petition.answer' && done) {
    // The team is told by a decree on its desk. A contract's answer is the signer's to act on: it is only recorded.
    const p = state.petitions.find((q) => q.id === order.petition);
    if (p.kind !== 'contract') carryOut(state, { id: order.id, kind: 'decree', team: p.team, text: `Your petition (${p.kind}: ${p.text}) is ${p.state}.` }, now, facts);
  } else if (order.kind === 'tavern.summon') {
    const teams = (order.teams ?? Object.keys(state.teams)).filter((id) => state.teams[id]), topic = typeof order.topic === 'string' ? order.topic : null;
    if (teams.length) { state.tavern.summons = { teams, topic, time: new Date(now).toISOString() }; done = `summoned ${teams.join(' and ')}`; }
  } else if (order.kind === 'tavern.dismiss') { sendHome(state, facts, landDay(facts, now)); done = 'everyone sent home'; }
  else if (order.kind === 'tavern.say' && typeof order.text === 'string') { patronSpeaks(state, facts, order.text, now); done = 'the Patron spoke'; }
  else if (order.kind === 'team.call' && state.teams[order.team]) done = callGiven(state, order, now);
  markCarriedOut(state, order);
  return done;
}
