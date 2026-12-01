/**
 * One public client per chain, built from the registry: adding a chain there is enough. A Node service may name its own
 * endpoint in RPC_<chainId> (a keyed or archive one); the front uses the public ones.
 */
import { createPublicClient, defineChain, fallback, http, type Chain as ViemChain, type PublicClient } from 'viem';
import { CHAINS, type ChainKey } from '@mm/registry';

export const viemChain = (key: ChainKey): ViemChain => {
  const c = CHAINS[key];
  return defineChain({
    id: c.id, name: c.name,
    nativeCurrency: { name: c.gas.symbol, symbol: c.gas.symbol, decimals: c.gas.decimals },
    rpcUrls: { default: { http: [...c.rpcs] } },
    blockExplorers: { default: { name: 'explorer', url: c.explorer } },
    contracts: { multicall3: { address: c.multicall3 } },
  });
};

/**
 * The endpoints for a chain: RPC_<id> alone when it is set (the owner's choice, e.g. an archive node or a fork: a public
 * endpoint answering in its place would give a different chain state), else the registry's public ones in order.
 */
export function rpcUrls(key: ChainKey, env: Record<string, string | undefined> = {}): string[] {
  const own = env[`RPC_${CHAINS[key].id}`];
  return own ? [own] : [...CHAINS[key].rpcs];
}

export type Clients = (key: ChainKey) => PublicClient;

/** A cached client factory. Calls made in the same tick are batched through Multicall3. `onRequest`: told of each HTTP request sent (a run counting its reads). */
export function makeClients(env: Record<string, string | undefined> = {}, onRequest?: () => void): Clients {
  const cache = new Map<ChainKey, PublicClient>();
  return (key) => {
    let c = cache.get(key);
    if (!c) {
      c = createPublicClient({
        chain: viemChain(key),
        transport: fallback(rpcUrls(key, env).map((u) => http(u, { timeout: 15_000, retryCount: 1, ...(onRequest ? { onFetchRequest: () => { onRequest(); } } : {}) }))),
        batch: { multicall: { wait: 10 } },
      });
      cache.set(key, c);
    }
    return c;
  };
}
