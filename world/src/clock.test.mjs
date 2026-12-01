import test from 'node:test';
import assert from 'node:assert/strict';
import { landTime, zoned, sky, clockLabel, dayTimeLabel, closeHours } from './clock.js';

test('the land\'s time is the real time, or runs from the state\'s epoch at the state\'s speed', () => {
  const real = Date.parse('2026-11-30T18:00:00Z');
  assert.equal(landTime({ epoch: null, speed: 1 }, real), real);
  const clock = { speed: 360, epoch: { real: '2026-11-30T18:00:00Z', land: '2026-11-30T15:00:00Z' } };
  assert.equal(landTime(clock, real), Date.parse('2026-11-30T15:00:00Z'));
  assert.equal(landTime(clock, real + 10000), Date.parse('2026-11-30T16:00:00Z'));
  assert.equal(landTime({ ...clock, speed: 0 }, real + 10000), Date.parse('2026-11-30T15:00:00Z'));
});

test('an instant reads as Lisbon\'s wall clock, winter and summer', () => {
  const winter = zoned(Date.parse('2026-11-30T18:05:00Z'), 'Europe/Lisbon');
  assert.deepEqual([winter.weekday, winter.hour, winter.minute, winter.date], [0, 18, 5, '2026-11-30']);
  const summer = zoned(Date.parse('2026-07-04T23:30:00Z'), 'Europe/Lisbon');
  assert.deepEqual([summer.weekday, summer.hour, summer.date], [6, 0, '2026-07-05']);
  assert.equal(clockLabel(winter), 'Mon 18:05');
  assert.equal(dayTimeLabel(Date.parse('2026-12-05T09:07:00Z'), 'Europe/Lisbon'), 'Sat 09:07');
  assert.equal(closeHours({ dayClosesAt: '18:30' }), 18.5);
});

test('the day is light until the close, dusk follows for two hours, then night until dawn', () => {
  assert.deepEqual(sky(12), { phase: 'day', dark: 0, warm: 0 });
  assert.equal(sky(17.99).phase, 'day');
  const dusk = sky(19);
  assert.equal(dusk.phase, 'dusk'); assert.ok(dusk.dark > 0 && dusk.dark < 1 && dusk.warm > 0);
  assert.deepEqual(sky(23), { phase: 'night', dark: 1, warm: 0 });
  assert.equal(sky(3).dark, 1);
  const dawn = sky(6.5);
  assert.equal(dawn.phase, 'dawn'); assert.ok(dawn.dark > 0 && dawn.dark < 1);
  assert.equal(sky(8).dark, 0);
  assert.equal(sky(20.5, 20).phase, 'dusk'); // the close is the state's
});
