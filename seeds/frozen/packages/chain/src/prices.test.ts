import { describe, expect, it } from 'vitest';
import { ASSETS, type Asset } from '@mm/registry';
import { dexOf, readPrices, sourceWords } from './prices.js';

const asset = (key: string, price: Asset['price']): Asset => ({ key, symbol: key, class: 'volatile', tokens: {}, price });
const MIDS: Record<string, Record<string, string>> = { '': { BTC: '65000' }, xyz: { 'xyz:SPCX': '138.5', 'xyz:XYZ100': '27600' } };

describe('prices from Hyperliquid mids', () => {
  it('reads each dex once, a coin on the dex its prefix names, and a proxy at its ratio', async () => {
    const asked: string[] = [];
    const fetcher = (async (_u: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { dex?: string };
      asked.push(body.dex ?? '');
      return new Response(JSON.stringify(MIDS[body.dex ?? '']));
    }) as typeof fetch;
    const p = await readPrices((() => { throw new Error('no chain read'); }) as never, [
      asset('cbBTC', { kind: 'hyperliquid', coin: 'BTC' }), asset('SPCX', { kind: 'hyperliquid', coin: 'xyz:SPCX' }),
      asset('QQQ', { kind: 'hyperliquid', coin: 'xyz:XYZ100', times: 0.025 }), asset('NONE', { kind: 'hyperliquid', coin: 'xyz:NONE' }),
    ], fetcher);
    expect(p).toEqual({ cbBTC: { usd: 65_000 }, SPCX: { usd: 138.5 }, QQQ: { usd: 690 }, NONE: { usd: null, error: 'hyperliquid: no mid for xyz:NONE' } });
    expect(asked.sort()).toEqual(['', 'xyz']);
  });
  it('names a coin\'s dex by its prefix', () => {
    expect([dexOf('ETH'), dexOf('xyz:SPCX'), dexOf('xyz:EUR')]).toEqual(['', 'xyz', 'xyz']);
  });
});

describe('a second price (`check`)', () => {
  it('reads the source asked for; a feed of one token is divided by what the token stands for (SNDK after its 8-for-1 split)', async () => {
    const clients = (() => ({
      readContract: async ({ functionName }: { functionName: string }) => {
        if (functionName === 'latestRoundData') return [1n, 58_716_000_000n, 0n, 0n, 1n];
        if (functionName === 'uiMultiplier') return 8n * 10n ** 18n;
        throw new Error(`unexpected ${functionName}`);
      },
    })) as never;
    const sndk = ASSETS.SNDK;
    expect(await readPrices(clients, [sndk], undefined, (a) => a.check!)).toEqual({ SNDK: { usd: 73.395 } });
    expect(sourceWords(sndk.check!)).toBe("Chainlink's feed 0x388b0dC46C0Fb05A74BeE0994fa5b02c6Fcca2eA on Base");
    expect(sourceWords(sndk.price)).toBe("xyz:SNDK's mid");
  });
});
