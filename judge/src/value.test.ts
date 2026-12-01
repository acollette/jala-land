import { describe, expect, it } from 'vitest';
import { AAVE_V3, ASSET_LIST, UNISWAP_V3, type Clients } from './frozen.js';
import { rangeAmounts } from './lp.js';
import { blockAt, fakeNode } from './testkit.js';
import { readWallet } from './value.js';

const W = '0x00000000000000000000000000000000000000bb' as const;
const token = (key: string) => ASSET_LIST.find((a) => a.key === key)!.tokens.base!.address.toLowerCase();
const USDC = token('USDC'), WETH = token('WETH');
const A_USDC = '0x00000000000000000000000000000000000a0001', D_USDC = '0x00000000000000000000000000000000000d0001', POOL = '0x0000000000000000000000000000000000000f00';
const NPM = UNISWAP_V3.base!.positionManager.toLowerCase(), FACTORY = UNISWAP_V3.base!.factory.toLowerCase(), AAVE = AAVE_V3.base!.pool.toLowerCase();
const SQRT = 2n ** 96n * 3n / 100_000_000n; // a price of 9e-16 raw: about 900 USDC per WETH

function wallet() {
  const { client, world } = fakeNode();
  world.now = Date.parse('2026-12-01T12:00:00Z');
  world.balances[`${USDC}:${W}`] = 100_000_000n;
  world.balances[`${A_USDC}:${W}`] = 50_000_000n;
  world.balances[`${D_USDC}:${W}`] = 10_000_000n;
  world.wei[W] = 10n ** 16n;
  world.calls[`${AAVE}:getReservesList`] = () => [USDC];
  world.calls[`${AAVE}:getReserveData`] = () => ({ configuration: 0n, liquidityIndex: 0n, currentLiquidityRate: 0n, variableBorrowIndex: 0n, currentVariableBorrowRate: 0n, currentStableBorrowRate: 0n, lastUpdateTimestamp: 0, id: 0, aTokenAddress: A_USDC, stableDebtTokenAddress: D_USDC, variableDebtTokenAddress: D_USDC, interestRateStrategyAddress: D_USDC, accruedToTreasury: 0n, unbacked: 0n, isolationModeTotalDebt: 0n });
  world.calls[`${NPM}:balanceOf`] = () => 1n;
  world.calls[`${NPM}:tokenOfOwnerByIndex`] = () => 7n;
  world.calls[`${NPM}:positions`] = () => [0n, W, WETH, USDC, 500, -207240, -200040, 10n ** 15n, 0n, 0n, 1n, 1n];
  world.calls[`${NPM}:collect`] = () => [10n ** 15n, 2_000_000n];
  world.calls[`${FACTORY}:getPool`] = () => POOL;
  world.calls[`${POOL}:slot0`] = () => [SQRT, -204000];
  const clients: Clients = () => client;
  return { world, clients, heads: { base: blockAt(world.now) } };
}

describe('a reading of a wallet', () => {
  it('values the coin, the tokens, an Aave supply and debt, and a range with its fees', async () => {
    const { clients, heads } = wallet();
    const r = await readWallet({ clients, heads, wallet: W, prices: { USDC: { usd: 0.999 }, WETH: { usd: 900 } }, v4Ids: {}, now: () => 5 });
    const { a0, a1 } = rangeAmounts(SQRT, -207240, -200040, 10n ** 15n);
    const weth = Number(a0 + 10n ** 15n) / 1e18, usdc = Number(a1 + 2_000_000n) / 1e6;
    expect(r.problems).toEqual([]);
    expect(r.positions.map((p) => [p.protocol, p.what])).toEqual([
      ['aave-v3', 'USDC borrowed'], ['aave-v3', 'USDC supplied'], ['uniswap-v3', expect.stringMatching(/^WETH\/USDC 0.05 % range .* #7$/)], ['wallet', 'ETH'], ['wallet', 'USDC'],
    ]);
    expect(r.units['base:USDC']).toBeCloseTo(100 + 50 - 10 + usdc, 9);
    expect(r.units['base:WETH']).toBeCloseTo(weth, 12);
    expect(r.value).toBeCloseTo((140 + usdc) * 0.999 + (weth + 0.01) * 900, 6);
    expect(r.native).toEqual({ base: { wei: '10000000000000000', nonce: 0 } });
    expect(r.at).toBe(5);
  });

  it('is unknown when a held token has no price, and says why', async () => {
    const { clients, heads } = wallet();
    const r = await readWallet({ clients, heads, wallet: W, prices: { USDC: { usd: 0.999 }, WETH: { usd: null, error: 'feed stale' } }, v4Ids: {}, now: () => 5 });
    expect(r.value).toBeNull();
    expect(r.problems).toContain('ETH on base: no price for native: feed stale');
    expect(r.problems.some((p) => p.endsWith('no price for WETH: feed stale'))).toBe(true);
  });

  it('is unknown when a chain cannot be read, never the other chains alone', async () => {
    const { clients, heads, world } = wallet();
    world.down.add('eth_getBalance');
    const r = await readWallet({ clients, heads, wallet: W, prices: { USDC: { usd: 1 }, WETH: { usd: 900 } }, v4Ids: {}, now: () => 5 });
    expect(r.value).toBeNull();
    expect(r.problems[0]).toMatch(/^the wallet on Base could not be read/);
  });
});
