// The owner's answer to a team's proposed contract, checked before the map's server passes it on to the signer, and a
// team's book as the signer gives it, cut to what the map shows. Pure: the facts and the signer's answer are given.

/** `{ team, chain, address }` from the page: a team and a chain of the land's facts, and an address. */
export function checkContract(body, facts) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, problems: ['the body is not an object'] };
  const problems = [];
  if (!facts.teams.some((t) => t.id === body.team)) problems.push('no such team in the land\'s facts');
  if (!facts.chains.some((c) => c.name === body.chain)) problems.push('no such chain in the land\'s facts');
  if (typeof body.address !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(body.address)) problems.push('the address is not 0x and 40 hex digits');
  return problems.length ? { ok: false, problems } : { ok: true, contract: { team: body.team, chain: body.chain, address: body.address } };
}

/** The signer's answer to GET /v1/:team/book: each entry with its chain by its name and its usableAt (seconds) as an ISO time. */
export function bookView(answer, chains) {
  if (!Array.isArray(answer?.entries)) throw new Error('the signer\'s book is not one the map can read');
  const name = (id) => chains.find((c) => c.id === id)?.name ?? String(id);
  return {
    paused: typeof answer.paused === 'boolean' ? answer.paused : null,
    entries: answer.entries.map((x) => ({
      state: x.state, chain: name(x.chainId), address: x.address, label: x.label ?? '', reason: x.reason ?? '',
      usableAt: Number.isFinite(x.usableAt) ? new Date(x.usableAt * 1000).toISOString() : null,
    })),
  };
}
