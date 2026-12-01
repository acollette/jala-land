import { describe, expect, it } from 'vitest';
import { ASSETS, marketShareFactor, shareFactor } from './assets.js';

describe('a split (assets.ts `splits`): a price on the share the tokens first stood for', () => {
  const after = Date.UTC(2026, 10, 20, 1, 5);
  it('× the ratio of every split before the price, by the asset or by its own hedge market; none elsewhere', () => {
    expect([shareFactor(ASSETS.SNDK, after), shareFactor(ASSETS.SNDK, after + 1), shareFactor(ASSETS.NVDA, after + 1), shareFactor(undefined, after + 1)]).toEqual([1, 8, 1, 1]);
    expect([marketShareFactor('xyz:SNDK', after + 1), marketShareFactor('xyz:SNDK', after - 1), marketShareFactor('xyz:NVDA', after + 1)]).toEqual([8, 1, 1]);
    expect(shareFactor({ splits: [{ afterMs: 10, ratio: 2 }, { afterMs: 20, ratio: 5 }] }, 30)).toBe(10);
  });
});
