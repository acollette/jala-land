import test from 'node:test';
import assert from 'node:assert/strict';
import { landTime, zoned, instantOf, addDays, weekdayOf, mondayOf, minutesOf } from './clock.mjs';

test('the land\'s time is the real time, or runs from the state\'s epoch at the state\'s speed', () => {
  const real = Date.parse('2026-11-30T18:00:00Z');
  assert.equal(landTime({ epoch: null, speed: 1 }, real), real);
  const clock = { speed: 360, epoch: { real: '2026-11-30T18:00:00Z', land: '2026-11-30T15:00:00Z' } };
  assert.equal(landTime(clock, real + 10000), Date.parse('2026-11-30T16:00:00Z'));
});

test('a wall-clock time in Lisbon and its instant go both ways, across the change of hour', () => {
  for (const [date, hour, minute, utc] of [['2026-11-30', 18, 0, '2026-11-30T18:00:00Z'], ['2026-07-04', 18, 0, '2026-07-04T17:00:00Z'], ['2026-03-29', 12, 30, '2026-03-29T11:30:00Z'], ['2026-10-25', 0, 15, '2026-10-24T23:15:00Z']]) {
    const instant = instantOf(date, hour, minute, 'Europe/Lisbon');
    assert.equal(new Date(instant).toISOString(), new Date(utc).toISOString());
    const z = zoned(instant, 'Europe/Lisbon');
    assert.deepEqual([z.date, z.hour, z.minute, z.minutes], [date, hour, minute, hour * 60 + minute]);
  }
  assert.equal(zoned(Date.parse('2026-11-30T18:00:00Z'), 'Europe/Lisbon').weekday, 0);
});

test('dates count in days, and a week starts on Monday', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01'); assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(weekdayOf('2026-11-30'), 0); assert.equal(weekdayOf('2026-12-06'), 6);
  assert.equal(mondayOf('2026-12-06'), '2026-11-30'); assert.equal(mondayOf('2026-11-30'), '2026-11-30');
  assert.equal(minutesOf('18:00'), 1080);
});
