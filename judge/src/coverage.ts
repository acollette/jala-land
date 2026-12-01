/**
 * What the judge values itself, stated once. On each chain it reads: the gas coin and the registry's tokens in the
 * wallet (protocol `wallet`), and the protocols of OWN_PROTOCOLS where the registry names their contracts
 * (positions.ts reads them through this table). Everything else a wallet holds is a gap, which Zerion fills (gaps.ts).
 * A protocol's name here is the judge's and Zerion's dapp id alike (`aave-v3`, `uniswap-v3`, `uniswap-v4`, read from
 * Zerion on 2026-12-01). Pure.
 */
import { AAVE_V3, UNISWAP_V3, UNISWAP_V4, assetByToken, isChainKey } from './frozen.js';
import { isAddressKey, keyOf, nativeKey } from './holdings.js';

export const OWN_PROTOCOLS = { 'aave-v3': AAVE_V3, 'uniswap-v3': UNISWAP_V3, 'uniswap-v4': UNISWAP_V4 } as const;
const contracts: Readonly<Record<string, Partial<Record<string, unknown>>>> = OWN_PROTOCOLS;

/** The judge's key for a token on a chain (holdings.ts): the gas coin (no address), a registry asset, or its own address. */
export function tokenKey(chain: string, address: string | null): string {
  if (address === null) return nativeKey(chain);
  const asset = isChainKey(chain) ? assetByToken(chain, address) : undefined;
  return asset ? keyOf(chain, asset.key) : keyOf(chain, address.toLowerCase());
}

/**
 * Whether the judge reads this itself: on a chain it reads (`served`), a known token in the wallet, or any position
 * in one of its own protocols where the registry names that protocol's contracts.
 */
export function judgeReads(served: readonly string[], chain: string, protocol: string, key: string): boolean {
  if (!served.includes(chain)) return false;
  if (protocol === 'wallet') return !isAddressKey(key);
  return Object.hasOwn(contracts, protocol) && Boolean(contracts[protocol]![chain]);
}
