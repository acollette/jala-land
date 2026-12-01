/**
 * One reading of a team's wallet: on each chain at one block, the gas coin and every registry token it holds, and its
 * positions (positions.ts), each priced per whole token as the frozen code prices it (a scaled token at its multiplier).
 * Zerion's pieces and prices (gaps.ts) fill what the judge cannot value itself. A chain that cannot be read, or a
 * token without a price from either, makes the value unknown and says why (holdings.ts).
 */
import { getAddress, type Address } from 'viem';
import { aavePoolAbi } from './abis.js';
import type { Mark } from './benchmarks.js';
import { brief } from './brief.js';
import type { Native } from './flows.js';
import type { Fill } from './gaps.js';
import { AAVE_V3, ASSET_LIST, CHAINS, assetOf, balanceOf, scaledPerToken, toUnits, tokenPrices, type ChainKey, type Clients, type Price } from './frozen.js';
import { assemble, keyOf, nativeKey, type Piece, type PositionRow } from './holdings.js';
import { aavePieces, v3Pieces, v4Pieces } from './positions.js';

export interface Reading {
  at: number;
  value: number | null;
  positions: PositionRow[];
  units: Record<string, number>;
  /** Every price used: the judge's, and Zerion's where the judge has none. */
  px: Record<string, number>;
  /** The keys whose figure is Zerion's (holdings.ts). */
  zerion: string[];
  native: Record<string, Native>;
  problems: string[];
}

/** One chain's pieces and prices at `block`. */
async function readChain(clients: Clients, chain: ChainKey, block: bigint, wallet: Address, prices: Readonly<Record<string, Price>>, v4Ids: readonly bigint[]) {
  const client = clients(chain), c = CHAINS[chain], at = { blockNumber: block };
  const tokens = ASSET_LIST.flatMap((a) => (a.tokens[chain] ? [{ asset: a, token: a.tokens[chain]! }] : []));
  const [held, wei, nonce, aave, v3, v4, per] = await Promise.all([
    Promise.all(tokens.map((t) => balanceOf(client, t.token.address, wallet, block))),
    client.getBalance({ address: wallet, ...at }),
    client.getTransactionCount({ address: wallet, ...at }),
    aavePieces(client, chain, wallet, block),
    v3Pieces(client, chain, wallet, block),
    v4Pieces(client, chain, wallet, block, v4Ids),
    scaledPerToken(client, chain, tokens.map((t) => t.asset.key), block),
  ]);
  const px: Record<string, number> = {}, perToken = tokenPrices(prices, per);
  for (const { asset } of tokens) { const usd = perToken[asset.key]?.usd; if (usd != null) px[keyOf(chain, asset.key)] = usd; }
  const gasUsd = prices[c.gas.asset]?.usd;
  if (gasUsd != null) px[nativeKey(chain)] = gasUsd;
  const inWallet: Piece[] = tokens.flatMap(({ asset, token }, i): Piece[] => {
    const units = toUnits(held[i]!, token.decimals);
    return units > 0 ? [{ chain, protocol: 'wallet', what: asset.symbol, amount: units, parts: [{ key: keyOf(chain, asset.key), units }] }] : [];
  });
  const gas = toUnits(wei, c.gas.decimals);
  if (gas > 0) inWallet.push({ chain, protocol: 'wallet', what: c.gas.symbol, amount: gas, parts: [{ key: nativeKey(chain), units: gas }] });
  return { pieces: [...inWallet, ...aave, ...v3, ...v4], px, native: { wei: wei.toString(), nonce } };
}

/**
 * The wallet on every chain served, each at its block of `heads` (a chain without one was not reached this hour).
 * `prices`: per unit of each registry asset (market.ts); `v4Ids`: the v4 NFTs ever sent to the wallet, by chain;
 * `fill`: what Zerion adds for what the judge cannot value itself (gaps.ts), when it was asked and answered.
 */
export async function readWallet(o: { clients: Clients; heads: Partial<Record<ChainKey, bigint>>; wallet: Address; prices: Readonly<Record<string, Price>>; v4Ids: Partial<Record<string, readonly bigint[]>>; fill?: Fill | undefined; now: () => number }): Promise<Reading> {
  const problems: string[] = [], pieces: Piece[] = [...(o.fill?.pieces ?? [])], px: Record<string, number> = {}, native: Record<string, Native> = {};
  await Promise.all((Object.keys(o.heads) as ChainKey[]).map(async (chain) => {
    try {
      const r = await readChain(o.clients, chain, o.heads[chain]!, o.wallet, o.prices, o.v4Ids[chain] ?? []);
      pieces.push(...r.pieces);
      Object.assign(px, r.px);
      native[chain] = r.native;
    } catch (e) {
      problems.push(`the wallet on ${CHAINS[chain].name} could not be read: ${brief(e)}`);
    }
  }));
  pieces.sort((a, b) => a.chain.localeCompare(b.chain) || a.protocol.localeCompare(b.protocol) || a.what.localeCompare(b.what));
  // Why a token has no price, when its source said: the asset's own error, or the gas coin's asset's.
  const why = (key: string) => {
    const [chain, asset] = key.split(':') as [ChainKey, string], error = o.prices[asset === 'native' ? CHAINS[chain]?.gas.asset ?? '' : asset]?.error;
    return error ? brief(error) : undefined;
  };
  const zpx = o.fill?.px ?? {}, a = assemble(pieces, px, why, zpx);
  problems.push(...a.problems);
  return { at: o.now(), value: problems.length ? null : a.value, positions: a.positions, units: a.units, px: { ...zpx, ...px }, zerion: a.zerion, native, problems };
}

/** A benchmark's mark (benchmarks.ts): Aave v3's normalized income of the reserve, as a number (1.0 at its start). */
export async function readMark(clients: Clients, mark: Mark): Promise<number> {
  const chain = mark.chain as ChainKey, pool = AAVE_V3[chain]?.pool, token = assetOf(mark.asset)?.tokens[chain];
  if (!pool || !token) throw new Error(`no Aave v3 ${mark.asset} reserve on ${mark.chain} in the registry`);
  const ray = await clients(chain).readContract({ address: getAddress(pool), abi: aavePoolAbi, functionName: 'getReserveNormalizedIncome', args: [getAddress(token.address)] });
  return Number(ray) / 1e27;
}
