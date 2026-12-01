// The ground and what never moves: the sea, the islands, the palms and bushes drawn here pixel by pixel, the trees and
// the things standing on the islands. All of it is the draft the owner validated (draft.js), drawn the same way; only
// the bookkeeping differs: the ground is painted once into a few canvases, and the sprites are listed once, sorted by
// depth, so that boats and agents can be drawn among them every frame.

import { TW, TH, N, WORLD_W, WORLD_H, ISLANDS, iso, hash, tile, thingAt, allStands } from './geo.js';

export const COLOURS = {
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

export const images = {};
export function load(names) {
  return Promise.all(names.map((n) => new Promise((ok) => {
    if (images[n]) return ok();
    const im = new Image(); im.onload = () => { images[n] = im; ok(); }; im.onerror = () => ok(); im.src = `assets/${n}.png`;
  })));
}

function diamond(g, sx, sy, fill) {
  g.fillStyle = fill; g.beginPath();
  g.moveTo(sx, sy); g.lineTo(sx + TW / 2, sy + TH / 2); g.lineTo(sx, sy + TH); g.lineTo(sx - TW / 2, sy + TH / 2);
  g.closePath(); g.fill();
}

let grid = null;
function tiles() {
  if (grid) return grid;
  grid = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) grid.push({ x, y, ...tile(x, y) });
  return grid;
}
const at = (x, y) => (x < 0 || y < 0 || x >= N || y >= N ? { kind: 'deep' } : tiles()[y * N + x]);

function drawTerrain(g) {
  g.fillStyle = COLOURS.deep[0]; g.fillRect(0, 0, WORLD_W, WORLD_H);
  const land = (t) => t.kind === 'grass' || t.kind === 'sand';
  for (const t of [...tiles()].sort((a, b) => a.x + a.y - (b.x + b.y))) {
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
}

/** The ground, painted once. In pieces: a phone refuses a single canvas as large as the whole sea. */
export function paintGround(piece = 2048) {
  const chunks = [];
  for (let y = 0; y < WORLD_H; y += piece) for (let x = 0; x < WORLD_W; x += piece) {
    const c = document.createElement('canvas'); c.width = Math.min(piece, WORLD_W - x); c.height = Math.min(piece, WORLD_H - y);
    const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.translate(-x, -y);
    drawTerrain(g);
    chunks.push({ canvas: c, x, y });
  }
  return chunks;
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
export function plant() {
  images['veg/palm.a'] = palm(30, 2, false);
  images['veg/palm.b'] = palm(38, 3, true);
  images['veg/bush'] = bush();
}

/** The sprites the islands need before they can be drawn: their things and their trees (palms and bushes are drawn). */
export function islandImages() {
  return [...new Set(ISLANDS.flatMap((i) => [...i.things.map((t) => t.img), ...i.trees.filter((t) => t.startsWith('tree.')).map((t) => `veg/${t}`)]))];
}

/** Everything that stands still, as a list of sprites to draw, back to front. */
export function standing() {
  const P = 0.92, draws = [];
  const put = (img, x, y, a, o = {}) => { if (images[img]) draws.push({ img, x, y, a, key: x + y, ...o }); };
  // A tree stands on a grass tile no building, square or agent needs.
  const things = ISLANDS.flatMap((i) => i.things.map((t) => ({ t, on: i, at: thingAt(i, t) })));
  const busy = [...things.map(({ t, at: [x, y] }) => [x, y, t.img.startsWith('buildings') ? 2.6 : 1.2]), ...allStands().map((s) => [s.at[0], s.at[1], s.seat === 0 ? 1.2 : 0.9])];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const t = at(x, y);
    if (t.kind !== 'grass' || !t.owner.trees.length || hash(x, y, 3) > t.owner.wood) continue;
    if (Math.hypot(x - t.owner.cx, y - t.owner.cy) < 1.6 || busy.some(([bx, by, r]) => Math.hypot(x - bx, y - by) < r)) continue;
    put(`veg/${t.owner.trees[Math.floor(hash(x, y, 5) * t.owner.trees.length)]}`, x, y, P);
  }
  for (const { t, on, at: [x, y] } of things) put(t.img, x, y, t.a, { scale: t.scale, thing: t, on });
  return draws.sort((p, q) => p.key - q.key);
}
