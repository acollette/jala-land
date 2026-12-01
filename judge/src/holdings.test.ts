import { describe, expect, it } from 'vitest';
import { assemble, type Piece } from './holdings.js';

const usdc: Piece = { chain: 'base', protocol: 'wallet', what: 'USDC', amount: 100, parts: [{ key: 'base:USDC', units: 100 }] };
const debt: Piece = { chain: 'base', protocol: 'aave-v3', what: 'USDC borrowed', amount: -40, parts: [{ key: 'base:USDC', units: -40 }] };
const range: Piece = { chain: 'base', protocol: 'uniswap-v3', what: 'WETH/USDC', amount: null, parts: [{ key: 'base:WETH', units: 0.5 }, { key: 'base:USDC', units: 1000 }] };

describe('a wallet\'s value', () => {
  it('adds every piece at its tokens\' prices, a debt against its token', () => {
    const a = assemble([usdc, debt, range], { 'base:USDC': 0.999, 'base:WETH': 2000 });
    expect(a.value).toBeCloseTo(60 * 0.999 + 1000 + 1000 * 0.999, 9);
    expect(a.units).toEqual({ 'base:USDC': 1060, 'base:WETH': 0.5 });
    expect(a.positions.map((p) => p.usd)).toEqual([99.9, -39.96, expect.closeTo(1999, 9)]);
    expect(a.problems).toEqual([]);
  });

  it('is unknown, never smaller, when a token has no price', () => {
    const a = assemble([usdc, range], { 'base:USDC': 1 });
    expect(a.value).toBeNull();
    expect(a.positions[1]!.usd).toBeNull();
    expect(a.problems).toEqual(['WETH/USDC on base: no price for WETH']);
  });

  it('takes Zerion\'s price only where the judge has none, and marks what is Zerion\'s', () => {
    const odd: Piece = { chain: 'base', protocol: 'uniswap-v4', what: 'ODD/USDC', amount: null, parts: [{ key: 'base:0x00000000000000000000000000000000000000cc', units: 3 }, { key: 'base:USDC', units: 10 }] };
    const vault: Piece = { chain: 'base', protocol: 'morpho', what: 'USDC deposit', amount: 40, parts: [{ key: 'base:USDC', units: 40 }], zerion: true };
    const a = assemble([usdc, odd, vault], { 'base:USDC': 1 }, undefined, { 'base:USDC': 0.5, 'base:0x00000000000000000000000000000000000000cc': 2 });
    expect(a.positions.map((p) => [p.usd, p.source])).toEqual([[100, 'judge'], [16, 'zerion'], [40, 'zerion']]);
    expect(a.value).toBe(156);
    expect(a.zerion).toEqual(['base:0x00000000000000000000000000000000000000cc', 'base:USDC']);
  });

  it('is zero for a wallet that holds nothing', () => {
    expect(assemble([], {}).value).toBe(0);
  });
});
