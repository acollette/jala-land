import { describe, expect, it } from 'vitest';
import { KINDS, type Point } from './benchmarks.js';
import type { Flow } from './flows.js';
import { dayFigures, pointAt, runningFigures, verdictOf, weekFigures } from './periods.js';

const clock = { timezone: 'Europe/Lisbon', dayClosesAt: '18:00', weekEndsOn: 4 };
const H = 3_600_000, t = (iso: string) => Date.parse(iso);
const hold = KINDS['hold-start-of-day']!, aave = KINDS['aave-v3-usdc-base']!;
/** A wallet of USDC and ETH, valued at its prices. */
function point(at: number, usdc: number, eth: number, ethUsd: number, mark: number | null = null): Point {
  return { at, value: usdc + eth * ethUsd, units: { 'base:USDC': usdc, 'base:native': eth }, px: { 'base:USDC': 1, 'base:native': ethUsd }, mark };
}

describe('the benchmarks', () => {
  it('holds the start\'s tokens at the end\'s prices', () => {
    expect(hold.growth(point(0, 100, 0.1, 2000), point(1, 0, 0, 2200))).toBeCloseTo((100 + 220) / 300 - 1, 12);
    expect(hold.growth(point(0, 100, 0, 1), { ...point(1, 0, 0, 1), px: {} })).toBeNull();
    expect(hold.growth(point(0, 0, 0, 1), point(1, 0, 0, 1))).toBeNull();
  });
  it('carries a token only Zerion priced at its start price when Zerion no longer lists it at the end', () => {
    const odd = 'base:0x00000000000000000000000000000000000000cc', start = point(0, 100, 0, 1);
    const held = { ...start, units: { ...start.units, [odd]: 10 }, px: { ...start.px, [odd]: 5 }, zerion: [odd] };
    expect(hold.growth(held, point(1, 0, 0, 1))).toBeCloseTo(0, 12);
    expect(hold.growth(held, { ...point(1, 0, 0, 1), px: { 'base:USDC': 1, [odd]: 6 } })).toBeCloseTo(10 / 150, 12);
    expect(hold.growth({ ...held, zerion: [] }, point(1, 0, 0, 1))).toBeNull(); // the judge's own price missing stays unknown
  });
  it('grows a supplied dollar as Aave\'s normalized income', () => {
    expect(aave.growth(point(0, 1, 0, 1, 1.1), point(1, 1, 0, 1, 1.1011))).toBeCloseTo(0.001, 12);
    expect(aave.growth(point(0, 1, 0, 1, null), point(1, 1, 0, 1, 1.1))).toBeNull();
  });
});

describe('a day\'s figures', () => {
  const start = t('2026-11-30T18:00:04Z'), end = t('2026-12-01T18:00:03Z');

  it('stands a close for the valued reading nearest to it, within an hour', () => {
    const pts = [point(start - 2 * H, 1, 0, 1), { ...point(start + 10_000, 1, 0, 1), value: null }, point(start + 50 * 60_000, 1, 0, 1)];
    expect(pointAt(pts, start)!.at).toBe(start + 50 * 60_000);
    expect(pointAt(pts.slice(0, 2), start)).toBeNull();
  });

  it('is positive when the return beats the benchmark, negative otherwise, unknown when either is', () => {
    expect(verdictOf(0.01, 0.005)).toBe('positive');
    expect(verdictOf(0.005, 0.005)).toBe('negative');
    expect(verdictOf(null, 0.005)).toBeNull();
  });

  it('beats holding when the wallet earned more than its tokens moved', () => {
    const h = { points: [point(start, 100, 0.1, 2000), point(start + 12 * H, 101, 0.1, 2100), point(end, 102, 0.1, 2200)], flows: [], kind: hold };
    const f = dayFigures(h, clock, '2026-12-01');
    expect(f.return).toBeCloseTo((102 + 220) / 300 - 1, 12);
    expect(f.benchmark).toBeCloseTo((100 + 220) / 300 - 1, 12);
    expect(f.verdict).toBe('positive');
  });

  it('takes the owner\'s deposit out of the return', () => {
    const deposit: Flow = { at: start + 6 * H, chain: 'base', key: 'base:USDC', units: 100, usd: 100, ref: 'x' };
    const h = { points: [point(start, 100, 0, 1), point(start + 5 * H, 100, 0, 1), point(start + 7 * H, 200, 0, 1), point(end, 201, 0, 1)], flows: [deposit], kind: hold };
    const f = dayFigures(h, clock, '2026-12-01');
    expect(f.return).toBeCloseTo(1 / 200, 9); // the dollar earned on the 200 at work after the deposit
    expect(f.verdict).toBe('positive');
  });

  it('has no figures when a close was not valued, or a flow has no price', () => {
    expect(dayFigures({ points: [point(end, 1, 0, 1)], flows: [], kind: hold }, clock, '2026-12-01')).toMatchObject({ return: null, verdict: null, problems: ['the wallet was not valued at the start of 2026-12-01'] });
    const unpriced: Flow = { at: start + H, chain: 'base', key: 'base:X', units: 1, usd: null, ref: 'y' };
    const f = dayFigures({ points: [point(start, 1, 0, 1), point(end, 1, 0, 1)], flows: [unpriced], kind: hold }, clock, '2026-12-01');
    expect(f.return).toBeNull();
    expect(f.verdict).toBeNull();
  });

  it('gives the day so far without a verdict', () => {
    const h = { points: [point(start, 100, 0, 1), point(start + 3 * H, 101, 0, 1)], flows: [], kind: hold };
    expect(runningFigures(h, clock, '2026-12-01')).toMatchObject({ return: expect.closeTo(0.01, 12), benchmark: 0, verdict: null });
    expect(runningFigures({ ...h, points: h.points.slice(0, 1) }, clock, '2026-12-01')).toBeNull();
  });
});

describe('a week\'s figures', () => {
  it('runs from the Friday close before, or the last close read before it, to its own close', () => {
    const fri = t('2026-12-04T18:00:00Z'), prevFri = t('2026-11-27T18:00:00Z'), thu = t('2026-11-26T18:00:00Z');
    const kind = KINDS['hold-start-of-day']!;
    expect(weekFigures({ points: [point(prevFri, 100, 0, 1), point(fri, 110, 0, 1)], flows: [], kind }, clock, '2026-12-04').return).toBeCloseTo(0.1, 12);
    expect(weekFigures({ points: [point(thu, 100, 0, 1), point(fri, 105, 0, 1)], flows: [], kind }, clock, '2026-12-04').return).toBeCloseTo(0.05, 12);
    expect(weekFigures({ points: [point(fri, 105, 0, 1)], flows: [], kind }, clock, '2026-12-04').verdict).toBeNull();
  });
  it('gives the wallet\'s value at its start, the base of the salary, and none when the start was not read', () => {
    const fri = t('2026-12-04T18:00:00Z'), thu = t('2026-11-26T18:00:00Z'), kind = KINDS['hold-start-of-day']!;
    expect(weekFigures({ points: [point(thu, 100, 0, 1), point(fri, 105, 0, 1)], flows: [], kind }, clock, '2026-12-04').startUsd).toBe(100);
    expect(weekFigures({ points: [point(fri, 105, 0, 1)], flows: [], kind }, clock, '2026-12-04').startUsd).toBeNull();
  });
});
