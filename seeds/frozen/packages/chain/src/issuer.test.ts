import type { PublicClient } from 'viem';
import { describe, expect, it } from 'vitest';
import { ASSETS } from '@mm/registry';
import { assetPerToken, issuerStops, pricesOn, scaledPerToken, tokenPrices } from './issuer.js';

const NVDAc = ASSETS.NVDA.tokens.base!.address, NVDA_RH = ASSETS.NVDA.tokens.robinhood!.address, WETH = ASSETS.WETH.tokens.base.address;
const POOL = '0x00000000000000000000000000000000000000a1', WALLET = '0x00000000000000000000000000000000000000a2', BLOCKED = '0x00000000000000000000000000000000000000b0';

/** A client answering the reads issuer.ts makes: the multiplier, the pause, one policy in every slot, a blocklist. */
function client(o: { multiplier?: bigint; paused?: boolean; slots?: bigint[]; blocked?: string[] } = {}): PublicClient & { calls: string[] } {
  const calls: string[] = [];
  let slot = 0;
  return {
    calls,
    readContract: async ({ functionName, args }: { functionName: string; args?: readonly unknown[] }) => {
      calls.push(functionName);
      if (functionName === 'uiMultiplier') return o.multiplier ?? 10n ** 18n;
      if (functionName === 'isPaused') return o.paused ?? false;
      if (functionName === 'policyId') return (o.slots ?? [5n, 5n, 5n])[slot++ % 3];
      if (functionName === 'isAuthorized') return !(o.blocked ?? []).includes(String(args![1]).toLowerCase());
      throw new Error(`unexpected ${functionName}`);
    },
  } as unknown as PublicClient & { calls: string[] };
}

describe('what a token stands for (ERC-8056)', () => {
  it('reads uiMultiplier() of a scaled token, on any chain, as a share of the asset', async () => {
    expect(await assetPerToken(client({ multiplier: 1_000_537_939_576_369_481n }), 'base', NVDAc)).toBeCloseTo(1.000537939576, 12);
    expect(await assetPerToken(client({ multiplier: 1_000_775_159_164_630_595n }), 'robinhood', NVDA_RH)).toBeCloseTo(1.000775159, 9);
  });
  it('is 1 without a read for a token with no such fact; a nonsense answer is refused', async () => {
    const c = client();
    expect(await assetPerToken(c, 'base', WETH)).toBe(1);
    expect(c.calls).toEqual([]);
    await expect(assetPerToken(client({ multiplier: 0n }), 'base', NVDAc)).rejects.toThrow('uiMultiplier() reads 0');
  });
});

describe('prices per token', () => {
  it('reads the scaled tokens among the assets, once each, and leaves the others out', async () => {
    const c = client({ multiplier: 1_000_775_000_000_000_000n });
    expect(await scaledPerToken(c, 'robinhood', ['NVDA', 'USDG', 'NVDA', null, 'WETH'])).toEqual({ NVDA: 1.000775 });
    expect(c.calls).toEqual(['uiMultiplier']);
    expect(await scaledPerToken(client({ multiplier: 0n }), 'robinhood', ['NVDA'])).toEqual({ NVDA: expect.stringContaining('uiMultiplier() reads 0') });
  });
  it('a scaled token is worth its share of the asset; a multiplier not read leaves its price unknown, never the share\'s', () => {
    const prices = { NVDA: { usd: 150 }, USDG: { usd: 1 }, AAPL: { usd: null, error: 'no mid' } };
    expect(tokenPrices(prices, { NVDA: 1.000775 })).toEqual({ NVDA: { usd: 150 * 1.000775 }, USDG: { usd: 1 }, AAPL: { usd: null, error: 'no mid' } });
    expect(tokenPrices(prices, { NVDA: 'timeout', AAPL: 1.001 })).toEqual({ NVDA: { usd: null, error: 'what one token stands for could not be read: timeout' }, USDG: { usd: 1 }, AAPL: { usd: null, error: 'no mid' } });
  });
  it('a chain\'s prices per token in one call: the multiplier read for the scaled tokens asked, the others as they are', async () => {
    const c = client({ multiplier: 1_000_775_000_000_000_000n });
    expect(await pricesOn(c, 'robinhood', { NVDA: { usd: 150 }, USDG: { usd: 1 } }, ['NVDA', 'USDG'])).toEqual({ NVDA: { usd: 150 * 1.000775 }, USDG: { usd: 1 } });
    expect(c.calls).toEqual(['uiMultiplier']);
  });
});

describe('whom a B20 issuer stops', () => {
  const parties = [{ label: 'the wallet', address: WALLET }, { label: 'the pool', address: POOL }] as const;
  it('nobody, when every party is authorized and transfers run', async () => {
    expect(await issuerStops(client(), 'base', NVDAc, parties)).toEqual({ paused: false, blocked: [] });
  });
  it('a party any transfer slot does not authorize, and a pause', async () => {
    const blocked = [{ label: 'the router', address: BLOCKED }] as const;
    expect(await issuerStops(client({ blocked: [BLOCKED], paused: true, slots: [5n, 7n, 5n] }), 'base', NVDAc, [...parties, ...blocked])).toEqual({ paused: true, blocked });
  });
  it('null for a token with no issuer policy, read nothing', async () => {
    const c = client();
    expect(await issuerStops(c, 'base', WETH, parties)).toBeNull();
    expect(await issuerStops(c, 'robinhood', NVDA_RH, parties)).toBeNull();
    expect(c.calls).toEqual([]);
  });
});
