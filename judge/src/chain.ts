/**
 * The chains the judge reads: those of the land's facts that the registry knows by the same name and id and that
 * rpc.json gives an address, each read through the frozen clients (RPC_<id> is how they take an address of the owner's).
 */
import type { PublicClient } from 'viem';
import type { LandChain } from './config.js';
import { CHAINS, isChainKey, makeClients, type ChainKey, type Clients } from './frozen.js';

/** The land's chains the judge can read, and why each other one cannot be. Pure. */
export function servedChains(land: readonly LandChain[], rpc: Readonly<Record<string, string>>): { chains: ChainKey[]; problems: string[] } {
  const chains: ChainKey[] = [], problems: string[] = [];
  for (const c of land) {
    if (!isChainKey(c.name) || CHAINS[c.name].id !== c.id) problems.push(`${c.name} (${c.id}) is not a chain of the frozen registry: nothing on it is valued`);
    else if (!rpc[c.name]) problems.push(`rpc.json gives ${c.name} no address: nothing on it is valued`);
    else chains.push(c.name);
  }
  return { chains, problems };
}

export const clientsFor = (rpc: Readonly<Record<string, string>>, chains: readonly ChainKey[]): Clients =>
  makeClients(Object.fromEntries(chains.map((k) => [`RPC_${CHAINS[k].id}`, rpc[k]])));

/**
 * The first block at or after an instant: a search on block times that steps back from the head, by doubling, then
 * halves; it reads only headers near the instant (a public node refuses old blocks as archive reads).
 */
export async function blockAtTime(client: PublicClient, ms: number): Promise<bigint> {
  const sec = BigInt(Math.floor(ms / 1000)), time = async (n: bigint) => (await client.getBlock({ blockNumber: n })).timestamp;
  let hi = await client.getBlockNumber({ cacheTime: 0 }), lo = hi;
  if ((await time(hi)) < sec) return hi;
  for (let step = 1n; lo > 0n && (await time(lo)) >= sec; step *= 2n) { hi = lo; lo = lo > step ? lo - step : 0n; }
  if ((await time(lo)) >= sec) return lo;
  while (lo < hi) {
    const mid = (lo + hi) / 2n;
    if ((await client.getBlock({ blockNumber: mid })).timestamp < sec) lo = mid + 1n;
    else hi = mid;
  }
  return lo;
}
