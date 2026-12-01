// Ways across the land: a boat's curved route over water, an agent's walk over land, and a whole journey (walk to the
// boat, sail, walk to the spot) as a function of time. Pure arithmetic over geo.js, so that it can be tested in Node.

import { N, ISLANDS, facts, foot, isLand, isSea, tile, thingAt, isBig, mooring, shoreOf, island } from './geo.js';

// ---------------------------------------------------------------- lines

/** A line through points in tiles, measured on the screen so that a boat keeps one speed whatever its heading. */
export function polyline(points) {
  const pts = points.map(([x, y]) => [x, y]), cum = [0];
  for (let k = 1; k < pts.length; k++) {
    const [ax, ay] = foot(...pts[k - 1]), [bx, by] = foot(...pts[k]);
    cum.push(cum[k - 1] + Math.hypot(bx - ax, by - ay));
  }
  return { pts, cum, length: cum[cum.length - 1] };
}

/** The point at a share `u` (0 to 1) of a line, with the direction of travel there in screen pixels. */
export function pointAt(line, u) {
  const { pts, cum, length } = line;
  if (pts.length === 1 || length === 0) return { x: pts[0][0], y: pts[0][1], vx: 0, vy: 0 };
  const s = Math.min(1, Math.max(0, u)) * length;
  let k = 1;
  while (k < pts.length - 1 && cum[k] < s) k++;
  const seg = cum[k] - cum[k - 1] || 1, f = Math.min(1, Math.max(0, (s - cum[k - 1]) / seg));
  const [ax, ay] = pts[k - 1], [bx, by] = pts[k], [sax, say] = foot(ax, ay), [sbx, sby] = foot(bx, by);
  return { x: ax + (bx - ax) * f, y: ay + (by - ay) * f, vx: sbx - sax, vy: sby - say };
}

// ---------------------------------------------------------------- finding a way

let grids = null, walls = [];
// Where a building stands: an agent walks round it, not through it.
const built = (x, y) => walls.some(([wx, wy]) => Math.hypot(x - wx, y - wy) < 1.5);
/** The sea and the land as two grids of whole tiles, with what it costs to cross each: a boat keeps off the coast. */
function getGrids() {
  if (grids?.of === facts) return grids;
  const land = new Uint8Array(N * N), sea = new Uint8Array(N * N), seaCost = new Float32Array(N * N), landCost = new Float32Array(N * N);
  walls = ISLANDS.flatMap((i) => i.things.filter(isBig).map((t) => thingAt(i, t)));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const k = tile(x, y).kind;
    land[y * N + x] = (k === 'grass' || k === 'sand') && !built(x, y) ? 1 : 0;
    sea[y * N + x] = k === 'shallow' || k === 'deep' ? 1 : 0;
  }
  const near = (grid, x, y, r) => {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      if (!grid[ny * N + nx]) return true;
    }
    return false;
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    seaCost[y * N + x] = near(sea, x, y, 1) ? 8 : near(sea, x, y, 2) ? 3 : 1;
    landCost[y * N + x] = near(land, x, y, 1) ? 3 : 1;
  }
  grids = { of: facts, land, sea, seaCost, landCost };
  return grids;
}

/** The cheapest way from one whole tile to another over the tiles a grid allows, or null. A*, eight directions. */
function findPath(grid, cost, from, to) {
  const key = (x, y) => y * N + x, start = key(...from), goal = key(...to);
  const open = [start], g = new Float32Array(N * N).fill(Infinity), came = new Int32Array(N * N).fill(-1), closed = new Uint8Array(N * N);
  const h = (k) => Math.hypot((k % N) - to[0], Math.floor(k / N) - to[1]);
  const f = new Float32Array(N * N).fill(Infinity);
  g[start] = 0; f[start] = h(start);
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (f[open[i]] < f[open[bi]]) bi = i;
    const cur = open.splice(bi, 1)[0];
    if (cur === goal) {
      const path = [];
      for (let k = cur; k !== -1; k = came[k]) path.push([k % N, Math.floor(k / N)]);
      return path.reverse();
    }
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cx = cur % N, cy = Math.floor(cur / N);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      const nk = key(nx, ny);
      if (closed[nk] || (!grid[nk] && nk !== goal)) continue;
      // No cutting a corner of what cannot be crossed.
      if (dx && dy && (!grid[key(cx + dx, cy)] || !grid[key(cx, cy + dy)])) continue;
      const step = Math.hypot(dx, dy) * cost[nk], ng = g[cur] + step;
      if (ng < g[nk]) { g[nk] = ng; f[nk] = ng + h(nk); came[nk] = cur; open.push(nk); }
    }
  }
  return null;
}

/** Whether the straight line between two points stays on what `ok` allows, looked at every fifth of a tile. */
function clear(a, b, ok) {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]), steps = Math.max(1, Math.ceil(d / 0.2));
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    if (!ok(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, t * d, (1 - t) * d)) return false;
  }
  return true;
}
/** Drop the points a straight line can do without. */
function pull(points, ok) {
  const out = [points[0]];
  let k = 0;
  while (k < points.length - 1) {
    let j = points.length - 1;
    while (j > k + 1 && !clear(points[k], points[j], ok)) j--;
    out.push(points[j]); k = j;
  }
  return out;
}
/** Round the corners (Chaikin), keeping both ends. */
function round(points, times) {
  let pts = points;
  for (let n = 0; n < times; n++) {
    const next = [pts[0]];
    for (let k = 0; k < pts.length - 1; k++) {
      const [ax, ay] = pts[k], [bx, by] = pts[k + 1];
      next.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25], [ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]);
    }
    next.push(pts[pts.length - 1]);
    pts = next;
  }
  return pts;
}
/** Points no further apart than `step` tiles along a line through `points`. */
function fill(points, step) {
  const out = [points[0]];
  for (let k = 1; k < points.length; k++) {
    const [ax, ay] = points[k - 1], [bx, by] = points[k], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let j = 1; j <= n; j++) out.push([ax + ((bx - ax) * j) / n, ay + ((by - ay) * j) / n]);
  }
  return out;
}

// Open water: sea with sea all around. Near its two ends a route may hug the coast, since a quay is at the coast.
const openSea = (x, y) => isSea(x, y) && isSea(x + 1.1, y) && isSea(x - 1.1, y) && isSea(x, y + 1.1) && isSea(x, y - 1.1);
const seaOk = (x, y, fromStart, toEnd) => (fromStart < 2.5 || toEnd < 2.5 ? isSea(x, y) : openSea(x, y));
const nearestOn = (grid, [x, y]) => {
  const rx = Math.round(x), ry = Math.round(y);
  for (let r = 0; r < 6; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const nx = rx + dx, ny = ry + dy;
    if (nx >= 0 && ny >= 0 && nx < N && ny < N && grid[ny * N + nx]) return [nx, ny];
  }
  return [rx, ry];
};

/** A boat's route between two points on the water: over water all the way, curved, never a straight ruler line. */
export function seaRoute(a, b) {
  const { sea, seaCost } = getGrids();
  const wet = (pts) => fill(pts, 0.3).every(([x, y]) => isSea(x, y));
  if (clear(a, b, seaOk)) {
    // Open sea between the two: a single bow, as the draft drew its routes. It is pulled across the route, down the
    // screen if the coasts allow, by a share of the distance so that a long crossing bends as visibly as a short one.
    const dx = b[0] - a[0], dy = b[1] - a[1], far = Math.hypot(dx, dy), down = dx - dy >= 0 ? 1 : -1;
    const nx = (-dy / far) * down, ny = (dx / far) * down, sag = Math.min(5, Math.max(1.25, 0.16 * far));
    for (const pull of [sag, -sag, sag / 2, -sag / 2]) {
      const c = [(a[0] + b[0]) / 2 + nx * pull, (a[1] + b[1]) / 2 + ny * pull], bow = [];
      for (let k = 0; k <= 24; k++) {
        const t = k / 24, u = 1 - t;
        bow.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]);
      }
      if (wet(bow)) return polyline(bow);
    }
    return polyline([a, b]);
  }
  const path = findPath(sea, seaCost, nearestOn(sea, a), nearestOn(sea, b));
  const points = path ? pull([a, ...path.slice(1, -1), b], seaOk) : [a, b];
  // Rounded corners must stay on the water too: if a wide curve cuts a cape, round closer to the corners.
  for (const shape of [() => round(points, 3), () => round(fill(points, 6), 3), () => round(fill(points, 3), 2)]) {
    const pts = shape();
    if (wet(pts)) return polyline(pts);
  }
  return polyline(points);
}

// Firm ground clear of the buildings; at its two ends a walk may touch one, since a spot can be at a door.
const landOk = (x, y, fromStart, toEnd) => isLand(x, y) && (fromStart < 1.6 || toEnd < 1.6 || !built(x, y));
/** An agent's walk between two points of one island: straight if the ground allows, else around the water. */
export function walkPath(a, b) {
  const { land, landCost } = getGrids();
  if (clear(a, b, landOk)) return polyline([a, b]);
  const path = findPath(land, landCost, nearestOn(land, a), nearestOn(land, b));
  if (!path) return polyline([a, b]);
  return polyline(round(pull([a, ...path.slice(1, -1), b], landOk), 1));
}

// ---------------------------------------------------------------- a journey

const WALK_PX_S = 110; // an agent's pace, in world pixels a second
const BOAT_PX_S = 48; // a boat's pace when the state gives the journey no times
const BOARD_S = 0.7; // the step between the shore and the deck
const LANDING_GAP_S = 0.5; // between two passengers stepping ashore
const DECK = [[-0.35, 0.25], [0.4, -0.45], [0.05, -0.1], [-0.15, 0.55]]; // where each passenger stands on a boat

/**
 * Plan a journey between two islands, or a walk on one.
 *   members: [{ id, from: [x, y], to: [x, y] }] in tiles
 *   boat: 'team' | 'skiff' | 'ship' (ignored for a walk); slot: which mooring beside the quay
 *   seconds: how long the whole journey lasts in the viewer's time; left out, the boat sails at its usual pace
 *   afloat: [x, y] if the journey starts on the water (a boat turned round at sea)
 * The members walk to the shore, step aboard, the boat sails when the last is aboard, and they walk to their spots.
 * Walking never takes more than 45 % of the time: with a short time the agents hurry.
 */
export function planJourney({ members, fromIsland, toIsland, boat = 'skiff', slot = 0, seconds = null, afloat = null }) {
  if (fromIsland === toIsland && !afloat) {
    const walks = members.map((m) => walkPath(m.from, m.to));
    const natural = Math.max(0.4, ...walks.map((w) => w.length / WALK_PX_S));
    const total = seconds ?? natural;
    return { walk: true, fromIsland, toIsland, seconds: total, members: members.map((m, k) => ({ id: m.id, out: walks[k], outS: Math.min(total, (walks[k].length / WALK_PX_S) * (total / natural)) })) };
  }
  const m0 = afloat ?? mooring(fromIsland, toIsland, slot), m1 = mooring(toIsland, fromIsland, slot);
  const s0 = afloat ? null : shoreOf(fromIsland, m0), s1 = shoreOf(toIsland, m1), route = seaRoute(m0, m1);
  const plans = members.map((m, k) => {
    const out = afloat ? null : walkPath(m.from, s0), back = walkPath(s1, m.to);
    // They step ashore one after the other, not as one.
    return { id: m.id, deck: DECK[k % DECK.length], out, outS: out ? out.length / WALK_PX_S : 0, in: back, inS: back.length / WALK_PX_S, wait: k * LANDING_GAP_S };
  });
  const before = afloat ? 0 : Math.max(...plans.map((p) => p.outS)) + BOARD_S, after = Math.max(...plans.map((p) => p.wait + p.inS)) + BOARD_S;
  const total = seconds ?? before + after + route.length / BOAT_PX_S;
  const k = Math.min(1, (0.45 * total) / (before + after));
  for (const p of plans) { p.outS *= k; p.inS *= k; p.wait *= k; }
  return { walk: false, boat, slot, fromIsland, toIsland, seconds: total, board: BOARD_S * k, sailStart: before * k, sailEnd: total - after * k, s0, s1, route, members: plans };
}

// A boat gathers way and loses it: half speed at both ends, one and a half in the middle.
const ease = (t) => t - Math.sin(2 * Math.PI * t) / (4 * Math.PI);

/** Where the boat of a journey is, `t` seconds after its start. */
export function boatPose(plan, t) {
  if (plan.walk) return null;
  if (t <= plan.sailStart) { const p = pointAt(plan.route, 0); return { ...p, sailing: false, share: 0, waiting: true }; }
  if (t >= plan.sailEnd) { const p = pointAt(plan.route, 1); return { ...p, sailing: false, share: 1, waiting: false }; }
  const share = ease((t - plan.sailStart) / (plan.sailEnd - plan.sailStart));
  return { ...pointAt(plan.route, share), sailing: true, share, waiting: false };
}

/**
 * Where a member of a journey is, `t` seconds after its start: a position in tiles, what it is doing ('walk',
 * 'board', 'aboard', 'land', 'arrived'), the direction it moves in on the screen, and how far it is lifted onto the
 * deck (0 on the ground, 1 aboard).
 */
export function memberPose(plan, index, t) {
  const m = plan.members[index];
  if (plan.walk) {
    if (t >= m.outS) { const p = pointAt(m.out, 1); return { ...p, vx: 0, vy: 0, doing: 'arrived', lift: 0 }; }
    return { ...pointAt(m.out, t / m.outS), doing: 'walk', lift: 0 };
  }
  const boat = boatPose(plan, t), deck = { x: boat.x + m.deck[0], y: boat.y + m.deck[1] };
  if (m.out && t < m.outS) return { ...pointAt(m.out, t / m.outS), doing: 'walk', lift: 0 };
  if (m.out && t < m.outS + plan.board) {
    const f = (t - m.outS) / plan.board, [fx, fy] = foot(plan.s0[0], plan.s0[1]), [dx, dy] = foot(deck.x, deck.y);
    return { x: plan.s0[0] + (deck.x - plan.s0[0]) * f, y: plan.s0[1] + (deck.y - plan.s0[1]) * f, vx: dx - fx, vy: dy - fy, doing: 'board', lift: f };
  }
  const ashore = plan.sailEnd + m.wait;
  if (t < ashore) return { ...deck, vx: boat.vx, vy: boat.vy, doing: 'aboard', lift: 1 };
  if (t < ashore + plan.board) {
    const f = (t - ashore) / plan.board, [fx, fy] = foot(deck.x, deck.y), [dx, dy] = foot(plan.s1[0], plan.s1[1]);
    return { x: deck.x + (plan.s1[0] - deck.x) * f, y: deck.y + (plan.s1[1] - deck.y) * f, vx: dx - fx, vy: dy - fy, doing: 'land', lift: 1 - f };
  }
  const walked = t - ashore - plan.board;
  if (walked < m.inS) return { ...pointAt(m.in, walked / m.inS), doing: 'walk', lift: 0 };
  const p = pointAt(m.in, 1);
  return { ...p, vx: 0, vy: 0, doing: 'arrived', lift: 0 };
}

/** Which boat a group takes: the ship for a sailing trip or a mixed company, the team's boat for two of a team, a skiff alone. */
export function boatFor(agents, fromIsland, toIsland) {
  const trip = [fromIsland, toIsland].some((id) => island(id).kind === 'sail');
  if (trip || new Set(agents.map((a) => a.team)).size > 1) return 'ship';
  return agents.length > 1 ? 'team' : 'skiff';
}
