import { describe, expect, it } from 'vitest';
import { ASSET_LIST } from './frozen.js';
import { fillGaps, parsePositions } from './gaps.js';

const usdc = ASSET_LIST.find((a) => a.key === 'USDC')!.tokens, USDC = usdc.base!.address, ODD = '0x00000000000000000000000000000000000000Cc';

/** One of Zerion's positions as its API gives it (the fields the judge reads, and a few it does not). */
function position(o: { type?: string; dapp?: string; chain?: string; symbol?: string; address?: string | null; quantity: number; value: number | null; price?: number }) {
  const chain = o.chain ?? 'base';
  return {
    type: 'positions', id: `x-${chain}-${o.symbol ?? 'USDC'}`,
    attributes: {
      position_type: o.type ?? 'wallet', protocol: o.dapp ?? null, name: 'Asset', quantity: { int: '0', decimals: 6, float: o.quantity, numeric: String(o.quantity) },
      value: o.value, ...(o.price !== undefined ? { price: o.price } : {}), flags: { displayable: true },
      fungible_info: { name: 'x', symbol: o.symbol ?? 'USDC', icon: null, flags: {}, implementations: [{ chain_id: 'polygon', address: '0x0000000000000000000000000000000000000001', decimals: 6 }, { chain_id: chain, address: o.address === undefined ? usdc[chain as 'base']?.address ?? USDC : o.address, decimals: 6 }] },
    },
    relationships: { chain: { data: { type: 'chains', id: chain } }, fungible: { data: { type: 'fungibles', id: 'f' } }, ...(o.dapp ? { dapp: { data: { type: 'dapps', id: o.dapp } } } : {}) },
  };
}
const answer = (...data: unknown[]) => ({ links: {}, data });
const LAND = ['base', 'ethereum', 'arbitrum'];

describe('Zerion\'s answer', () => {
  it('reads each position\'s chain, kind, protocol, token, quantity and price per token', () => {
    // The AMM wallet on Base on 2026-12-01, as Zerion gave it.
    const entries = parsePositions(answer(position({ quantity: 100, value: 99.95, price: 0.9995 }), position({ symbol: 'ETH', address: null, quantity: 0.003, value: 5.15 })));
    expect(entries).toEqual([
      { chain: 'base', type: 'wallet', dapp: null, symbol: 'USDC', address: USDC, quantity: 100, price: 0.9995 },
      { chain: 'base', type: 'wallet', dapp: null, symbol: 'ETH', address: null, quantity: 0.003, price: expect.closeTo(5.15 / 0.003, 9) },
    ]);
  });

  it('has no price where Zerion has no value, and refuses an answer not as expected', () => {
    expect(parsePositions(answer(position({ quantity: 5, value: null, price: 0 })))[0]!.price).toBeNull();
    expect(() => parsePositions({ errors: [] })).toThrow(/no list of positions/);
    expect(() => parsePositions(answer(position({ chain: 'linea', quantity: 1, value: 1 }), { attributes: {} }))).toThrow(/position 1 is not as expected/);
  });
});

describe('what Zerion fills', () => {
  const entries = parsePositions(answer(
    position({ quantity: 100, value: 99.95, price: 0.9995 }), // the judge's: a registry token in the wallet
    position({ symbol: 'ETH', address: null, quantity: 0.003, value: 6, price: 2000 }), // the judge's: the gas coin
    position({ type: 'deposit', dapp: 'aave-v3', quantity: 50, value: 49.98, price: 0.9995 }), // the judge's: Aave on Base
    position({ type: 'deposit', dapp: 'uniswap-v4', symbol: 'ODD', address: ODD, quantity: 7, value: 14, price: 2 }), // the judge's range, its token priced
    position({ type: 'deposit', dapp: 'morpho', quantity: 40, value: 39.98, price: 0.9995 }),
    position({ type: 'loan', dapp: 'morpho', symbol: 'ETH', address: null, quantity: 0.001, value: 2, price: 2000 }),
    position({ symbol: 'ODD', address: ODD, quantity: 3, value: 6, price: 2 }), // a token the registry does not know
    position({ type: 'deposit', dapp: 'aave-v3', chain: 'arbitrum', quantity: 10, value: 10, price: 1 }), // Aave where the registry names no pool
    position({ chain: 'ethereum', quantity: 5, value: 5, price: 1 }), // a chain the judge does not read this hour
    position({ chain: 'optimism', quantity: 9, value: 9, price: 1 }), // not a chain of the land
  ));

  it('takes exactly what the judge does not read itself, each as its token, a loan against it', () => {
    const f = fillGaps(entries, ['base', 'arbitrum'], LAND);
    expect(f.pieces.map((p) => [p.chain, p.protocol, p.what, p.parts])).toEqual([
      ['base', 'morpho', 'USDC deposit', [{ key: 'base:USDC', units: 40 }]],
      ['base', 'morpho', 'ETH loan', [{ key: 'base:native', units: -0.001 }]],
      ['base', 'wallet', 'ODD', [{ key: `base:${ODD.toLowerCase()}`, units: 3 }]],
      ['arbitrum', 'aave-v3', 'USDC deposit', [{ key: 'arbitrum:USDC', units: 10 }]],
      ['ethereum', 'wallet', 'USDC', [{ key: 'ethereum:USDC', units: 5 }]],
    ]);
    expect(f.pieces.every((p) => p.zerion)).toBe(true);
  });

  it('prices every token it lists, by the judge\'s keys, for holdings.ts to use where the judge has no price', () => {
    const f = fillGaps(entries, ['base'], LAND);
    expect(f.px).toMatchObject({ 'base:USDC': 0.9995, 'base:native': 2000, [`base:${ODD.toLowerCase()}`]: 2 });
    expect(Object.keys(f.px).some((k) => k.startsWith('optimism:'))).toBe(false);
  });
});
