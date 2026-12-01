// The allowance: whether a session fits what is left of a team's day, and with which model and effort. Pure.

export const usd = (x) => `$${x.toFixed(2)}`;

/**
 * What a session of `kind` is granted when the team has `left` dollars today and wishes `wish` ({ model, effort },
 * from its desk/next.json). A session whose cap does not fit what is left is not started: { ok: false, reason }.
 * A kind with a model of its own (a turn at the table, a postcard) does not take the team's wish; otherwise the wish
 * is granted when the configuration knows its model and its effort, else the default is used. A session the team
 * `bought` with its coins ({ effort }, purse.mjs) is beyond the day's allowance, at the effort it was bought with.
 */
export function grant({ config, kind, wish, left, bought = null }) {
  const k = config.sessions[kind];
  if (!k) return { ok: false, reason: `there is no session of kind "${kind}"` };
  if (!bought && k.capUsd > left + 1e-9) return { ok: false, reason: `${usd(Math.max(0, left))} is left of today's ${usd(config.dailyCapUsd)}, and it may cost ${usd(k.capUsd)}` };
  const asked = k.model ? null : { model: wish?.model ?? null, effort: wish?.effort ?? null };
  const asAsked = asked !== null && config.models.includes(asked.model) && config.efforts.includes(asked.effort);
  return {
    ok: true, capUsd: k.capUsd, minutes: k.minutes, asked, asAsked,
    model: asAsked ? asked.model : k.model ?? config.defaultModel,
    effort: bought?.effort ?? (asAsked ? asked.effort : k.effort ?? config.defaultEffort),
    bought: Boolean(bought),
  };
}
