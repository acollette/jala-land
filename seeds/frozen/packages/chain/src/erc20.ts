import { erc20Abi, getAddress, type PublicClient } from 'viem';
import { assetByToken, type Address, type ChainKey } from '@mm/registry';

/** A token as the desk shows it. `asset` is its registry key, or null for a token the registry does not know. */
export interface TokenInfo { address: Address; symbol: string; decimals: number; asset: string | null }

/** Symbol and decimals read on-chain (never trusted from a table), matched to the registry by address. */
export async function readToken(client: PublicClient, chain: ChainKey, address: string): Promise<TokenInfo> {
  const a = getAddress(address);
  const [symbol, decimals] = await Promise.all([
    client.readContract({ address: a, abi: erc20Abi, functionName: 'symbol' }),
    client.readContract({ address: a, abi: erc20Abi, functionName: 'decimals' }),
  ]);
  return { address: a.toLowerCase() as Address, symbol, decimals, asset: assetByToken(chain, a)?.key ?? null };
}

export const balanceOf = (client: PublicClient, token: string, holder: string, blockNumber?: bigint): Promise<bigint> =>
  client.readContract({ address: getAddress(token), abi: erc20Abi, functionName: 'balanceOf', args: [getAddress(holder)], ...(blockNumber === undefined ? {} : { blockNumber }) });

/** Raw units to a number (display and valuation, not accounting). */
export const toUnits = (raw: bigint, decimals: number): number => Number(raw) / 10 ** decimals;
