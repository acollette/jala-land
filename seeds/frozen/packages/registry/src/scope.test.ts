import { describe, expect, it } from 'vitest';
import { ASSETS, type Asset } from './assets.js';
import { outOfScope, poolOutOfScope } from './scope.js';

const pair = (a: string | null, b: string | null) => poolOutOfScope([{ symbol: a ?? 'XYZ', asset: a }, { symbol: b ?? 'XYZ', asset: b }]);

describe('the perimeter\'s rule', () => {
  it('keeps ETH and BTC out of a pool against a dollar, on either side', () => {
    expect(pair('WETH', 'USDC')).toBe('WETH against the dollar USDC: the desk takes no ETH or BTC against a dollar');
    expect(pair('USDC', 'cbBTC')).toBe('cbBTC against the dollar USDC: the desk takes no ETH or BTC against a dollar');
    expect(pair('USDT', 'WETH')).not.toBeNull();
  });
  it('takes the majors against each other, an asset against a major with both legs hedged, a stock against a dollar, two dollars or a currency', () => {
    expect(pair('WETH', 'cbBTC')).toBeNull();
    expect(pair('MORPHO', 'WETH')).toBeNull();
    expect(pair('NVDA', 'USDC')).toBeNull();
    expect(pair('USDC', 'cbHYPE')).toBeNull();
    expect(pair('EURC', 'USDC')).toBeNull();
    expect(pair('USDC', 'USDT')).toBeNull();
  });
  it('refuses a volatile leg with no hedge market, and a token the registry does not know', () => {
    const unhedged: Asset = { key: 'AERO', symbol: 'AERO', class: 'volatile', price: { kind: 'par' }, tokens: {} };
    expect(outOfScope([{ symbol: 'AERO', asset: unhedged }, { symbol: 'WETH', asset: ASSETS.WETH }])).toBe('AERO has no hedge market');
    expect(pair(null, 'USDC')).toBe('XYZ is not a registry asset');
    expect(pair('WETH', null)).toBe('XYZ is not a registry asset');
  });
});
