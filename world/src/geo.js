// The geography of the map, worked out from the facts of the land (land/facts.json, which the server hands over at
// /api/facts): the ground under a tile, the standing places around a spot, the quays. Pure arithmetic, no DOM.
// Nothing here knows an island by its name: what an island is for is its `kind`, what a spot is for is its `use`.
// The shapes and the arithmetic are the draft's (draft.js).

export const TW = 64, TH = 32;
const PAD_X = 120, PAD_TOP = 300, PAD_BOTTOM = 120; // sea around the tiles, in world pixels, with room above for the tallest tower
// Set by setFacts: the facts themselves, the side of the sea in tiles, the world's size in pixels, the islands.
export let facts = null, N = 0, WORLD_W = 0, WORLD_H = 0, ISLANDS = [];
let hub = null, seats = new Map();

/** Give the map the facts of the land. Everything below reads them. */
export function setFacts(f) {
  facts = f; N = f.sea.size; ISLANDS = f.islands;
  WORLD_W = N * TW + PAD_X * 2; WORLD_H = N * TH + PAD_TOP + PAD_BOTTOM;
  hub = ISLANDS.find((i) => i.kind === 'tavern') ?? ISLANDS[0];
  seats = new Map();
}

/** A position in tiles to world pixels: the top corner of that tile's diamond. A sprite's foot is TH / 2 lower. */
export const iso = (x, y) => [(x - y) * (TW / 2) + WORLD_W / 2, (x + y) * (TH / 2) + PAD_TOP];
/** World pixels back to tiles. */
export const uniso = (wx, wy) => {
  const a = (wx - WORLD_W / 2) / (TW / 2), b = (wy - PAD_TOP) / (TH / 2);
  return [(a + b) / 2, (b - a) / 2];
};
/** Where a sprite standing at a tile position touches the ground, in world pixels. */
export const foot = (x, y) => { const [wx, wy] = iso(x, y); return [wx, wy + TH / 2]; };

export const island = (id) => ISLANDS.find((i) => i.id === id);
/** The tavern's island and its table: where teams meet, and where every other island's quay looks. */
export const tablePlace = () => ({ island: hub.id, spot: spotFor(hub, 'table') });
export const teamFact = (id) => facts.teams.find((t) => t.id === id);
export const roleLabel = (role) => facts.roles[role]?.label ?? role;

/** A number in [0,1) from a tile, steady from one draw to the next. */
export const hash = (x, y, s = 0) => { const n = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return n - Math.floor(n); };

/** How far a point is inside an island: under 1 is land. The coast wobbles so that no island is a circle. */
export function depth(i, x, y) {
  const dx = x - i.cx, dy = y - i.cy, a = Math.atan2(dy, dx), ph = i.cx * 0.7 + i.cy * 1.3;
  return Math.hypot(dx, dy) / (i.r * (1 + i.wob * (0.12 * Math.sin(3 * a + ph) + 0.07 * Math.sin(5 * a + ph * 2))));
}

/** What the ground is at a tile position (whole or not): grass, sand, pool, shallow or deep, and whose it is. */
export function tile(x, y) {
  let best = 9, owner = null;
  for (const i of ISLANDS) { const d = depth(i, x + 0.5, y + 0.5); if (d < best) { best = d; owner = i; } }
  if (owner.pool) {
    // The lagoon inside the island: water, with a rim of sand.
    const d = Math.hypot(x + 0.5 - owner.cx - owner.pool.dx, y + 0.5 - owner.cy - owner.pool.dy) / owner.pool.r;
    if (d < 0.72) return { kind: 'pool', owner };
    if (d < 1) return { kind: 'sand', owner };
  }
  if (best < owner.grass) return { kind: 'grass', owner };
  if (best < 1) return { kind: 'sand', owner };
  if (best < owner.sea) return { kind: 'shallow', owner };
  return { kind: 'deep', owner: null };
}
export const isLand = (x, y) => { const k = tile(x, y).kind; return k === 'grass' || k === 'sand'; };
export const isSea = (x, y) => { const k = tile(x, y).kind; return k === 'shallow' || k === 'deep'; };

/** The island a point belongs to, counting its shallows and a little more, or null in the open sea. For clicks. */
export function islandAt(x, y) {
  let best = null, bestD = Infinity;
  for (const i of ISLANDS) { const d = depth(i, x + 0.5, y + 0.5) / (i.sea + 0.25); if (d < bestD) { bestD = d; best = i; } }
  return bestD < 1 ? best : null;
}

/** Where a thing of an island stands, in tiles. */
export const thingAt = (i, t) => [i.cx + t.dx, i.cy + t.dy];
/** A thing that hides what stands behind it: a building, or a prop drawn large. */
export const isBig = (t) => t.img.startsWith('buildings') || (t.scale ?? 1) >= 1.5;

// ---------------------------------------------------------------- spots

export const spotNames = (i) => Object.keys(i?.spots ?? {});
/** The name of an island's spot for a use; with no such spot, the island's first. */
export function spotFor(i, use) {
  const found = Object.entries(i.spots).find(([, s]) => s.use === use);
  return found ? found[0] : spotNames(i)[0];
}
/** A spot of an island by its name; an unknown name is the island's first spot. */
export const spotOf = (i, name) => i.spots[name] ?? i.spots[spotNames(i)[0]];
export const isPlace = (p) => Boolean(p && island(p.island)?.spots?.[p.spot]);

const firm = (x, y) => isLand(x, y) && isLand(x + 0.35, y) && isLand(x - 0.35, y) && isLand(x, y + 0.35) && isLand(x, y - 0.35);
/**
 * The standing places of a spot, in tiles: one for each agent of the land and one for the Patron. The facts may give
 * them (`seats`); otherwise the first is the spot itself and the others the nearest clear ground around it.
 */
export function seatsOf(islandId, spotName) {
  const key = `${islandId}/${spotName}`;
  if (seats.has(key)) return seats.get(key);
  const i = island(islandId), s = spotOf(i, spotName), wanted = facts.agents.length + 1;
  const found = (s.seats ?? [s.at]).map(([dx, dy]) => [i.cx + dx, i.cy + dy]);
  const things = i.things.map((t) => ({ at: thingAt(i, t), big: isBig(t) }));
  const apart = (x, y, d) => found.every(([sx, sy]) => Math.hypot(x - sx, y - sy) >= d);
  const clearOfThings = (x, y) => things.every(({ at: [tx, ty], big }) => {
    if (Math.hypot(x - tx, y - ty) < (big ? 1.6 : 0.8)) return false;
    // Not behind a building either, where nobody would see the agent.
    const behind = tx + ty - (x + y);
    return !(big && behind > 0 && behind < 5 && Math.abs(x - y - (tx - ty)) < 3.2);
  });
  // The best ground first; on an islet too small for that, any firm ground, then any ground at all.
  const rules = [(x, y) => firm(x, y) && apart(x, y, 0.95) && clearOfThings(x, y), (x, y) => firm(x, y) && apart(x, y, 0.8), (x, y) => isLand(x, y) && apart(x, y, 0.6)];
  for (const free of rules) for (let r = 0.7; r < 4.5 && found.length < wanted; r += 0.35) for (let k = 0; k < 12 && found.length < wanted; k++) {
    // Starting in front of the spot (towards the viewer) and turning from there.
    const a = Math.PI / 4 + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * (Math.PI / 6), x = found[0][0] + Math.cos(a) * r, y = found[0][1] + Math.sin(a) * r;
    if (free(x, y)) found.push([x, y]);
  }
  while (found.length < wanted) found.push(found[0]);
  seats.set(key, found);
  return found;
}
/**
 * Which standing place of a spot is whose. At a spot kept for a role, the agent of the island's own team with that
 * role stands at the spot itself and the others around it; elsewhere each has its place by its rank in the roster.
 */
export function seatIndex(islandId, spotName, { rank, role = null, home = false }) {
  if (!spotOf(island(islandId), spotName).role) return rank;
  return home && role === spotOf(island(islandId), spotName).role ? 0 : 1 + rank;
}
export const standAt = (islandId, spotName, seat) => { const all = seatsOf(islandId, spotName); return all[seat % all.length]; };
/** Every standing place of every spot: no tree is planted there. */
export function allStands() {
  const out = [];
  for (const i of ISLANDS) for (const spot of spotNames(i)) for (const [seat, at] of seatsOf(i.id, spot).entries()) out.push({ island: i.id, spot, seat, at });
  return out;
}

// ---------------------------------------------------------------- quays

// Where a boat lies at an island: on the water, on the side that looks at another island. Every island has one quay,
// facing the tavern; the tavern has a quay facing whoever comes. Slot 0 is the quay itself (a team's boat, the ship);
// the other slots lie beside it, on one side then the other, for skiffs.
export function quay(id, toward, extra = 1.9, side = 0) {
  const i = island(id), t = island(toward), a = Math.atan2(t.cy - i.cy, t.cx - i.cx);
  return [i.cx + Math.cos(a) * (i.r + extra) - Math.sin(a) * side, i.cy + Math.sin(a) * (i.r + extra) + Math.cos(a) * side];
}
function quayToward(id, other) {
  if (id !== hub.id) return hub.id;
  return other !== id ? other : ISLANDS.find((i) => i.id !== id).id;
}
export function mooring(id, other, slot = 0) {
  const toward = quayToward(id, other), side = (slot % 2 ? 1 : -1) * 1.4 * Math.ceil(slot / 2);
  // Out from the quay until the water is open on every side: a slot beside the quay can fall on a cape.
  for (let extra = 1.9; extra < 8; extra += 0.3) {
    const [x, y] = quay(id, toward, extra, side);
    if ([[0, 0], [0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]].every(([ox, oy]) => isSea(x + ox, y + oy))) return [x, y];
  }
  return quay(id, toward, 8, side);
}
/** Where one steps ashore from a boat moored at `m`: the first firm ground towards the island's centre. */
export function shoreOf(id, m) {
  const i = island(id), d = Math.hypot(i.cx - m[0], i.cy - m[1]), ux = (i.cx - m[0]) / d, uy = (i.cy - m[1]) / d;
  for (let s = 0; s < d; s += 0.1) {
    const x = m[0] + ux * s, y = m[1] + uy * s;
    if (isLand(x, y) && isLand(x + ux * 0.4, y + uy * 0.4)) return [x + ux * 0.4, y + uy * 0.4];
  }
  return [i.cx, i.cy];
}
