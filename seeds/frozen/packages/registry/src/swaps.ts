/**
 * The lending desk's fixed swap pools (owner 2026-11-25: "a fixed registry route", never an aggregator): one pool between
 * two tokens on one chain, quoted on-chain when a plan is made. Its venue's code is lending/swaps/src/<venue>/.
 *
 * - Fluid's reUSD/USDT pool on Ethereum (22,894 bytes of code; constantsView() token0 reUSD, token1 USDT; read
 *   2026-11-25): reUSD's only deep market (about $25M, $2.8M traded a day; Curve's reUSD/USDC about $19k). Quoted
 *   that day: 10,000 USDT for 8,958 reUSD and 400,000 for 358,304, about 5 bp under reUSD's worth either way.
 */
import { ASSETS } from './assets.js';
import type { ChainKey } from './chains.js';
import type { Address } from './types.js';

export interface SwapPool { chain: ChainKey; venue: string; pool: Address; tokens: readonly [Address, Address] }

export const SWAP_POOLS: readonly SwapPool[] = [
  { chain: 'ethereum', venue: 'fluid-dex', pool: '0xb96cee75211700bc148b95b1c907d726791f4457', tokens: [ASSETS.reUSD.tokens.ethereum.address, ASSETS.USDT.tokens.ethereum.address] },
];

/** The registry's pool between two tokens on a chain, either way round, or undefined. */
export const swapPool = (chain: ChainKey, a: string, b: string): SwapPool | undefined => {
  const x = a.toLowerCase(), y = b.toLowerCase();
  return SWAP_POOLS.find((p) => p.chain === chain && p.tokens.some((t) => t.toLowerCase() === x) && p.tokens.some((t) => t.toLowerCase() === y));
};
