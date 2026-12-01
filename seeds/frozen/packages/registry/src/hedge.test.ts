import { describe, expect, it } from 'vitest';
import { hedgeLegs, isStablePair } from './hedge.js';

describe('hedgeLegs', () => {
  it('auto hedges a pool whose every volatile leg has a market', () => {
    expect(hedgeLegs(['WETH', 'USDC'], 'auto')).toEqual([{ asset: 'WETH', venue: 'hyperliquid', market: 'ETH' }]);
    expect(hedgeLegs(['WETH', 'cbBTC'], 'auto').map((l) => l.market)).toEqual(['ETH', 'BTC']);
  });
  it('auto leaves stablecoin pools and pools with an unhedgeable leg alone', () => {
    expect(hedgeLegs(['EURC', 'USDC'], 'auto')).toEqual([]);
    expect(hedgeLegs(['USDC', 'USDT'], 'auto')).toEqual([]);
    expect(hedgeLegs(['WETH', null], 'auto')).toEqual([]); // a token the registry does not know
  });
  it('on hedges what can be hedged; off hedges nothing', () => {
    expect(hedgeLegs(['WETH', null], 'on').map((l) => l.market)).toEqual(['ETH']);
    expect(hedgeLegs(['EURC', 'USDC'], 'on')).toEqual([]);
    expect(hedgeLegs(['WETH', 'USDC'], 'off')).toEqual([]);
  });
});

describe('isStablePair', () => {
  it('is true only when both legs are known stablecoins', () => {
    expect(isStablePair(['EURC', 'USDC'])).toBe(true);
    expect(isStablePair(['WETH', 'USDC'])).toBe(false);
    expect(isStablePair(['USDC', null])).toBe(false);
  });
});
