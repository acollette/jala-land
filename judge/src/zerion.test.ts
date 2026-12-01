import { describe, expect, it } from 'vitest';
import { fakeFetch } from './testkit.js';
import { GAP_MS, zerionClient } from './zerion.js';

const W = '0x00000000000000000000000000000000000000bb';

describe('the Zerion client', () => {
  it('asks for every kind of position in dollars, with the key as the Basic user and nothing else', async () => {
    const seen: { url: string; auth: string | null }[] = [];
    const z = zerionClient({ key: 'k3y', fetcher: fakeFetch((url, init) => { seen.push({ url, auth: new Headers(init?.headers).get('authorization') }); return { body: { data: [] } }; }) });
    expect(await z.positions(W)).toEqual([]);
    expect(seen).toEqual([{ url: `https://api.zerion.io/v1/wallets/${W}/positions/?filter%5Bpositions%5D=no_filter&currency=usd`, auth: `Basic ${Buffer.from('k3y:').toString('base64')}` }]);
  });

  it('waits between two requests, and fails plainly when over its limit, never naming the key', async () => {
    const waits: number[] = [];
    let status = 200;
    const z = zerionClient({ key: 'k3y', fetcher: fakeFetch(() => ({ status, body: { data: [] } })), wait: async (ms) => { waits.push(ms); } });
    await z.positions(W);
    status = 429;
    await expect(z.positions(W)).rejects.toThrow(/^Zerion answered 429: over its limit$/);
    expect(waits).toHaveLength(1);
    expect(waits[0]).toBeGreaterThan(GAP_MS - 100);
  });
});
