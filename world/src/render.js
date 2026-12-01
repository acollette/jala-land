// Painting a frame: the ground, the routes, everything that stands or moves sorted back to front, the night and its
// lights, then the names, the plaques and the agents' tags at the screen's own size. The look is the draft's.

import { TW, TH, ISLANDS, island, thingAt, foot, iso, uniso, allStands } from './geo.js';
import { pointAt } from './route.js';
import { CELL, charCell, shipFrame, SHIP_FRAMES } from './sprites.js';
import { COLOURS, images } from './terrain.js';
import { plaqueLines } from './format.js';
import { boughtThings } from './purse.js';

const MARK_COLOURS = { ahead: '#9fe08a', behind: '#f0a58c', unknown: '#c9d3dc', plain: '#e8dcc0' };

export class Renderer {
  constructor(canvas, ground, statics) {
    this.canvas = canvas; this.ground = ground; this.statics = statics;
    this.view = { zoom: 1, ox: 0, oy: 0 };
    this.hits = []; // what can be clicked, in canvas pixels
    this.debug = false;
  }

  get dpr() { return window.devicePixelRatio || 1; }

  resize() {
    this.canvas.width = Math.round(innerWidth * this.dpr); this.canvas.height = Math.round(innerHeight * this.dpr);
  }

  /** The view that shows all the islands with a margin of sea, as the draft opened. */
  fit() {
    const dpr = this.dpr, w = this.canvas.width, h = this.canvas.height, v = this.view;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const i of ISLANDS) {
      const [x, y] = iso(i.cx, i.cy), iw = (i.r * i.sea + 2) * TW * 0.75, ih = (i.r * i.sea + 2) * TH * 0.75;
      x0 = Math.min(x0, x - iw); x1 = Math.max(x1, x + iw); y0 = Math.min(y0, y - ih - 220); y1 = Math.max(y1, y + ih + 200);
    }
    v.zoom = Math.min(w / (x1 - x0), h / (y1 - y0));
    v.ox = (w - (x0 + x1) * v.zoom) / 2; v.oy = (h - (y0 + y1) * v.zoom) / 2 + 14 * dpr;
  }

  /** Look at a tile position, at a zoom given in screen pixels per world pixel. */
  lookAt(x, y, zoom = null) {
    const v = this.view, [wx, wy] = foot(x, y);
    if (zoom) v.zoom = zoom * this.dpr;
    v.ox = this.canvas.width / 2 - wx * v.zoom; v.oy = this.canvas.height / 2 - wy * v.zoom;
  }
  focus(islandId, zoom = null) {
    const i = island(islandId);
    this.lookAt(i.cx, i.cy, zoom ?? Math.min(1.1, Math.min(innerWidth, innerHeight) / ((i.r * i.sea + 3) * TW * 1.15)));
  }
  zoomAt(px, py, factor) {
    const v = this.view, z = Math.min(3 * this.dpr, Math.max(0.05 * this.dpr, v.zoom * factor));
    v.ox = px - ((px - v.ox) * z) / v.zoom; v.oy = py - ((py - v.oy) * z) / v.zoom; v.zoom = z;
  }
  /** Canvas pixels to a tile position. */
  toTile(px, py) {
    const v = this.view;
    return uniso((px - v.ox) / v.zoom, (py - v.oy) / v.zoom - TH / 2);
  }
  on(x, y) { const [wx, wy] = iso(x, y), v = this.view; return [v.ox + wx * v.zoom, v.oy + wy * v.zoom]; }

  /**
   * Paint one frame.
   *   moving: { agents, boats, routes } from the scene
   *   light: { dark, warm } from the land's clock; state: the land; judge: the judge's file or null (the values on
   *   the plaques); tick: a running clock in ms for what animates
   */
  paint({ moving, light, state, judge, tick }) {
    const g = this.canvas.getContext('2d'), v = this.view, z = v.zoom, dpr = this.dpr, W = this.canvas.width, H = this.canvas.height;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = COLOURS.deep[0]; g.fillRect(0, 0, W, H);
    g.imageSmoothingEnabled = z < 1;
    g.setTransform(z, 0, 0, z, v.ox, v.oy);
    // What of the world is on the screen, in world pixels.
    const vx0 = -v.ox / z, vy0 = -v.oy / z, vx1 = vx0 + W / z, vy1 = vy0 + H / z;
    for (const c of this.ground) {
      if (c.x > vx1 || c.y > vy1 || c.x + c.canvas.width < vx0 || c.y + c.canvas.height < vy0) continue;
      // A hair wider than the piece, so that no seam shows between two pieces at a fractional zoom.
      g.drawImage(c.canvas, c.x, c.y, c.canvas.width + 0.5, c.canvas.height + 0.5);
    }

    // The routes of the boats at sea, dotted as in the draft, from the boat to where it is going.
    g.fillStyle = '#f3e7b0';
    for (const r of moving.routes) {
      for (let t = Math.ceil(r.from / 0.035) * 0.035 + 0.02; t <= 1; t += 0.035) {
        const p = pointAt(r.line, t), [x, y] = iso(p.x, p.y);
        g.fillRect(Math.round(x) - 3, Math.round(y) + TH / 2 - 1, 6, 3);
      }
    }
    // A wake behind a boat under sail.
    for (const b of moving.boats) {
      if (!b.sailing) continue;
      const [bx, by] = foot(b.x, b.y), dx = b.view.endsWith('w') ? 1 : -1, dy = b.view.startsWith('s') ? -1 : 1;
      for (let k = 1; k <= 5; k++) {
        const wob = Math.sin(tick / 180 + k * 1.7) * 2;
        g.fillStyle = `rgba(234, 244, 240, ${0.75 - k * 0.13})`;
        g.fillRect(Math.round(bx + dx * (10 + k * 11) + wob), Math.round(by + dy * (5 + k * 5.5)), 8 - k, 2);
      }
    }

    // Everything that stands or moves, back to front.
    // An island's works turn when its team's programs run; its fire burns when someone is there.
    const running = new Set(Object.values(state.teams).filter((t) => t.programs.running === true).map((t) => t.island));
    const peopled = new Set(moving.agents.map((a) => a.island));
    const draws = [], works = [];
    // What the teams bought stands among what the facts put there.
    for (const d of [...this.statics, ...boughtThings(state)]) {
      if (!images[d.img]) continue;
      const im = images[d.img], s = d.scale ?? 1, [cx, cy] = iso(d.x, d.y), w = im.width * s, h = im.height * s, left = Math.round(cx - w / 2), top = Math.round(cy + TH / 2 - h * d.a);
      if (left > vx1 || top > vy1 || left + w < vx0 || top + h + 40 < vy0) continue;
      draws.push({ key: d.key, order: 0, kind: 'static', d, im, left, top, w, h });
      // The building where a team's programs run opens the team's desk when clicked.
      if (d.thing?.works) works.push({ left: v.ox + left * z, top: v.oy + top * z, w: w * z, h: h * z, desk: d.on.id });
    }
    for (const b of moving.boats) draws.push({ key: b.key, order: 1, kind: 'boat', b });
    for (const a of moving.agents) draws.push({ key: a.key, order: 2, kind: 'agent', a });
    draws.sort((p, q) => p.key - q.key || p.order - q.order);
    for (const it of draws) {
      if (it.kind === 'static') {
        g.drawImage(it.im, it.left, it.top, it.w, it.h);
        const t = it.d.thing;
        if (t?.works && running.has(it.d.on.id)) this.works(g, t.works, it, tick);
        if (t?.fire && peopled.has(it.d.on.id)) this.fire(g, it, tick);
      } else if (it.kind === 'boat') this.boat(g, it.b);
      else this.agent(g, it.a);
    }

    // Night: the draft's blue veil, by how dark the land's hour is, with a warm wash at dusk and dawn, then the lights.
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (light.warm > 0.01) { g.fillStyle = `rgba(255, 130, 60, ${0.16 * light.warm})`; g.fillRect(0, 0, W, H); }
    if (light.dark > 0.01) {
      g.fillStyle = `rgba(10, 18, 52, ${0.55 * light.dark})`; g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'lighter';
      const flick = 1 + Math.sin(tick / 130) * 0.04 + Math.sin(tick / 57) * 0.03;
      const glow = (x, y, r, strength, lift = 0) => {
        const [sx, sy0] = this.on(x, y), sy = sy0 + (TH / 2 - lift) * z, rr = r * z * flick;
        if (sx + rr < 0 || sy + rr < 0 || sx - rr > W || sy - rr > H) return;
        const grad = g.createRadialGradient(sx, sy, 10 * z, sx, sy, rr);
        grad.addColorStop(0, `rgba(255, 190, 90, ${strength * light.dark})`); grad.addColorStop(1, 'rgba(255, 190, 90, 0)');
        g.fillStyle = grad; g.fillRect(sx - rr, sy - rr, rr * 2, rr * 2);
      };
      // The lights the facts declare (the tavern's windows, the beacon), a fire where someone is, and a lamp wherever
      // an agent is, on land or aboard.
      const byFire = new Set();
      for (const i of ISLANDS) for (const t of i.things) {
        if (t.glow) glow(...thingAt(i, t), t.glow.r, t.glow.strength, t.glow.lift);
        if (t.fire && peopled.has(i.id)) { glow(...thingAt(i, t), 140, 0.34, 10); byFire.add(i.id); }
      }
      // Those around a fire need no lamp of their own: light on light would wash them out.
      for (const a of moving.agents) if (!byFire.has(a.island)) glow(a.x, a.y, a.afloat ? 70 : 120, a.afloat ? 0.28 : 0.36, 30);
      g.globalCompositeOperation = 'source-over';
    }

    this.labels(g, moving, state, judge, works);
  }

  boat(g, b) {
    const im = images[b.sprite];
    if (!im) return;
    const { frame, mirror } = shipFrame(b.view, b.roll), sw = im.width / SHIP_FRAMES, sh = im.height, s = 2;
    const [cx, cy] = iso(b.x, b.y), left = Math.round(cx - (sw * s) / 2), top = Math.round(cy + TH / 2 - sh * s * 0.78) + (b.bob ?? 0);
    if (!mirror) { g.drawImage(im, sw * frame, 0, sw, sh, left, top, sw * s, sh * s); return; }
    g.save(); g.translate(left + sw * s, top); g.scale(-1, 1);
    g.drawImage(im, sw * frame, 0, sw, sh, 0, 0, sw * s, sh * s);
    g.restore();
  }

  agent(g, a) {
    const im = images[a.sprite] ?? images['chars/fable'];
    if (!im) return;
    const [fx, fy] = foot(a.x, a.y), c = charCell(a.anim, a.dir, a.frame);
    if (a.live) {
      // Lit when its session is live.
      g.fillStyle = 'rgba(255, 226, 130, 0.38)'; g.beginPath(); g.ellipse(fx, fy - a.lift, 22, 11, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(255, 244, 190, 0.5)'; g.beginPath(); g.ellipse(fx, fy - a.lift, 13, 6.5, 0, 0, Math.PI * 2); g.fill();
    }
    const size = CELL * (a.scale ?? 1);
    g.drawImage(im, c.sx, c.sy, c.sw, c.sh, Math.round(fx - size / 2), Math.round(fy - size * 0.9 - a.lift), size, size);
  }

  /** The mill and the mine at work: the team's programs run. Drawn only when the state says they do. */
  works(g, kind, it, tick) {
    const s = it.w / it.im.width, at = (px, py) => [it.left + px * s, it.top + py * s];
    if (kind === 'mill') {
      // Paddles going round the wheel, water falling from it, smoke from the chimney.
      const [cx, cy] = at(100, 108), turn = tick / 900;
      for (let k = 0; k < 8; k++) {
        const a = turn + (k * Math.PI) / 4, x = cx + Math.cos(a) * 21 * s * 0.62, y = cy + Math.sin(a) * 21 * s;
        g.fillStyle = Math.sin(a) < -0.2 ? '#d9c39a' : '#8a6a44'; g.fillRect(Math.round(x) - 2, Math.round(y) - 2, 4, 4);
      }
      for (let k = 0; k < 5; k++) {
        const f = (tick / 700 + k / 5) % 1, [x, y] = at(86 + k * 5, 128 + f * 12);
        g.fillStyle = `rgba(201, 251, 242, ${0.9 - f * 0.7})`; g.fillRect(Math.round(x), Math.round(y), 3, 3);
      }
      this.smoke(g, at(119, 6), tick, 'rgba(226, 226, 220,');
    } else if (kind === 'mine') {
      // Sparks at the mouth of the mine, the pulley turning, dust above.
      const [mx, my] = at(70, 172);
      for (let k = 0; k < 6; k++) {
        const f = (tick / 520 + k * 0.37) % 1, a = k * 2.4 + Math.floor(tick / 520 + k * 0.37) * 1.3;
        g.fillStyle = f < 0.5 ? '#ffe9a3' : '#ffab4a';
        g.fillRect(Math.round(mx + Math.cos(a) * 16 * f), Math.round(my - 6 - Math.abs(Math.sin(a)) * 20 * f + f * f * 12), 3, 3);
      }
      const [px, py] = at(88, 46), turn = tick / 600;
      for (let k = 0; k < 4; k++) { const a = turn + (k * Math.PI) / 2; g.fillStyle = '#c9c2b0'; g.fillRect(Math.round(px + Math.cos(a) * 9) - 1, Math.round(py + Math.sin(a) * 12) - 1, 3, 3); }
      this.smoke(g, at(96, 150), tick, 'rgba(190, 184, 170,', 0.6);
    }
  }
  smoke(g, [x, y], tick, colour, strength = 1) {
    for (let k = 0; k < 4; k++) {
      const f = (tick / 2600 + k / 4) % 1, size = 4 + Math.round(f * 8);
      g.fillStyle = `${colour} ${(0.7 * (1 - f) * strength).toFixed(2)})`;
      g.fillRect(Math.round(x + Math.sin(f * 5 + k) * 6 + f * 10) - size / 2, Math.round(y - f * 46) - size / 2, size, size);
    }
  }
  /** The fire at the tavern, lit when someone is at the table. */
  fire(g, it, tick) {
    const cx = it.left + it.w / 2, base = it.top + it.h * 0.7;
    for (let k = 0; k < 7; k++) {
      const f = (tick / 420 + k * 0.29) % 1, w = 10 - f * 8, x = cx + Math.sin(k * 2.1 + tick / 300) * 7 * (1 - f);
      g.fillStyle = f < 0.35 ? '#fff0a8' : f < 0.7 ? '#ffb347' : '#f0622e';
      g.fillRect(Math.round(x - w / 2), Math.round(base - f * 34 - 4), Math.max(2, Math.round(w)), Math.max(2, Math.round(w)));
    }
  }

  banner(g, text, x, y, size, fg, bg) {
    g.font = `${size}px PressStart, monospace`;
    const w = g.measureText(text).width, box = { left: Math.round(x - w / 2 - 6), top: Math.round(y - size - 4), w: Math.round(w + 12), h: size + 9 };
    if (bg) { g.fillStyle = bg; g.fillRect(box.left, box.top, box.w, box.h); }
    g.fillStyle = fg; g.fillText(text, Math.round(x - w / 2), Math.round(y));
    return box;
  }

  /** The names, the plaques and the agents' tags; what can be clicked, the buildings of `works` underneath the rest. */
  labels(g, moving, state, judge, works) {
    const z = this.view.zoom, dpr = this.dpr;
    this.hits = [...works];
    for (const i of ISLANDS) {
      const [x, y] = this.on(i.cx + i.r * 0.75, i.cy + i.r * 0.75), [teamId, team] = Object.entries(state.teams).find(([, t]) => t.island === i.id) ?? [];
      const box = this.banner(g, i.name, x, y + 34 * z, 10 * dpr, '#1b2230', '#f3d98b');
      this.hits.push({ ...box, island: i.id });
      if (z < 0.2 * dpr) continue; // from far away (a phone's screen) the names alone, or they cover the sea
      g.font = `${12 * dpr}px Departure, monospace`; g.fillStyle = '#e8dcc0';
      // Under the name: what the island is for, or whose it is.
      const sub = team ? team.name + (team.status === 'paused' ? ' · paused' : '') : i.sub;
      g.fillText(sub, Math.round(x - g.measureText(sub).width / 2), Math.round(y + 34 * z + 18 * dpr));
      if (!team) continue;
      // The plaque: the value, then the day and the week against the benchmark, then the purse. Unknown is a dash.
      for (const [k, line] of plaqueLines(team, judge?.teams?.[teamId] ?? null).entries()) {
        g.fillStyle = MARK_COLOURS[line.mark];
        g.fillText(line.text, Math.round(x - g.measureText(line.text).width / 2), Math.round(y + 34 * z + (34 + k * 15) * dpr));
      }
    }
    for (const i of ISLANDS) for (const t of i.things) {
      if (!t.label || z < 0.6 * dpr) continue; // read when the Patron looks closer
      const [x, y] = this.on(...thingAt(i, t));
      g.font = `${10 * dpr}px Departure, monospace`; g.fillStyle = '#f3e7b0';
      g.fillText(t.label, Math.round(x - g.measureText(t.label).width / 2), Math.round(y + 30 * z));
    }
    // Two agents side by side: the second name goes above the first, so that both are read.
    const boxes = [];
    g.font = `${11 * dpr}px Departure, monospace`;
    for (const a of [...moving.agents].sort((p, q) => q.key - p.key)) {
      const [x, y] = this.on(a.x, a.y), w = g.measureText(a.label).width + 8 + (a.live ? 9 * dpr : 0), h = 16 * dpr, left = Math.round(x - w / 2);
      let top = Math.round(y - (84 * (a.scale ?? 1) + a.lift + (a.afloat ? 56 : 0)) * z - 12 * dpr);
      while (boxes.some((b) => left < b.left + b.w && left + w > b.left && top < b.top + h && top + h > b.top)) top -= h + 2 * dpr;
      boxes.push({ left, top, w, h });
      g.fillStyle = 'rgba(16, 29, 45, 0.85)'; g.fillRect(left, top, Math.round(w), h);
      if (a.live) { g.fillStyle = '#9fe08a'; g.fillRect(left + 4, top + 5 * dpr, 5 * dpr, 5 * dpr); }
      g.fillStyle = a.paused ? '#c9d3dc' : '#ffffff'; g.fillText(a.label, left + 4 + (a.live ? 9 * dpr : 0), top + 12 * dpr);
      this.hits.push({ left, top, w, h, agent: a.id });
      if (a.bubble) {
        // What its live session is doing, as claude-ville observed it.
        const bw = g.measureText(a.bubble).width + 10, bl = Math.round(x - bw / 2);
        let bt = top - h - 5 * dpr;
        while (boxes.some((b) => bl < b.left + b.w && bl + bw > b.left && bt < b.top + h && bt + h > b.top)) bt -= h + 2 * dpr;
        boxes.push({ left: bl, top: bt, w: bw, h });
        g.fillStyle = '#f3e7b0'; g.fillRect(bl, bt, Math.round(bw), h); g.fillRect(Math.round(x) - 3 * dpr, bt + h, 6 * dpr, 3 * dpr);
        g.fillStyle = '#1b2230'; g.fillText(a.bubble, bl + 5, bt + 12 * dpr);
      }
    }
    if (this.debug) this.spots(g);
  }

  /** For checking the spots: every standing place of every spot, with its roster place. */
  spots(g) {
    const dpr = this.dpr;
    g.font = `${9 * dpr}px Departure, monospace`;
    for (const s of allStands()) {
      const [x, y0] = this.on(s.at[0], s.at[1]), y = y0 + (TH / 2) * this.view.zoom;
      g.fillStyle = s.seat === 0 ? '#ff3b6b' : '#ffd24a'; g.fillRect(x - 3, y - 3, 6, 6);
      g.fillStyle = '#ffffff'; g.fillText(`${s.seat}`, x + 5, y + 3);
    }
  }
}
