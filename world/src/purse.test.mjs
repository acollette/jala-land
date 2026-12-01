import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { facts } from './facts.for-tests.mjs';
import { island, thingAt } from './geo.js';
import { teamBoat, shopImages, boughtThings, purseHtml } from './purse.js';
import { DASH } from './format.js';

const [team] = facts.teams, home = island(team.island), builds = facts.purse.shop.filter((i) => i.kind === 'build');
const purse = (more) => ({ coins: 12.4, earned: 30, grown: -0.6, spent: 17, shortUsd: 0, lastPay: { week: '2026-12-07', coins: 30 }, builds: [], boat: null, passes: [], recent: [], ...more });
const when = (time) => time.slice(0, 10);

test('every image the shop may put on the map is one of the map\'s own', () => {
  for (const img of shopImages()) assert.ok(existsSync(new URL(`../assets/${img}.png`, import.meta.url)), img);
  assert.ok(shopImages().length >= builds.length);
});

test('a team sails the boat it bought, else the one the facts give it', () => {
  const boat = facts.purse.shop.find((i) => i.kind === 'boat');
  assert.equal(teamBoat(team), `props/harborShip.${team.boat}`);
  assert.equal(teamBoat(team, purse({ boat: boat.id })), `props/harborShip.${boat.boat}`);
  assert.equal(teamBoat(team, purse({ boat: 'a raft nobody sells' })), `props/harborShip.${team.boat}`);
});

test('what a team built stands on the plot of its island the shop gives it; what has no name is not drawn', () => {
  const state = { teams: { [team.id]: { island: home.id, purse: purse({ builds: [builds[1].id, builds[0].id, 'a palace'] }) }, other: { island: home.id } } };
  const things = boughtThings(state), plot = home.plots[builds[1].plot];
  assert.deepEqual(things.map((t) => [t.img, t.scale]), [[builds[1].img, builds[1].scale], [builds[0].img, builds[0].scale]]);
  assert.deepEqual([things[0].x, things[0].y], thingAt(home, { dx: plot[0], dy: plot[1] }));
  assert.deepEqual(boughtThings(null), []);
});

test('the purse in the panel: what it holds, how it came, what it owns, its last purchases; none is said so', () => {
  const html = purseHtml(purse({ builds: [builds[0].id], recent: [{ time: '2026-12-08T10:00:00Z', item: builds[0].id, coins: builds[0].price, note: 'for the view' }, { time: '2026-12-09T10:00:00Z', item: 'data', coins: -25, note: '<b>refused</b>' }] }), when);
  assert.match(html, /<dt>coins<\/dt><dd>12\.40 coins<\/dd>/);
  assert.match(html, /<dt>grown<\/dt><dd>−0\.60 coins<\/dd>/);
  assert.match(html, /30\.00 coins for the week of 2026-12-07/);
  assert.ok(html.includes(`<dt>owns</dt><dd>${builds[0].name}</dd>`));
  assert.ok(html.indexOf('2026-12-09') < html.indexOf('2026-12-08')); // the newest first
  assert.match(html, /25\.00 coins back/);
  assert.ok(html.includes('&lt;b&gt;refused&lt;/b&gt;') && !html.includes('<b>refused'));
  assert.doesNotMatch(html, /below its mark/);
  assert.match(purseHtml(purse({ shortUsd: 1.5, lastPay: null }), when), /<dt>last pay<\/dt><dd>–<\/dd>[\s\S]*\$1\.50 of excess to make up/);
  assert.match(purseHtml(null, when), /No purse yet/);
  assert.equal(DASH, '–');
});
