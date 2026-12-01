/**
 * USD prices of registry assets, by each asset's declared source (or its second one, `check`). To add a kind of source:
 * one entry in READERS and in WORDS, and one member of the registry's PriceSource union.
 */
import { getAddress, parseAbi } from 'viem';
import { ASSET_LIST, CHAINS, type Asset, type PriceSource } from '@mm/registry';
import { assetPerToken } from './issuer.js';
import type { Clients } from './clients.js';

const aggregatorAbi = parseAbi(['function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)']);

export const HYPERLIQUID_INFO = 'https://api.hyperliquid.xyz/info';

/** The dex a coin trades on: the prefix of its name ("xyz:SPCX" → "xyz"), or the main dex (""). */
export const dexOf = (coin: string): string => /^([a-z0-9]+):/.exec(coin)?.[1] ?? '';

/** Hyperliquid's mids for every perp of one dex (default the main one), by coin. One request serves every asset priced there. */
export async function hyperliquidMids(fetcher: typeof fetch = fetch, dex = ''): Promise<Record<string, number>> {
  const r = await fetcher(HYPERLIQUID_INFO, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(dex ? { type: 'allMids', dex } : { type: 'allMids' }) });
  if (!r.ok) throw new Error(`hyperliquid allMids: HTTP ${r.status}`);
  const raw = (await r.json()) as Record<string, string>;
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Number(v)]));
}

interface Ctx { clients: Clients; mids: (dex: string) => Promise<Record<string, number>> }
type Reader<K extends PriceSource['kind']> = (s: Extract<PriceSource, { kind: K }>, c: Ctx, a: Asset) => Promise<number>;

const READERS: { [K in PriceSource['kind']]: Reader<K> } = {
  par: async () => 1,
  chainlink: async (s, c, a) => {
    const client = c.clients(s.chain), token = s.token ? a.tokens[s.chain] : undefined;
    if (s.token && !token) throw new Error(`chainlink: no ${a.key} token on ${s.chain}`);
    const [[, answer], per] = await Promise.all([
      client.readContract({ address: getAddress(s.feed), abi: aggregatorAbi, functionName: 'latestRoundData' }),
      token ? assetPerToken(client, s.chain, token.address) : 1,
    ]);
    return Number(answer) / 10 ** s.decimals / per;
  },
  hyperliquid: async (s, c) => {
    const px = (await c.mids(dexOf(s.coin)))[s.coin];
    if (px === undefined || !(px > 0)) throw new Error(`hyperliquid: no mid for ${s.coin}`);
    return px * (s.times ?? 1);
  },
};

const WORDS: { [K in PriceSource['kind']]: (s: Extract<PriceSource, { kind: K }>) => string } = {
  par: () => 'par',
  chainlink: (s) => `Chainlink's feed ${s.feed} on ${CHAINS[s.chain].name}`,
  hyperliquid: (s) => `${s.coin}'s mid${s.times === undefined ? '' : ` × ${s.times}`}`,
};
/** Where a price comes from, in words for a message. */
export const sourceWords = (s: PriceSource): string => (WORDS[s.kind] as (s: PriceSource) => string)(s);

/** A price, or null with the reason: an unknown price is never zero. */
export interface Price { usd: number | null; error?: string }

/** The USD price of each asset (default: all of the registry's), read concurrently from its source (default: its `price`). */
export async function readPrices(clients: Clients, assets: readonly Asset[] = ASSET_LIST, fetcher: typeof fetch = fetch, sourceOf: (a: Asset) => PriceSource = (a) => a.price): Promise<Record<string, Price>> {
  const mids = new Map<string, Promise<Record<string, number>>>();
  const ctx: Ctx = { clients, mids: (dex) => { let m = mids.get(dex); if (!m) { m = hyperliquidMids(fetcher, dex); mids.set(dex, m); } return m; } };
  const out = await Promise.all(assets.map(async (a): Promise<[string, Price]> => {
    try {
      const s = sourceOf(a), usd = await (READERS[s.kind] as Reader<PriceSource['kind']>)(s, ctx, a);
      return [a.key, Number.isFinite(usd) && usd > 0 ? { usd } : { usd: null, error: 'not a positive number' }];
    } catch (e) {
      return [a.key, { usd: null, error: e instanceof Error ? e.message : String(e) }];
    }
  }));
  return Object.fromEntries(out);
}
