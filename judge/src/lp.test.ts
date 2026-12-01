import { describe, expect, it } from 'vitest';
import { feesOwed, rangeAmounts, rangeLabel, ticksOfInfo } from './lp.js';
import { sqrtRatioAtTick } from './frozen.js';

describe('a range position', () => {
  it('is all of the first token below its range and all of the second above it', () => {
    const L = 10n ** 18n;
    const below = rangeAmounts(sqrtRatioAtTick(-100), -60, 60, L), above = rangeAmounts(sqrtRatioAtTick(100), -60, 60, L), inside = rangeAmounts(sqrtRatioAtTick(0), -60, 60, L);
    expect(below.a1).toBe(0n);
    expect(below.a0 > 0n).toBe(true);
    expect(above.a0).toBe(0n);
    expect(inside.a0 > 0n && inside.a1 > 0n).toBe(true);
  });

  it('reads v4\'s packed ticks, negative ones included', () => {
    const pack = (lo: number, hi: number) => ((BigInt(hi) & 0xffffffn) << 32n) | ((BigInt(lo) & 0xffffffn) << 8n) | 1n;
    expect(ticksOfInfo(pack(-887220, 887220))).toEqual({ tickLower: -887220, tickUpper: 887220 });
    expect(ticksOfInfo((0xabcdefn << 56n) | pack(-60, -10))).toEqual({ tickLower: -60, tickUpper: -10 });
  });

  it('owes the fee growth since its checkpoint, across the counters\' wrap', () => {
    const Q128 = 2n ** 128n;
    expect(feesOwed(5n * Q128, 2n * Q128, 7n)).toBe(21n);
    expect(feesOwed(Q128, 2n ** 256n - Q128, 3n)).toBe(6n);
  });

  it('is named by its pair, its fee and its range', () => {
    expect(rangeLabel({ symbol: 'WETH', decimals: 18 }, { symbol: 'USDC', decimals: 6 }, 500, -201000, -199000)).toBe('WETH/USDC 0.05 % range 1867–2280');
  });
});
