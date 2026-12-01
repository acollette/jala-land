/**
 * The owner's 75 % rule (docs/decisions.md: "the signer pauses a team whose wallet is worth less than 75 % of what the
 * owner put in"): the signer does not value wallets, so the judge asks it to pause the team, once each time the value
 * falls under the line. A team the owner resumes while still under is left to him until it has been above again. Pure.
 */

export const PAUSE_UNDER = 0.75;

/** `asked`: whether the judge already asked since the value last stood above the line. Returns the pause's reason when it is to be asked now. */
export function pauseStep(o: { value: number | null; funded: number | null; paused: boolean | null; asked: boolean }): { asked: boolean; ask: string | null } {
  if (o.value === null || o.funded === null || !(o.funded > 0)) return { asked: o.asked, ask: null }; // unknown: nothing changes
  if (o.value >= PAUSE_UNDER * o.funded) return { asked: false, ask: null };
  if (o.asked || o.paused === true) return { asked: true, ask: null };
  if (o.paused === null) return { asked: false, ask: null }; // the signer is not reachable: asked at the next reading
  return { asked: false, ask: `the judge values the wallet at $${o.value.toFixed(2)}, under ${PAUSE_UNDER * 100} % of the $${o.funded.toFixed(2)} the owner put in` };
}
