// A draft of the world, to agree on the islands before anything is built on them. Everything shown is an example:
// the names, the figures, who is where. The terrain is drawn here; the sprites are claude-ville's (assets/, MIT).
'use strict';

const TW = 64, TH = 32, N = 84;
const PAD_X = 120, PAD_TOP = 300, PAD_BOTTOM = 120;
const WORLD_W = N * TW + PAD_X * 2, WORLD_H = N * TH + PAD_TOP + PAD_BOTTOM;
const iso = (x, y) => [(x - y) * (TW / 2) + WORLD_W / 2, (x + y) * (TH / 2) + PAD_TOP];

// The islands. `r` is the radius in tiles; `grass` is how far the grass reaches towards the coast (the rest is beach);
// `sea` is how far the shallows reach; `wob` is how ragged the coast is; `sand` and `green` name the island's ground
// (SANDS, GREENS); `wood` is how thickly it is planted and `trees` with what; `pool` is a lagoon inside the island.
const ISLANDS = [
  // Lagoon Isle: an atoll. White sand, palms, wide turquoise shallows, and a lagoon of its own inside the ring.
  { id: 'amm', name: 'LAGOON ISLE', sub: 'the AMM team', plaque: 'day +0.42 %  ·  benchmark +0.11 %', cx: 18, cy: 60, r: 10, grass: 0.74, sea: 1.5, wob: 1.3, sand: 'white', green: 'lush', wood: 0.16, pool: { dx: 2.4, dy: 4.8, r: 3.3 }, trees: ['palm.a', 'palm.b', 'palm.a', 'bush'] },
  // Granary Isle: a volcanic island. Black sand, deep jungle, fields of crops, a mine in the rock.
  { id: 'lend', name: 'GRANARY ISLE', sub: 'the lending team', plaque: 'day +0.012 %  ·  benchmark +0.014 %', cx: 60, cy: 22, r: 9, grass: 0.9, sea: 1.22, wob: 0.8, sand: 'volcanic', green: 'jungle', wood: 0.34, trees: ['bush', 'palm.b', 'tree.oak.large', 'bush', 'tree.maple.large', 'palm.a'] },
  { id: 'tavern', name: 'THE TAVERN', sub: 'where a good day ends', cx: 36, cy: 38, r: 4.6, grass: 0.74, sea: 1.36, wob: 1, sand: 'white', green: 'lush', wood: 0.2, trees: ['palm.a', 'palm.b', 'bush'] },
  { id: 'patron', name: "PATRON'S WHARF", sub: 'petitions and decrees', cx: 22, cy: 14, r: 4.2, grass: 0.88, sea: 1.2, wob: 1.4, sand: 'rock', green: 'lush', wood: 0.2, trees: ['palm.b', 'tree.pine.tall', 'bush'] },
  { id: 'scrolls', name: 'ISLE OF SCROLLS', sub: 'to read for pleasure', cx: 8, cy: 34, r: 3.8, grass: 0.82, sea: 1.3, wob: 1, sand: 'white', green: 'jungle', wood: 0.3, trees: ['palm.a', 'bush', 'tree.maple.large'] },
  { id: 'light', name: 'LIGHTHOUSE ROCK', sub: 'to look far', cx: 44, cy: 8, r: 3, grass: 0.5, sea: 1.4, wob: 1.5, sand: 'rock', green: 'lush', wood: 0.2, trees: ['palm.a'] },
  { id: 'meadow', name: 'WINDMILL MEADOW', sub: 'to rest', cx: 64, cy: 54, r: 4.8, grass: 0.9, sea: 1.25, wob: 0.8, sand: 'white', green: 'lush', wood: 0.14, trees: ['palm.a', 'bush', 'palm.b'] },
  { id: 'market', name: 'MARKET ISLE', sub: 'to stroll', cx: 74, cy: 43, r: 3.4, grass: 0.6, sea: 1.45, wob: 1, sand: 'white', green: 'lush', wood: 0.3, trees: ['palm.a', 'palm.b'] },
  { id: 'reef', name: 'WRECK REEF', sub: 'a sailing trip', cx: 46, cy: 76, r: 2.4, grass: 0.2, sea: 2, wob: 1.8, sand: 'white', green: 'lush', wood: 0.5, trees: ['palm.b'] },
];
const island = (id) => ISLANDS.find((i) => i.id === id);

// A number in [0,1) from a tile, steady from one draw to the next.
const hash = (x, y, s = 0) => { const n = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return n - Math.floor(n); };

/** How far a tile is inside an island: under 1 is land. The coast wobbles so that no island is a circle. */
function depth(i, x, y) {
  const dx = x - i.cx, dy = y - i.cy, a = Math.atan2(dy, dx), ph = i.cx * 0.7 + i.cy * 1.3;
  return Math.hypot(dx, dy) / (i.r * (1 + i.wob * (0.12 * Math.sin(3 * a + ph) + 0.07 * Math.sin(5 * a + ph * 2))));
}
function tile(x, y) {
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

const COLOURS = {
  deep: ['#0f5f8f', '#11679a', '#0d5885'], shallow: ['#2fb9c6', '#3cc6cf', '#4fd2d6'], pool: ['#63e0d6', '#74e8dc', '#58d6cf'],
};
const SANDS = {
  white: { set: ['#f6ead0', '#f1e2bd', '#fbf3df'], cliff: '#c9b384' },
  volcanic: { set: ['#57504b', '#4b4541', '#635b55'], cliff: '#2f2a27' },
  rock: { set: ['#a9a59c', '#9c988f', '#b6b2a8'], cliff: '#6f6b64' },
};
const GREENS = {
  lush: { set: ['#5fb04a', '#6aba52', '#55a444', '#76c45c'], cliff: '#8a7648', tuft: '#93d873' },
  jungle: { set: ['#2f8a3c', '#288036', '#379544', '#2a7a34'], cliff: '#4a3a2a', tuft: '#52b05a' },
};

function diamond(g, sx, sy, fill) {
  g.fillStyle = fill; g.beginPath();
  g.moveTo(sx, sy); g.lineTo(sx + TW / 2, sy + TH / 2); g.lineTo(sx, sy + TH); g.lineTo(sx - TW / 2, sy + TH / 2);
  g.closePath(); g.fill();
}

function drawTerrain(g) {
  g.fillStyle = COLOURS.deep[0]; g.fillRect(0, 0, WORLD_W, WORLD_H);
  const grid = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) grid.push({ x, y, ...tile(x, y) });
  const at = (x, y) => (x < 0 || y < 0 || x >= N || y >= N ? { kind: 'deep' } : grid[y * N + x]);
  const land = (t) => t.kind === 'grass' || t.kind === 'sand';
  for (const t of [...grid].sort((a, b) => a.x + a.y - (b.x + b.y))) {
    const [sx, sy] = iso(t.x, t.y), h = hash(t.x, t.y);
    if (t.kind === 'deep') {
      diamond(g, sx, sy, COLOURS.deep[Math.floor(h * 3)]);
      if (h > 0.9) { g.fillStyle = '#3f77a3'; g.fillRect(sx - 8, sy + 14, 10, 2); g.fillRect(sx + 4, sy + 18, 6, 2); }
    } else if (t.kind === 'pool') {
      diamond(g, sx, sy, COLOURS.pool[Math.floor(h * 3)]);
      if (h > 0.7) { g.fillStyle = '#c9fbf2'; g.fillRect(sx - 5, sy + 15, 8, 2); }
    } else if (t.kind === 'shallow') {
      diamond(g, sx, sy, COLOURS.shallow[Math.floor(h * 3)]);
      if (h > 0.84) { g.fillStyle = '#b5f1ee'; g.fillRect(sx - 6, sy + 15, 8, 2); }
      // Coral under the shallows, here and there.
      if (h < 0.09) { g.fillStyle = h < 0.045 ? '#ff8f8f' : '#ffb36b'; g.fillRect(sx - 8, sy + 12, 4, 4); g.fillRect(sx + 2, sy + 16, 6, 4); g.fillRect(sx - 2, sy + 20, 4, 2); }
    } else {
      // A low bank under the tiles that face the water, so that the land stands a little above the sea.
      if (!land(at(t.x + 1, t.y)) || !land(at(t.x, t.y + 1))) {
        g.fillStyle = (t.kind === 'sand' ? SANDS[t.owner.sand] : GREENS[t.owner.green]).cliff;
        g.beginPath(); g.moveTo(sx - TW / 2, sy + TH / 2); g.lineTo(sx, sy + TH); g.lineTo(sx + TW / 2, sy + TH / 2);
        g.lineTo(sx + TW / 2, sy + TH / 2 + 8); g.lineTo(sx, sy + TH + 8); g.lineTo(sx - TW / 2, sy + TH / 2 + 8); g.closePath(); g.fill();
      }
      const set = (t.kind === 'sand' ? SANDS[t.owner.sand] : GREENS[t.owner.green]).set;
      diamond(g, sx, sy, set[Math.floor(h * set.length)]);
      if (t.kind === 'grass' && h > 0.7) { g.fillStyle = GREENS[t.owner.green].tuft; g.fillRect(sx - 4, sy + 12, 2, 4); g.fillRect(sx + 6, sy + 16, 2, 4); }
    }
  }
  return at;
}

// What stands on the islands. Positions are tiles from the island's centre; `a` is where the sprite's foot is.
const B = 0.80, P = 0.92;
const THINGS = [
  // Lagoon Isle: the quant watches from the tower, the asset manager keeps the harbour house on the water, the mill on
  // the lagoon never stops (the team's programs), and the two sleep in the house.
  { on: 'amm', img: 'buildings/watchtower', dx: -5.4, dy: -1.6, a: 0.84, label: 'watchtower' },
  { on: 'amm', img: 'buildings/harbor', dx: 5.4, dy: -3.4, a: 0.7, label: 'harbour house' },
  { on: 'amm', img: 'props/watermill', dx: 0.8, dy: 2.2, a: 0.86, scale: 1.5, label: 'mill' },
  { on: 'amm', img: 'buildings/forge', dx: -4.4, dy: 3.2, a: B, label: 'house' },
  { on: 'amm', img: 'props/repoStone.obelisk', dx: -0.6, dy: -2.2, a: P, label: 'treasury' },
  { on: 'amm', img: 'props/netRack', dx: 7, dy: 3.2, a: P },
  { on: 'amm', img: 'props/crabPots', dx: -0.6, dy: 6.4, a: P },
  { on: 'amm', img: 'props/fishRack', dx: 6.4, dy: 5.6, a: P },
  // Granary Isle: the quant reads at the oracle's gate, the asset manager keeps the counting house, the mine in the
  // rock never stops (the team's programs), and the fields feed the granary.
  { on: 'lend', img: 'buildings/portal', dx: -4.6, dy: -1.2, a: B, label: "oracle's gate" },
  { on: 'lend', img: 'buildings/taskboard', dx: -0.6, dy: -5.2, a: B, label: 'counting house' },
  { on: 'lend', img: 'buildings/mine', dx: 4.8, dy: -1.4, a: B, label: 'mine' },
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
  { on: 'tavern', img: 'props/festival.bonfire', dx: 1.6, dy: 1.6, a: P, scale: 2 },
  { on: 'patron', img: 'buildings/command', dx: -0.2, dy: -0.6, a: B },
  { on: 'patron', img: 'props/noticePillar', dx: 2, dy: 1, a: P },
  { on: 'scrolls', img: 'buildings/archive', dx: -0.2, dy: -0.4, a: B },
  { on: 'light', img: 'props/beaconRock', dx: -0.4, dy: -0.4, a: P, scale: 2 },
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

// Where a boat lies at an island: on the water, on the side that looks at another island.
function quay(id, toward = 'tavern', extra = 1.9) {
  const i = island(id), t = island(toward), a = Math.atan2(t.cy - i.cy, t.cx - i.cx);
  return [i.cx + Math.cos(a) * (i.r + extra), i.cy + Math.sin(a) * (i.r + extra)];
}
const dock = (id) => quay(id);
const TAVERN_QUAYS = { amm: quay('tavern', 'amm'), lend: quay('tavern', 'lend'), other: quay('tavern', 'reef') };
const near = (id, dx, dy) => [island(id).cx + dx, island(id).cy + dy];
// Where the sailing trip is when the picture is taken: at sea, two thirds of the way from the tavern to the reef.
const AT_SEA = [island('tavern').cx * 0.36 + island('reef').cx * 0.64 + 1.5, island('tavern').cy * 0.36 + island('reef').cy * 0.64];

const AGENTS = {
  ammQuant: { sprite: 'chars/fable', tag: 'AMM quant' },
  ammAm: { sprite: 'chars/opus', tag: 'AMM manager' },
  lendQuant: { sprite: 'chars/sonnet', tag: 'lending quant' },
  lendAm: { sprite: 'chars/haiku', tag: 'lending manager' },
};
const HOMES = { amm: { quant: [-3.4, 0.4], am: [3.6, -1.6] }, lend: { quant: [-2.4, 0.8], am: [1.6, -2.8] } };
const home = (id, who) => { const i = island(id), [dx, dy] = HOMES[id][who]; return [i.cx + dx, i.cy + dy]; };

const SCENES = {
  work: {
    night: false,
    note: '<b>A working day.</b> Each team works on its island: the quant at the watchtower or the oracle\'s gate, the asset manager at the harbour house or the counting house. The mill and the mine are their programs, which never stop. At 18:00 the judge gives the day\'s verdict.',
    where: { ammQuant: home('amm', 'quant'), ammAm: home('amm', 'am'), lendQuant: home('lend', 'quant'), lendAm: home('lend', 'am') },
    boats: [{ ship: 'sloop', at: dock('amm') }, { ship: 'cutter', at: dock('lend') }],
    routes: [],
    lit: [],
  },
  tavern: {
    night: true,
    note: '<b>A night at the tavern.</b> The AMM team beat its benchmark, so it sailed to the tavern. The lending team missed its benchmark and works the night on its island. A second team with a good day would sit at the same table, and so can the Patron.',
    where: { ammQuant: near('tavern', 1.6, 1.6), ammAm: near('tavern', 3, 0.6), lendQuant: home('lend', 'quant'), lendAm: home('lend', 'am') },
    boats: [{ ship: 'sloop', at: TAVERN_QUAYS.amm }, { ship: 'cutter', at: dock('lend') }],
    routes: [[dock('amm'), TAVERN_QUAYS.amm]],
    lit: [[...near('tavern', 0, 0), 200], [...near('lend', 0, 0), 240]],
  },
  weekend: {
    night: false,
    note: '<b>A weekend off.</b> Both teams had a positive week. The two quants are on a sailing trip to Wreck Reef, the AMM asset manager reads on the Isle of Scrolls, and the lending asset manager strolls on Market Isle. The mill and the mine keep turning.',
    where: { ammQuant: [AT_SEA[0] - 0.4, AT_SEA[1] + 0.3], lendQuant: [AT_SEA[0] + 0.5, AT_SEA[1] - 0.6], ammAm: near('scrolls', 1.6, 1.8), lendAm: near('market', 1.4, 1.4) },
    boats: [
      { ship: 'brigantine', at: AT_SEA, frame: 6 }, { ship: 'skiff', at: quay('scrolls') }, { ship: 'skiff', at: quay('market') },
      { ship: 'sloop', at: dock('amm') }, { ship: 'cutter', at: dock('lend') },
    ],
    routes: [[TAVERN_QUAYS.other, AT_SEA], [AT_SEA, quay('reef', 'tavern')], [dock('amm'), quay('scrolls')], [dock('lend'), quay('market')]],
    lit: [],
    afloat: ['ammQuant', 'lendQuant'],
  },
};

const images = {};
function load(names) {
  return Promise.all(names.map((n) => new Promise((ok) => {
    const im = new Image(); im.onload = () => { images[n] = im; ok(); }; im.onerror = () => ok(); im.src = `assets/${n}.png`;
  })));
}

// claude-ville's trees are northern ones. The palms and the flowering bushes are drawn here, pixel by pixel on a small
// grid and then enlarged, so that they sit beside its sprites.
function drawn(w, h, scale, paintIt) {
  const c = document.createElement('canvas'); c.width = w * scale; c.height = h * scale;
  const g = c.getContext('2d');
  paintIt((x, y, colour) => { g.fillStyle = colour; g.fillRect(Math.round(x) * scale, Math.round(y) * scale, scale, scale); });
  return c;
}
function palm(height, lean, flip) {
  const W = 30, H = height + 14, cx = 15 + lean, cy = 11;
  const fronds = [
    [[1, 0], [2, -1], [3, -1], [4, -1], [5, 0], [6, 1], [7, 2], [8, 4], [9, 6], [9, 8]],
    [[1, -1], [2, -2], [3, -3], [4, -3], [5, -3], [6, -2], [7, -1], [8, 1], [9, 3]],
    [[0, -1], [1, -2], [1, -3], [2, -4], [3, -5], [4, -5], [5, -4], [6, -3]],
    [[1, 1], [2, 2], [3, 3], [4, 5], [4, 7], [4, 9]],
  ];
  return drawn(W, H, 3, (p) => {
    const px = (x, y, c) => p(flip ? W - 1 - x : x, y, c);
    for (let x = 9; x <= 15; x++) px(x, H - 1, 'rgba(20, 40, 30, 0.35)');
    for (let y = H - 1; y > cy; y--) {
      const t = (H - 1 - y) / (H - 1 - cy), x = 12 + Math.round(lean * t * t + 3 * t);
      px(x, y, y % 3 === 0 ? '#6f4a26' : '#96673a'); px(x + 1, y, y % 3 === 0 ? '#5d3d1f' : '#7f552e');
    }
    for (const side of [-1, 1]) for (const [n, f] of fronds.entries()) {
      for (const [i, [dx, dy]] of f.entries()) {
        const x = cx + side * dx, y = cy + dy;
        px(x, y + 1, '#1f6f33'); if (i % 2) px(x, y + 2, '#1f6f33');
        px(x, y, n === 3 ? '#2f8f3f' : '#3fae4a');
        if (i < f.length / 2 && n !== 3) px(x, y - 1, '#7fd65e');
      }
    }
    px(cx - 1, cy + 1, '#4f3218'); px(cx + 1, cy + 2, '#4f3218'); px(cx, cy, '#2f8f3f');
  });
}
function bush() {
  const rows = [4, 8, 10, 12, 12, 10, 8];
  return drawn(14, 9, 3, (p) => {
    for (const [y, w] of rows.entries()) for (let x = 7 - w / 2; x < 7 + w / 2; x++) {
      const h = hash(x, y, 9);
      p(x, y + 1, y > 4 ? '#1f6f33' : h > 0.7 ? '#7fd65e' : h > 0.3 ? '#3fae4a' : '#2f8f3f');
      if (h > 0.93) p(x, y + 1, '#ff5f7a'); else if (h < 0.05) p(x, y + 1, '#ffd24a');
    }
  });
}
function plant() {
  images['veg/palm.a'] = palm(30, 2, false);
  images['veg/palm.b'] = palm(38, 3, true);
  images['veg/bush'] = bush();
}

function route(g, [ax, ay], [bx, by]) {
  const [x0, y0] = iso(ax, ay), [x1, y1] = iso(bx, by), mx = (x0 + x1) / 2, my = (y0 + y1) / 2 + 40;
  g.fillStyle = '#f3e7b0';
  for (let t = 0; t <= 1; t += 0.035) {
    const x = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * mx + t * t * x1, y = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * my + t * t * y1;
    g.fillRect(Math.round(x) - 3, Math.round(y) + TH / 2 - 1, 6, 3);
  }
}

const world = document.createElement('canvas'); world.width = WORLD_W; world.height = WORLD_H;
let tags = [];

function render(name) {
  const scene = SCENES[name], g = world.getContext('2d');
  g.imageSmoothingEnabled = false;
  const at = drawTerrain(g);
  for (const r of scene.routes) route(g, r[0], r[1]);

  const draws = [];
  const put = (img, x, y, a, o = {}) => { if (images[img]) draws.push({ img, x, y, a, ...o }); };
  // Trees first into the list: a tree stands on a grass tile no building, square or agent needs.
  const busy = [...THINGS.map((t) => [island(t.on).cx + t.dx, island(t.on).cy + t.dy, t.img.startsWith('buildings') ? 2.6 : 1.2]), ...Object.values(scene.where).map(([x, y]) => [x, y, 1.2])];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const t = at(x, y);
    if (t.kind !== 'grass' || !t.owner.trees.length || hash(x, y, 3) > t.owner.wood) continue;
    if (Math.hypot(x - t.owner.cx, y - t.owner.cy) < 1.6 || busy.some(([bx, by, r]) => Math.hypot(x - bx, y - by) < r)) continue;
    put(`veg/${t.owner.trees[Math.floor(hash(x, y, 5) * t.owner.trees.length)]}`, x, y, P);
  }
  for (const t of THINGS) put(t.img, island(t.on).cx + t.dx, island(t.on).cy + t.dy, t.a, { scale: t.scale });
  for (const b of scene.boats) put(`props/harborShip.${b.ship}`, b.at[0], b.at[1], 0.78, { frames: 10, frame: b.frame ?? 1, scale: 2 });
  tags = [];
  for (const [id, [x, y]] of Object.entries(scene.where)) {
    const afloat = scene.afloat?.includes(id);
    put(AGENTS[id].sprite, x, y, afloat ? 1.25 : 0.9, { cell: 92, scale: 1, order: afloat ? 0.6 : 0 });
    tags.push({ x, y, text: AGENTS[id].tag, lift: (afloat ? 26 : 0) + (AGENTS[id].lift ?? 84) });
  }
  draws.sort((p, q) => p.x + p.y + (p.order ?? 0) - (q.x + q.y + (q.order ?? 0)));
  for (const d of draws) {
    const im = images[d.img], s = d.scale ?? 1;
    const sw = d.cell ?? (d.frames ? im.width / d.frames : im.width), sh = d.cell ?? im.height, sx0 = d.frames ? sw * d.frame : 0;
    const [cx, cy] = iso(d.x, d.y);
    g.drawImage(im, sx0, 0, sw, sh, Math.round(cx - (sw * s) / 2), Math.round(cy + TH / 2 - sh * s * d.a), sw * s, sh * s);
  }

  if (scene.night) {
    g.fillStyle = 'rgba(10, 18, 52, 0.55)'; g.fillRect(0, 0, WORLD_W, WORLD_H);
    g.globalCompositeOperation = 'lighter';
    for (const [x, y, r] of scene.lit) {
      const [cx, cy] = iso(x, y), glow = g.createRadialGradient(cx, cy, 10, cx, cy, r);
      glow.addColorStop(0, 'rgba(255, 190, 90, 0.5)'); glow.addColorStop(1, 'rgba(255, 190, 90, 0)');
      g.fillStyle = glow; g.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
    g.globalCompositeOperation = 'source-over';
  }
  document.getElementById('note').innerHTML = scene.note;
  for (const b of document.querySelectorAll('button[data-scene]')) b.setAttribute('aria-pressed', String(b.dataset.scene === name));
  paint();
}

// The view: the world drawn once per scene, then moved and scaled; names are written last, at the screen's own size.
const canvas = document.getElementById('c'), view = { zoom: 1, ox: 0, oy: 0 };
function fit() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
  // The view opens on the islands with a margin of sea, not on the whole sea.
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const i of ISLANDS) {
    const [x, y] = iso(i.cx, i.cy), w = (i.r * i.sea + 2) * TW * 0.75, h = (i.r * i.sea + 2) * TH * 0.75;
    x0 = Math.min(x0, x - w); x1 = Math.max(x1, x + w); y0 = Math.min(y0, y - h - 220); y1 = Math.max(y1, y + h + 200);
  }
  view.zoom = Math.min(canvas.width / (x1 - x0), canvas.height / (y1 - y0));
  view.ox = (canvas.width - (x0 + x1) * view.zoom) / 2; view.oy = (canvas.height - (y0 + y1) * view.zoom) / 2 + 14 * dpr;
}
function banner(g, text, x, y, size, fg, bg) {
  g.font = `${size}px PressStart, monospace`;
  const w = g.measureText(text).width;
  if (bg) { g.fillStyle = bg; g.fillRect(Math.round(x - w / 2 - 6), Math.round(y - size - 4), Math.round(w + 12), size + 9); }
  g.fillStyle = fg; g.fillText(text, Math.round(x - w / 2), Math.round(y));
}
function paint() {
  const g = canvas.getContext('2d'), dpr = window.devicePixelRatio || 1, z = view.zoom;
  g.fillStyle = COLOURS.deep[0]; g.fillRect(0, 0, canvas.width, canvas.height);
  g.imageSmoothingEnabled = z < 1;
  g.drawImage(world, view.ox, view.oy, WORLD_W * z, WORLD_H * z);
  const on = (x, y) => { const [wx, wy] = iso(x, y); return [view.ox + wx * z, view.oy + wy * z]; };
  for (const i of ISLANDS) {
    const [x, y] = on(i.cx + i.r * 0.75, i.cy + i.r * 0.75);
    banner(g, i.name, x, y + 34 * z, 10 * dpr, '#1b2230', '#f3d98b');
    g.font = `${12 * dpr}px Departure, monospace`; g.fillStyle = '#e8dcc0';
    const sub = i.sub; g.fillText(sub, Math.round(x - g.measureText(sub).width / 2), Math.round(y + 34 * z + 18 * dpr));
    if (i.plaque) { g.fillStyle = '#9fe08a'; g.fillText(i.plaque, Math.round(x - g.measureText(i.plaque).width / 2), Math.round(y + 34 * z + 34 * dpr)); }
  }
  for (const t of THINGS) {
    if (!t.label || z < 0.6 * dpr) continue; // read when the Patron looks closer
    const [x, y] = on(island(t.on).cx + t.dx, island(t.on).cy + t.dy);
    g.font = `${10 * dpr}px Departure, monospace`; g.fillStyle = '#f3e7b0';
    g.fillText(t.label, Math.round(x - g.measureText(t.label).width / 2), Math.round(y + 30 * z));
  }
  // Two agents side by side: the second name goes above the first, so that both are read.
  const boxes = [];
  g.font = `${11 * dpr}px Departure, monospace`;
  for (const t of tags) {
    const [x, y] = on(t.x, t.y), w = g.measureText(t.text).width + 8, h = 16 * dpr, left = Math.round(x - w / 2);
    let top = Math.round(y - t.lift * z - 12 * dpr);
    while (boxes.some((b) => left < b.left + b.w && left + w > b.left && top < b.top + h && top + h > b.top)) top -= h + 2 * dpr;
    boxes.push({ left, top, w });
    g.fillStyle = 'rgba(16, 29, 45, 0.85)'; g.fillRect(left, top, Math.round(w), h);
    g.fillStyle = '#ffffff'; g.fillText(t.text, left + 4, top + 12 * dpr);
  }
}

let drag = null;
canvas.addEventListener('pointerdown', (e) => { drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointerup', () => { drag = null; });
canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dpr = window.devicePixelRatio || 1;
  view.ox += (e.clientX - drag[0]) * dpr; view.oy += (e.clientY - drag[1]) * dpr; drag = [e.clientX, e.clientY]; paint();
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const dpr = window.devicePixelRatio || 1, px = e.clientX * dpr, py = e.clientY * dpr;
  const z = Math.min(3, Math.max(0.25, view.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
  view.ox = px - ((px - view.ox) * z) / view.zoom; view.oy = py - ((py - view.oy) * z) / view.zoom; view.zoom = z; paint();
}, { passive: false });

const wanted = new Set([...THINGS.map((t) => t.img), ...Object.values(AGENTS).map((a) => a.sprite), ...ISLANDS.flatMap((i) => i.trees.filter((t) => t.startsWith('tree.')).map((t) => `veg/${t}`)), ...['sloop', 'cutter', 'skiff', 'brigantine'].map((s) => `props/harborShip.${s}`)]);
let current = new URLSearchParams(location.search).get('scene') || 'work';
if (!SCENES[current]) current = 'work';
for (const b of document.querySelectorAll('button[data-scene]')) b.addEventListener('click', () => { current = b.dataset.scene; render(current); });
addEventListener('resize', () => { fit(); paint(); });
Promise.all([load([...wanted]), document.fonts.ready]).then(() => { plant(); fit(); render(current); });
