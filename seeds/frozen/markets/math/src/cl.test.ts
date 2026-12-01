import { describe, it, expect } from 'vitest';
import { amounts, inputDistance, liquidityForX, liquidityForY, overlap, priceOfTick, sqrtFromX96, sqrtOfTick, tickCeil, tickFloor, Q96 } from './cl.js';

describe('concentrated-liquidity maths', () => {
  it('converts Q64.96 and ticks consistently (pool read 2026-09-28: tick 1277, price 1.136205)', () => {
    expect(priceOfTick(1277)).toBeCloseTo(1.136205, 6);
    expect(sqrtOfTick(1277) ** 2).toBeCloseTo(priceOfTick(1277), 12);
    expect(sqrtFromX96(BigInt(Math.round(sqrtOfTick(1277) * Q96)))).toBeCloseTo(sqrtOfTick(1277), 12);
    expect(tickFloor(priceOfTick(1277))).toBe(1277);
    expect(tickCeil(priceOfTick(1277))).toBe(1277);
    expect(tickFloor(priceOfTick(1277) * 1.00005)).toBe(1277);
    expect(tickCeil(priceOfTick(1277) * 1.00005)).toBe(1278);
  });

  it('funds single-sided ranges and holds exactly the funding token outside the range', () => {
    const lo = sqrtOfTick(1280), hi = sqrtOfTick(1282);
    const ask = { lo, hi, L: liquidityForX(10_000e6, lo, hi) };
    expect(amounts(ask, sqrtOfTick(1277))).toEqual({ x: expect.closeTo(10_000e6, 0), y: 0 });
    const bid = { lo: sqrtOfTick(1272), hi: sqrtOfTick(1274), L: 0 };
    bid.L = liquidityForY(11_000e6, bid.lo, bid.hi);
    expect(amounts(bid, sqrtOfTick(1277)).y).toBeCloseTo(11_000e6, 0);
    expect(amounts(bid, sqrtOfTick(1277)).x).toBe(0);
  });

  it('crossing an ask range sells all its EURC at a price inside the range', () => {
    const lo = sqrtOfTick(1280), hi = sqrtOfTick(1282);
    const ask = { lo, hi, L: liquidityForX(10_000e6, lo, hi) };
    const after = amounts(ask, hi);
    expect(after.x).toBe(0);
    const avgPrice = after.y / 10_000e6;
    expect(avgPrice).toBeGreaterThan(priceOfTick(1280));
    expect(avgPrice).toBeLessThan(priceOfTick(1282));
    // Geometric mean of the bounds is the exact average execution price of a full crossing.
    expect(avgPrice).toBeCloseTo(lo * hi, 12);
  });

  it('value is conserved along a path apart from the price it trades at (no free tokens)', () => {
    const p = { lo: sqrtOfTick(1270), hi: sqrtOfTick(1290), L: 5e13 };
    const a = amounts(p, sqrtOfTick(1275)), b = amounts(p, sqrtOfTick(1285));
    const dx = a.x - b.x, dy = b.y - a.y; // sold dx EURC for dy USDC while the price rose
    expect(dy / dx).toBeGreaterThan(priceOfTick(1275));
    expect(dy / dx).toBeLessThan(priceOfTick(1285));
    expect(dy).toBeCloseTo(p.L * inputDistance(sqrtOfTick(1275), sqrtOfTick(1285)), 3);
    // Going back down the same path pays in exactly the EURC that was sold on the way up.
    expect(dx).toBeCloseTo(p.L * inputDistance(sqrtOfTick(1285), sqrtOfTick(1275)), 3);
  });

  it('computes path overlap in the direction of travel', () => {
    expect(overlap(1, 3, 2, 4)).toEqual({ from: 2, to: 3 });
    expect(overlap(3, 1, 2, 4)).toEqual({ from: 3, to: 2 });
    expect(overlap(1, 1.5, 2, 4)).toBeUndefined();
  });
});
