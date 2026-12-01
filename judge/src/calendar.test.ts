import { describe, expect, it } from 'vitest';
import { closeOf, dayOf, endsWeek, lastClosed, nextRead } from './calendar.js';

const clock = { timezone: 'Europe/Lisbon', dayClosesAt: '18:00', weekEndsOn: 4 };
const at = (iso: string) => Date.parse(iso);

describe('the judge\'s days', () => {
  it('closes at 18:00 in Lisbon, winter and summer time alike', () => {
    expect(new Date(closeOf(clock, '2026-12-01')).toISOString()).toBe('2026-12-01T18:00:00.000Z');
    expect(new Date(closeOf(clock, '2026-07-01')).toISOString()).toBe('2026-07-01T17:00:00.000Z');
  });

  it('gives an instant the day that runs from the close before (excluded) to its close (included)', () => {
    expect(dayOf(clock, at('2026-12-01T17:59:59Z'))).toBe('2026-12-01');
    expect(dayOf(clock, at('2026-12-01T18:00:00Z'))).toBe('2026-12-01');
    expect(dayOf(clock, at('2026-12-01T18:00:01Z'))).toBe('2026-12-02');
    expect(dayOf(clock, at('2026-12-01T23:30:00Z'))).toBe('2026-12-02');
  });

  it('knows the last day closed', () => {
    expect(lastClosed(clock, at('2026-12-01T17:59:59Z'))).toBe('2026-11-30');
    expect(lastClosed(clock, at('2026-12-01T18:00:00Z'))).toBe('2026-12-01');
  });

  it('ends the week on the weekday of the facts', () => {
    expect(endsWeek(clock, '2026-12-04')).toBe(true); // a Friday
    expect(endsWeek(clock, '2026-12-05')).toBe(false);
  });

  it('reads next at the next whole hour, or at the close when that comes first', () => {
    expect(new Date(nextRead(clock, at('2026-12-01T16:20:00Z'))).toISOString()).toBe('2026-12-01T17:00:00.000Z');
    expect(new Date(nextRead({ ...clock, dayClosesAt: '18:30' }, at('2026-12-01T18:10:00Z'))).toISOString()).toBe('2026-12-01T18:30:00.000Z');
    expect(new Date(nextRead(clock, at('2026-12-01T18:00:00Z'))).toISOString()).toBe('2026-12-01T19:00:00.000Z');
  });
});
