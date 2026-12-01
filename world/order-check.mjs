// Checking one of the Patron's orders before it is recorded. The orders the land accepts are declared in its facts
// (`orders`: one entry per kind, one entry per field with what it is); this is the one reading of that declaration.
// Pure.

const clean = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim() : '');

// What a field can be: each returns the value to record, or throws the sentence that says what is wrong.
const FIELDS = {
  id: (v) => { if (typeof v !== 'string' || !v || v.length > 80) throw 'must be an id'; return v; },
  choice: (v, f) => { if (!f.of.includes(v)) throw `must be one of: ${f.of.join(', ')}`; return v; },
  team: (v, f, teams) => { if (!teams.includes(v)) throw `must be one of: ${teams.join(', ')}`; return v; },
  teams: (v, f, teams) => { if (!Array.isArray(v) || !v.length || !v.every((t) => teams.includes(t))) throw `must be a list of: ${teams.join(', ')}`; return [...new Set(v)]; },
  text: (v, f) => { const t = clean(v); if (!t) throw 'must be a text'; if (t.length > f.max) throw `is longer than ${f.max} characters`; return t; },
};

/**
 * Check what the map posted against the declared orders. `spec` is the facts' `orders`, `teams` the ids of the
 * land's teams. Returns { ok: true, order } holding only the declared fields, or { ok: false, problems }.
 */
export function checkOrder(body, spec, teams) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return { ok: false, problems: ['an order is a JSON object'] };
  const fields = Object.hasOwn(spec, body.kind) ? spec[body.kind] : null;
  if (!fields) return { ok: false, problems: [`kind must be one of: ${Object.keys(spec).join(', ')}`] };
  const order = { kind: body.kind }, problems = [];
  for (const [name, field] of Object.entries(fields)) {
    const given = body[name], absent = given === undefined || given === null || (field.is === 'text' && !clean(given));
    if (absent && field.optional) continue;
    try { order[name] = FIELDS[field.is](given, field, teams); } catch (why) { problems.push(`${name} ${why}`); }
  }
  return problems.length ? { ok: false, problems } : { ok: true, order };
}

/** An order's id: the time it was recorded and a counter, so that ids sort in the order they were given. */
export const orderId = (nowMs, seq) => `o-${String(nowMs).padStart(13, '0')}-${String(seq % 10000).padStart(4, '0')}`;
