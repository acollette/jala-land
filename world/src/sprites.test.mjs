import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, DIRECTIONS, dirFromVelocity, charCell, shipView, shipFrame, facingForView } from './sprites.js';

test('a screen velocity picks the column of the character sheet: S, SE, E, NE, N, NW, W, SW', () => {
  const headings = { s: [0, 1], se: [1, 1], e: [1, 0], ne: [1, -1], n: [0, -1], nw: [-1, -1], w: [-1, 0], sw: [-1, 1] };
  for (const [name, [vx, vy]] of Object.entries(headings)) assert.equal(DIRECTIONS[dirFromVelocity(vx, vy)], name);
  assert.equal(dirFromVelocity(0, 0), null);
  // A walk along a tile row goes two across for one down on the screen: that is south-east.
  assert.equal(DIRECTIONS[dirFromVelocity(32, 16)], 'se');
});

test('the walk is rows 0 to 5 of the sheet and the idle rows 6 to 9, in 92 px cells', () => {
  assert.deepEqual(charCell('walk', 2, 0), { sx: 2 * CELL, sy: 0, sw: CELL, sh: CELL });
  assert.equal(charCell('walk', 0, 5).sy, 5 * CELL);
  assert.equal(charCell('walk', 0, 6).sy, 0);
  assert.equal(charCell('idle', 7, 0).sy, 6 * CELL);
  assert.equal(charCell('idle', 7, 3).sy, 9 * CELL);
  assert.equal(charCell('idle', 7, 4).sy, 6 * CELL);
  assert.equal(charCell('idle', 7, 0).sx, 7 * CELL);
});

test('a ship shows the view nearest its heading and holds it through a small change of course', () => {
  assert.equal(shipView(-32, 16), 'sw'); assert.equal(shipView(32, 16), 'se');
  assert.equal(shipView(-32, -16), 'nw'); assert.equal(shipView(32, -16), 'ne');
  // Due west is between two views: whichever is shown stays.
  assert.equal(shipView(-1, 0.05, 'nw'), 'nw'); assert.equal(shipView(-1, -0.05, 'sw'), 'sw');
  assert.equal(shipView(1, 0, 'sw'), 'se'); // a real turn changes it
  assert.equal(shipView(0, 0, 'ne'), 'ne');
});

test('the strip holds the south-west view in frames 0 to 4 and the north-west in 5 to 9; east is their mirror', () => {
  assert.deepEqual(shipFrame('sw', 0), { frame: 2, mirror: false });
  assert.deepEqual(shipFrame('nw', 0), { frame: 7, mirror: false });
  assert.deepEqual(shipFrame('se', -1), { frame: 1, mirror: true });
  assert.deepEqual(shipFrame('ne', 2), { frame: 9, mirror: true });
  assert.equal(shipFrame('sw', 9).frame, 4); assert.equal(shipFrame('sw', -9).frame, 0);
  assert.equal(DIRECTIONS[facingForView('nw')], 'nw');
});
