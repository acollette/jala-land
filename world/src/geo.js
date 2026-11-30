// The geography of Jala Land: the islands, what stands on them, the named spots where an agent can be, the quays.
// Pure data and arithmetic, no DOM: the map draws from it, the land's validator and the simulator read it from Node.
// The islands, their shapes and everything standing on them are the draft the owner validated (draft.js); only the
// named spots and the quays' slots are new.

export const TW = 64, TH = 32, N = 84;
export const PAD_X = 120, PAD_TOP = 300, PAD_BOTTOM = 120;
export const WORLD_W = N * TW + PAD_X * 2, WORLD_H = N * TH + PAD_TOP + PAD_BOTTOM;

/** A position in tiles to world pixels: the top corner of that tile's diamond. A sprite's foot is TH / 2 lower. */
export const iso = (x, y) => [(x - y) * (TW / 2) + WORLD_W / 2, (x + y) * (TH / 2) + PAD_TOP];
/** World pixels back to tiles. */
export const uniso = (wx, wy) => {
  const a = (wx - WORLD_W / 2) / (TW / 2), b = (wy - PAD_TOP) / (TH / 2);
  return [(a + b) / 2, (b - a) / 2];
};
/** Where a sprite standing at a tile position touches the ground, in world pixels. */
export const foot = (x, y) => { const [wx, wy] = iso(x, y); return [wx, wy + TH / 2]; };

// `r` is the radius in tiles; `grass` is how far the grass reaches towards the coast (the rest is beach); `sea` is how
// far the shallows reach; `wob` is how ragged the coast is; `sand` and `green` name the island's ground; `wood` is how
// thickly it is planted and `trees` with what; `pool` is a lagoon inside the island. `kind` says what the island is
// for: a team's home, the tavern, the king's rock, or a touristic island.
export const ISLANDS = [
  { id: 'amm', kind: 'team', name: 'LAGOON ISLE', sub: 'the AMM team', cx: 18, cy: 60, r: 10, grass: 0.74, sea: 1.5, wob: 1.3, sand: 'white', green: 'lush', wood: 0.16, pool: { dx: 2.4, dy: 4.8, r: 3.3 }, trees: ['palm.a', 'palm.b', 'palm.a', 'bush'] },
  { id: 'lend', kind: 'team', name: 'GRANARY ISLE', sub: 'the lending team', cx: 60, cy: 22, r: 9, grass: 0.9, sea: 1.22, wob: 0.8, sand: 'volcanic', green: 'jungle', wood: 0.34, trees: ['bush', 'palm.b', 'tree.oak.large', 'bush', 'tree.maple.large', 'palm.a'] },
  { id: 'tavern', kind: 'tavern', name: 'THE TAVERN', sub: 'where a good day ends', cx: 36, cy: 38, r: 4.6, grass: 0.74, sea: 1.36, wob: 1, sand: 'white', green: 'lush', wood: 0.2, trees: ['palm.a', 'palm.b', 'bush'] },
  { id: 'king', kind: 'king', name: "KING'S ROCK", sub: 'petitions and decrees', cx: 22, cy: 14, r: 4.2, grass: 0.88, sea: 1.2, wob: 1.4, sand: 'rock', green: 'lush', wood: 0.2, trees: ['palm.b', 'tree.pine.tall', 'bush'] },
  { id: 'scrolls', kind: 'touristic', name: 'ISLE OF SCROLLS', sub: 'to read for pleasure', cx: 8, cy: 34, r: 3.8, grass: 0.82, sea: 1.3, wob: 1, sand: 'white', green: 'jungle', wood: 0.3, trees: ['palm.a', 'bush', 'tree.maple.large'] },
  { id: 'light', kind: 'touristic', name: 'LIGHTHOUSE ROCK', sub: 'to look far', cx: 44, cy: 8, r: 3, grass: 0.5, sea: 1.4, wob: 1.5, sand: 'rock', green: 'lush', wood: 0.2, trees: ['palm.a'] },
  { id: 'meadow', kind: 'touristic', name: 'WINDMILL MEADOW', sub: 'to rest', cx: 64, cy: 54, r: 4.8, grass: 0.9, sea: 1.25, wob: 0.8, sand: 'white', green: 'lush', wood: 0.14, trees: ['palm.a', 'bush', 'palm.b'] },
  { id: 'market', kind: 'touristic', name: 'MARKET ISLE', sub: 'to stroll', cx: 74, cy: 43, r: 3.4, grass: 0.6, sea: 1.45, wob: 1, sand: 'white', green: 'lush', wood: 0.3, trees: ['palm.a', 'palm.b'] },
  { id: 'reef', kind: 'touristic', name: 'WRECK REEF', sub: 'a sailing trip', cx: 46, cy: 76, r: 2.4, grass: 0.2, sea: 2, wob: 1.8, sand: 'white', green: 'lush', wood: 0.5, trees: ['palm.b'] },
];
export const island = (id) => ISLANDS.find((i) => i.id === id);
export const ISLAND_IDS = ISLANDS.map((i) => i.id);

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

// What stands on the islands. Positions are tiles from the island's centre; `a` is where the sprite's foot is.
const B = 0.80, P = 0.92;
export const THINGS = [
  // Lagoon Isle: the quant watches from the tower, the asset manager keeps the harbour house on the water, the mill on
  // the lagoon never stops (the team's programs), and the two sleep in the house.
  { on: 'amm', img: 'buildings/watchtower', dx: -5.4, dy: -1.6, a: 0.84, label: 'watchtower' },
  { on: 'amm', img: 'buildings/harbor', dx: 5.4, dy: -3.4, a: 0.7, label: 'harbour house' },
  { on: 'amm', img: 'props/watermill', dx: 0.8, dy: 2.2, a: 0.86, scale: 1.5, label: 'mill', programs: 'mill' },
  { on: 'amm', img: 'buildings/forge', dx: -4.4, dy: 3.2, a: B, label: 'house' },
  { on: 'amm', img: 'props/repoStone.obelisk', dx: -0.6, dy: -2.2, a: P, label: 'treasury' },
  { on: 'amm', img: 'props/netRack', dx: 7, dy: 3.2, a: P },
  { on: 'amm', img: 'props/crabPots', dx: -0.6, dy: 6.4, a: P },
  { on: 'amm', img: 'props/fishRack', dx: 6.4, dy: 5.6, a: P },
  // Granary Isle: the quant reads at the oracle's gate, the asset manager keeps the counting house, the mine in the
  // rock never stops (the team's programs), and the fields feed the granary.
  { on: 'lend', img: 'buildings/portal', dx: -4.6, dy: -1.2, a: B, label: "oracle's gate" },
  { on: 'lend', img: 'buildings/taskboard', dx: -0.6, dy: -5.2, a: B, label: 'counting house' },
  { on: 'lend', img: 'buildings/mine', dx: 4.8, dy: -1.4, a: B, label: 'mine', programs: 'mine' },
  { on: 'lend', img: 'buildings/forge', dx: -1.6, dy: 4.6, a: B, label: 'house' },
  { on: 'lend', img: 'props/repoStone.obelisk', dx: 0.4, dy: 0.2, a: P, label: 'treasury' },
  { on: 'lend', img: 'props/farm.cropRows.long', dx: 3.2, dy: 2.2, a: P },
  { on: 'lend', img: 'props/farm.cropRows.long', dx: 4.4, dy: 3.4, a: P },
  { on: 'lend', img: 'props/farm.cropRows.long', dx: 2.2, dy: 3.6, a: P },
  { on: 'lend', img: 'props/farm.cropRows.long', dx: 3.4, dy: 4.8, a: P },
  { on: 'lend', img: 'props/farm.scarecrow', dx: 5.4, dy: 4.6, a: P },
  { on: 'lend', img: 'props/farm.hayWagon', dx: 1.2, dy: 1.8, a: P },
  { on: 'tavern', img: 'buildings/tavern', dx: -0.6, dy: -0.8, a: 0.82 },
  { on: 'tavern', img: 'props/barrelStack', dx: 2.2, dy: -0.6, a: P },
  { on: 'tavern', img: 'props/festival.bonfire', dx: 1.6, dy: 1.6, a: P, scale: 2, fire: true },
  { on: 'king', img: 'buildings/command', dx: -0.2, dy: -0.6, a: B },
  { on: 'king', img: 'props/noticePillar', dx: 2, dy: 1, a: P },
  { on: 'scrolls', img: 'buildings/archive', dx: -0.2, dy: -0.4, a: B },
  { on: 'light', img: 'props/beaconRock', dx: -0.4, dy: -0.4, a: P, scale: 2, beacon: true },
  { on: 'light', img: 'props/seaStack.a', dx: -4.2, dy: 1.2, a: P },
  { on: 'light', img: 'props/seaStack.b', dx: 1, dy: -4.4, a: P },
  { on: 'meadow', img: 'props/windmill', dx: -1, dy: -1.2, a: P },
  { on: 'meadow', img: 'props/farm.cropRows.long', dx: 1.6, dy: 0.4, a: P },
  { on: 'meadow', img: 'props/farm.cropRows.long', dx: 0.6, dy: 1.8, a: P },
  { on: 'meadow', img: 'props/farm.scarecrow', dx: 2.4, dy: 1.6, a: P },
  { on: 'meadow', img: 'props/farm.hayWagon', dx: -2, dy: 1.8, a: P },
  { on: 'market', img: 'props/marketStall', dx: -1, dy: -0.6, a: P, scale: 1.5 },
  { on: 'market', img: 'props/marketStall', dx: 0.8, dy: -1.4, a: P, scale: 1.5 },
  { on: 'market', img: 'props/plazaFountain', dx: 0.4, dy: 0.6, a: P },
  { on: 'market', img: 'props/harborCrates', dx: -1.2, dy: 1.2, a: P },
  { on: 'reef', img: 'props/reefWreck', dx: 0, dy: 0.2, a: P, scale: 1.5 },
  { on: 'reef', img: 'props/seaStack.c', dx: -2.8, dy: -1, a: P },
  { on: 'reef', img: 'props/seaStack.a', dx: 2.4, dy: -2.6, a: P },
];
export const thingAt = (t) => [island(t.on).cx + t.dx, island(t.on).cy + t.dy];

// The named spots: where the land's state can say an agent is. `at` is tiles from the island's centre, and is where
// the agent whose place in the roster (ROSTER_SLOTS) is `first` stands; the others stand around it, on firm ground
// clear of the buildings (seatsOf). The first spot of an island is where a visitor with no spot given stands.
export const SPOTS = {
  amm: {
    watchtower: { at: [-3.4, 0.4], first: 0 },
    'harbour house': { at: [3.6, -1.6], first: 1 },
    mill: { at: [-1.5, 3.6], first: 1 },
    house: { at: [-3.1, 5], first: 0 },
    treasury: { at: [0.5, -1.3], first: 0 },
  },
  lend: {
    "oracle's gate": { at: [-2.4, 0.8], first: 2 },
    'counting house': { at: [1.6, -2.8], first: 3 },
    mine: { at: [5.5, 0.6], first: 3 },
    house: { at: [-0.3, 6], first: 2 },
    treasury: { at: [-0.7, 1.3], first: 2 },
  },
  // Seats around the fire, one per agent and one for the king.
  tavern: { table: { at: [1.6, 1.6], seats: [[0.35, 1.75], [1.45, 2.95], [2.95, 1.5], [2.6, 2.7], [1.5, 0.3]], around: true } },
  king: { pillar: { at: [0.9, 1.9], first: 0 } },
  scrolls: { archive: { at: [1.6, 1.8], first: 1 } },
  light: { beacon: { at: [0.2, 1.8], first: 0 } },
  meadow: { windmill: { at: [0, 0.6], first: 0 } },
  market: { square: { at: [1.4, 1.4], first: 3 } },
  reef: { wreck: { at: [0.9, 1.2], first: 0 } },
};
/** The place in the roster of each agent, and of the king: it picks who stands where around a spot, always the same. */
export const ROSTER_SLOTS = { 'amm-quant': 0, 'amm-manager': 1, 'lend-quant': 2, 'lend-manager': 3, king: 4 };
export const SEATS = 5;
export const spotNames = (islandId) => Object.keys(SPOTS[islandId] ?? {});
export const defaultSpot = (islandId) => spotNames(islandId)[0];
export const isPlace = (p) => Boolean(p && SPOTS[p.island] && (p.spot == null || SPOTS[p.island][p.spot]));

const firm = (x, y) => isLand(x, y) && isLand(x + 0.35, y) && isLand(x - 0.35, y) && isLand(x, y + 0.35) && isLand(x, y - 0.35);
const seatCache = new Map();
/** The five standing places of a spot, in tiles: the spot itself, then the nearest clear ground around it. */
export function seatsOf(islandId, spot) {
  const name = SPOTS[islandId][spot] ? spot : defaultSpot(islandId), key = `${islandId}/${name}`;
  if (seatCache.has(key)) return seatCache.get(key);
  const i = island(islandId), s = SPOTS[islandId][name];
  let seats;
  if (s.seats) seats = s.seats.map(([dx, dy]) => [i.cx + dx, i.cy + dy]);
  else {
    seats = [[i.cx + s.at[0], i.cy + s.at[1]]];
    const things = THINGS.filter((t) => t.on === islandId).map((t) => ({ x: i.cx + t.dx, y: i.cy + t.dy, big: t.img.startsWith('buildings') || (t.scale ?? 1) >= 1.5 }));
    const free = (x, y) => firm(x, y) && seats.every(([sx, sy]) => Math.hypot(x - sx, y - sy) >= 0.95) && things.every((t) => {
      if (Math.hypot(x - t.x, y - t.y) < (t.big ? 1.6 : 0.8)) return false;
      // Not behind a building either, where nobody would see the agent.
      const behind = t.x + t.y - (x + y);
      return !(t.big && behind > 0 && behind < 5 && Math.abs(x - y - (t.x - t.y)) < 3.2);
    });
    for (let r = 1.05; r < 4.5 && seats.length < SEATS; r += 0.35) for (let k = 0; k < 12 && seats.length < SEATS; k++) {
      // Starting in front of the spot (towards the viewer) and turning from there.
      const a = Math.PI / 4 + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * (Math.PI / 6), x = seats[0][0] + Math.cos(a) * r, y = seats[0][1] + Math.sin(a) * r;
      if (free(x, y)) seats.push([x, y]);
    }
    while (seats.length < SEATS) seats.push(seats[0]);
  }
  seatCache.set(key, seats);
  return seats;
}
/** Where the agent in roster place `slot` stands at a spot, in tiles. An unknown spot is the island's first. */
export function standAt(islandId, spot, slot = 0) {
  const s = SPOTS[islandId][spot] ?? SPOTS[islandId][defaultSpot(islandId)], seats = seatsOf(islandId, spot);
  return seats[(slot - (s.first ?? 0) + SEATS * 2) % SEATS];
}
export function spotInfo(islandId, spot) {
  const i = island(islandId), s = SPOTS[islandId][spot] ?? SPOTS[islandId][defaultSpot(islandId)];
  return { ...s, centre: [i.cx + s.at[0], i.cy + s.at[1]] };
}
/** Every standing place of every spot: no tree is planted there. */
export function allStands() {
  const out = [];
  for (const id of ISLAND_IDS) for (const spot of spotNames(id)) for (let k = 0; k < SEATS; k++) out.push({ island: id, spot, slot: k, at: standAt(id, spot, k) });
  return out;
}

// Where a boat lies at an island: on the water, on the side that looks at another island. Every island has one quay,
// facing the tavern; the tavern has a quay facing whoever comes. Slot 0 is the quay itself (a team's boat, the ship);
// the other slots lie beside it, for skiffs.
function quayDirection(id, toward) {
  const i = island(id), t = island(toward);
  return Math.atan2(t.cy - i.cy, t.cx - i.cx);
}
export function quay(id, toward = 'tavern', extra = 1.9) {
  const i = island(id), a = quayDirection(id, toward);
  return [i.cx + Math.cos(a) * (i.r + extra), i.cy + Math.sin(a) * (i.r + extra)];
}
/** Which island an island's quay looks at when a boat goes to or comes from `other`. */
export const quayToward = (id, other) => (id === 'tavern' ? (other === 'tavern' ? 'reef' : other) : 'tavern');
const SLOT_SIDE = [0, 1.5, -1.5, 2.8, -2.8];
export function mooring(id, other = 'tavern', slot = 0) {
  const toward = quayToward(id, other), i = island(id), a = quayDirection(id, toward), side = SLOT_SIDE[slot % SLOT_SIDE.length];
  // Out from the quay until the water is open on every side: a slot beside the quay can fall on a cape.
  for (let extra = 1.9; extra < 8; extra += 0.3) {
    const x = i.cx + Math.cos(a) * (i.r + extra) - Math.sin(a) * side, y = i.cy + Math.sin(a) * (i.r + extra) + Math.cos(a) * side;
    if ([[0, 0], [0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]].every(([ox, oy]) => isSea(x + ox, y + oy))) return [x, y];
  }
  return quay(id, toward, 8);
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

// Distances. A crossing lasts in proportion to the sea between two islands, and the longest lasts LONGEST_CROSSING_S.
export const LONGEST_CROSSING_S = 40;
export const seaDistance = (a, b) => Math.hypot(island(a).cx - island(b).cx, island(a).cy - island(b).cy);
export const LONGEST_SEA = Math.max(...ISLANDS.flatMap((a) => ISLANDS.map((b) => seaDistance(a.id, b.id))));
/** How many seconds of the viewer's time a crossing takes. */
export const crossingSeconds = (a, b) => (a === b ? 0 : Math.max(6, (LONGEST_CROSSING_S * seaDistance(a, b)) / LONGEST_SEA));

export const TEAM_IDS = ['amm', 'lend'];
export const HOME_BOAT = { amm: 'sloop', lend: 'cutter' };
