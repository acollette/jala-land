// A petition's life in a state of the land: asked by a team, answered by the Patron, or, for a contract, usable by
// itself after the declared delay. Pure steps over a state.

const iso = (ms) => new Date(ms).toISOString();
const ANSWERS = { grant: 'granted', refuse: 'refused' };

/** A team's new petition, waiting for the Patron. A contract is usable after the declared delay unless he refuses it. */
export function newPetition(facts, { id, team, kind, text }, t) {
  return { id, team, kind, text, time: iso(t), usableAt: kind === 'contract' ? iso(t + facts.life.contractUsableAfterHours * 3600000) : null, state: 'waiting' };
}

/** The answer (`grant` or `refuse`) given by `by` to a petition. Returns the petition, or null if nothing was answered. */
export function answerPetition(state, id, answer, t, by) {
  const p = state.petitions.find((q) => q.id === id), to = ANSWERS[answer];
  if (!p || !to) return null;
  p.state = to; p.answeredAt = iso(t); p.by = by;
  return p;
}

/** A contract nobody refused is usable after its delay. */
export function grantByDelay(state, t) {
  for (const p of state.petitions) if (p.state === 'waiting' && p.usableAt && Date.parse(p.usableAt) <= t) answerPetition(state, p.id, 'grant', t, 'delay');
}
