/**
 * The client of Zerion's API (developers.zerion.io), the judge's fallback for what it cannot value itself (gaps.ts):
 * one wallet's positions, every kind, in dollars. The owner's key (zerion.key) goes in the Basic authorization and
 * nowhere else. The key's plan allows one request a second and a few hundred a day: requests go one at a time, at
 * least GAP_MS apart, and one that fails is not tried again (what it would have filled is then unknown, never zero).
 */
import { parsePositions, type Entry } from './gaps.js';

export const GAP_MS = 1_100;
const TIMEOUT_MS = 20_000;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export interface Zerion { positions(wallet: string): Promise<Entry[]> }

export function zerionClient(o: { key: string; fetcher: typeof fetch; wait?: (ms: number) => Promise<void> }): Zerion {
  const auth = `Basic ${Buffer.from(`${o.key}:`).toString('base64')}`, wait = o.wait ?? sleep;
  let last = -Infinity;
  return {
    async positions(wallet) {
      const early = last + GAP_MS - Date.now();
      if (early > 0) await wait(early);
      last = Date.now();
      const query = new URLSearchParams({ 'filter[positions]': 'no_filter', currency: 'usd' });
      const r = await o.fetcher(`https://api.zerion.io/v1/wallets/${wallet}/positions/?${query}`, { headers: { authorization: auth, accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!r.ok) throw new Error(`Zerion answered ${r.status}${r.status === 429 ? ': over its limit' : ''}`);
      return parsePositions(await r.json());
    },
  };
}
