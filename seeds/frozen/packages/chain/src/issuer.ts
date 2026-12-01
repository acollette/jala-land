/**
 * What a token's issuer controls, read on-chain, for the tokens whose registry entry declares it (assets.ts `scaled`,
 * `policy`). Facts of the token, never of a name: any protocol's pool holding such a token is read the same way.
 *
 *   scaled 'erc8056'  one token stands for uiMultiplier() ÷ 1e18 of the asset (ERC-8056: a stock token's reinvested
 *                     dividends and splits). Robinhood's stock tokens and Coinbase's B20 tokens both answer it.
 *   policy 'b20'      Base's B20 standard (base-std IB20, IPolicyRegistry): every transfer asks the chain's policy
 *                     registry whether its sender, its receiver and its initiator are authorized under the policy the
 *                     token sets in each slot, and reverts otherwise; the issuer may also pause transfers.
 */
import { getAddress, keccak256, parseAbi, toHex, type PublicClient } from 'viem';
import { assetOf, chainOf, tokenOf, type Address, type ChainKey } from '@mm/registry';
import type { Price } from './prices.js';

const erc8056Abi = parseAbi(['function uiMultiplier() view returns (uint256)']);
const b20Abi = parseAbi(['function policyId(bytes32 policyScope) view returns (uint64)', 'function isPaused(uint8 feature) view returns (bool)']);
const policyRegistryAbi = parseAbi(['function isAuthorized(uint64 policyId, address account) view returns (bool)']);

/**
 * The slots a transfer consults: each is keccak256 of its name, the value every B20 token returns for it (read on NVDAc
 * 2026-11-16). A party of the desk's flows is held to all three: the wallet sends to a pool and receives from it, a pool
 * does both and initiates its payouts, a position manager or a router initiates the pulls.
 */
const TRANSFER_SLOTS = ['TRANSFER_SENDER_POLICY', 'TRANSFER_RECEIVER_POLICY', 'TRANSFER_EXECUTOR_POLICY'].map((name) => keccak256(toHex(name)));
/** IB20.PausableFeature.TRANSFER. */
const PAUSE_TRANSFER = 0;
const WAD = 1e18;

/** How much of its asset one whole token stands for, now or at block `at`: 1, or an ERC-8056 token's uiMultiplier() ÷ 1e18. Throws when it cannot be read. */
export async function assetPerToken(client: PublicClient, chain: ChainKey, token: string, at?: bigint): Promise<number> {
  if (tokenOf(chain, token)?.scaled !== 'erc8056') return 1;
  const m = await client.readContract({ address: getAddress(token), abi: erc8056Abi, functionName: 'uiMultiplier', ...(at === undefined ? {} : { blockNumber: at }) });
  const x = Number(m) / WAD;
  if (!(x > 0) || !Number.isFinite(x)) throw new Error(`${token}: uiMultiplier() reads ${m}`);
  return x;
}

/**
 * What one whole token stands for, for each of `assets` whose token on `chain` is scaled (assets.ts `scaled`), now or at
 * block `at`, by asset key. An asset whose token there is not scaled is left out: it stands for 1. A read that failed is
 * its reason, as text.
 */
export async function scaledPerToken(client: PublicClient, chain: ChainKey, assets: Iterable<string | null | undefined>, at?: bigint): Promise<Record<string, number | string>> {
  const scaled = [...new Set(assets)].flatMap((a) => { const t = a ? assetOf(a)?.tokens[chain] : undefined; return a && t?.scaled ? [[a, t.address] as const] : []; });
  return Object.fromEntries(await Promise.all(scaled.map(async ([a, address]) =>
    [a, await assetPerToken(client, chain, address, at).catch((e: unknown) => (e instanceof Error ? e.message.split('\n')[0]! : String(e)))] as const)));
}

/**
 * Prices per whole TOKEN on one chain: `prices` (per unit of each asset: readPrices) with each asset of `per`
 * (scaledPerToken) times what one of its tokens there stands for, or unknown with the reason when that was not read. Every
 * other asset keeps its price, its token standing for 1. A stock token worth 1.000775 shares is worth that many share
 * prices: what the pool quoting it, the wallet holding it and the short covering it all count.
 */
export function tokenPrices(prices: Readonly<Record<string, Price>>, per: Readonly<Record<string, number | string>>): Record<string, Price> {
  const out = { ...prices };
  for (const [asset, x] of Object.entries(per)) {
    const p = prices[asset];
    if (p && p.usd !== null) out[asset] = typeof x === 'number' ? { usd: p.usd * x } : { usd: null, error: `what one token stands for could not be read: ${x}` };
  }
  return out;
}

/** `prices` per whole token of `chain` for `assets`: what one token of each stands for read now or at `at` (scaledPerToken), then tokenPrices. */
export async function pricesOn(client: PublicClient, chain: ChainKey, prices: Readonly<Record<string, Price>>, assets: Iterable<string | null | undefined>, at?: bigint): Promise<Record<string, Price>> {
  return tokenPrices(prices, await scaledPerToken(client, chain, assets, at));
}

/** An address a plan moves a token from, to or through, and who it is in the review's words. */
export interface Party { label: string; address: Address }

/** What a B20 token's issuer stops now: its transfers paused, and the parties some transfer slot does not authorize. */
export interface IssuerStop { paused: boolean; blocked: Party[] }

/**
 * Whether the token's issuer stops any of `parties` now; null for a token with no issuer policy in the registry. Throws
 * when it cannot be read (a caller refuses rather than guesses).
 */
export async function issuerStops(client: PublicClient, chain: ChainKey, token: string, parties: readonly Party[]): Promise<IssuerStop | null> {
  if (tokenOf(chain, token)?.policy !== 'b20') return null;
  const registry = chainOf(chain).b20PolicyRegistry;
  if (!registry) throw new Error(`${chainOf(chain).name} has no B20 policy registry in the registry`);
  const address = getAddress(token);
  const [paused, ids] = await Promise.all([
    client.readContract({ address, abi: b20Abi, functionName: 'isPaused', args: [PAUSE_TRANSFER] }),
    Promise.all(TRANSFER_SLOTS.map((slot) => client.readContract({ address, abi: b20Abi, functionName: 'policyId', args: [slot] }))),
  ]);
  const policies = [...new Set(ids)];
  const ok = await Promise.all(parties.map(async (p) => (await Promise.all(policies.map((id) => client.readContract({ address: getAddress(registry), abi: policyRegistryAbi, functionName: 'isAuthorized', args: [id, getAddress(p.address)] })))).every(Boolean)));
  return { paused, blocked: parties.filter((_, i) => !ok[i]) };
}
