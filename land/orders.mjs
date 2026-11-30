// The king's orders. The map posts them, the server checks them with validateOrder and appends them to orders.jsonl,
// one JSON object per line; the launcher (today the simulator) carries them out and says so in the state. Pure.

export const ORDER_KINDS = ['petition.answer', 'decree', 'team.pause', 'team.resume', 'tavern.summon', 'tavern.dismiss', 'tavern.say'];
export const LIMITS = { decree: 600, say: 400, topic: 140 };

const clean = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim() : null);

/**
 * Check what the map posted. Returns { ok: true, order } with only the fields the kind allows, or
 * { ok: false, problems }. `teams` are the ids of the land's teams.
 *
 *   { kind: 'petition.answer', petition: id, answer: 'grant' | 'refuse' }
 *   { kind: 'decree', team, text }
 *   { kind: 'team.pause', team }   { kind: 'team.resume', team }
 *   { kind: 'tavern.summon', teams?: [team, ...], topic?: text }     no teams: all of them
 *   { kind: 'tavern.dismiss' }                                       send everyone home
 *   { kind: 'tavern.say', text }                                     the king speaks at the table
 */
export function validateOrder(body, { teams = ['amm', 'lend'] } = {}) {
  const problems = [];
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return { ok: false, problems: ['an order is a JSON object'] };
  if (!ORDER_KINDS.includes(body.kind)) return { ok: false, problems: [`kind must be one of: ${ORDER_KINDS.join(', ')}`] };
  const order = { kind: body.kind };
  const team = () => { if (teams.includes(body.team)) order.team = body.team; else problems.push(`team must be one of: ${teams.join(', ')}`); };
  const text = (key, max, required) => {
    const t = clean(body[key]);
    if (!t) { if (required) problems.push(`${key} must be a text`); else order[key] = null; return; }
    if (t.length > max) problems.push(`${key} is longer than ${max} characters`); else order[key] = t;
  };
  switch (body.kind) {
    case 'petition.answer':
      if (typeof body.petition === 'string' && body.petition.length > 0 && body.petition.length <= 80) order.petition = body.petition; else problems.push('petition must be the id of a petition');
      if (body.answer === 'grant' || body.answer === 'refuse') order.answer = body.answer; else problems.push('answer must be grant or refuse');
      break;
    case 'decree': team(); text('text', LIMITS.decree, true); break;
    case 'team.pause': case 'team.resume': team(); break;
    case 'tavern.summon':
      if (body.teams == null) order.teams = [...teams];
      else if (Array.isArray(body.teams) && body.teams.length > 0 && body.teams.every((t) => teams.includes(t))) order.teams = [...new Set(body.teams)];
      else problems.push(`teams must be a list of: ${teams.join(', ')}`);
      text('topic', LIMITS.topic, false);
      break;
    case 'tavern.dismiss': break;
    case 'tavern.say': text('text', LIMITS.say, true); break;
  }
  return problems.length ? { ok: false, problems } : { ok: true, order };
}

/** An order's id: the time it was recorded and a counter, so that ids sort in the order they were given. */
export const orderId = (nowMs, seq) => `o-${String(nowMs).padStart(13, '0')}-${String(seq % 10000).padStart(4, '0')}`;

/** A sentence for the map to show when an order was recorded. */
export function describeOrder(o) {
  switch (o.kind) {
    case 'petition.answer': return `${o.answer === 'grant' ? 'Grant' : 'Refuse'} petition ${o.petition}`;
    case 'decree': return `Decree to ${o.team}`;
    case 'team.pause': return `Pause ${o.team}`;
    case 'team.resume': return `Resume ${o.team}`;
    case 'tavern.summon': return `Summon ${o.teams.join(' and ')} to the tavern${o.topic ? `: ${o.topic}` : ''}`;
    case 'tavern.dismiss': return 'Send everyone home';
    case 'tavern.say': return 'Speak at the tavern';
    default: return o.kind;
  }
}
