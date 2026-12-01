/**
 * The wallet's positions on one chain at one block, as pieces (holdings.ts): its Aave v3 supplies and debts, and its
 * Uniswap v3 and v4 ranges as the tokens an exit would return plus the fees owed. The protocols are coverage.ts's,
 * their contracts the frozen registry's; a chain where it names none has no such positions to read. Any read that
 * fails throws: the caller makes the wallet's value unknown rather than leave a position out.
 */
import { erc20Abi, getAddress, maxUint128, pad, toHex, zeroAddress, type Address, type PublicClient } from 'viem';
import { aavePoolAbi, v3FactoryAbi, v3ManagerAbi, v3PoolAbi, v4ManagerAbi, v4StateAbi } from './abis.js';
import { OWN_PROTOCOLS } from './coverage.js';
import { CHAINS, assetByToken, toUnits, type ChainKey } from './frozen.js';
import { keyOf, nativeKey, type Piece } from './holdings.js';
import { feesOwed, poolIdOf, rangeAmounts, rangeLabel, ticksOfInfo } from './lp.js';

interface Token { key: string; symbol: string; decimals: number }

/** A token as the judge names it: by its registry asset, as the gas coin (v4's zero address), or by its address. */
async function tokenOn(client: PublicClient, chain: ChainKey, address: Address): Promise<Token> {
  if (address === zeroAddress) return { key: nativeKey(chain), symbol: CHAINS[chain].gas.symbol, decimals: CHAINS[chain].gas.decimals };
  const asset = assetByToken(chain, address);
  if (asset) return { key: keyOf(chain, asset.key), symbol: asset.symbol, decimals: asset.tokens[chain]!.decimals };
  const [symbol, decimals] = await Promise.all([
    client.readContract({ address, abi: erc20Abi, functionName: 'symbol' }),
    client.readContract({ address, abi: erc20Abi, functionName: 'decimals' }),
  ]);
  return { key: keyOf(chain, address.toLowerCase()), symbol, decimals };
}

const range = (protocol: string, chain: ChainKey, id: bigint, t0: Token, t1: Token, fee: number, ticks: { tickLower: number; tickUpper: number }, a0: bigint, a1: bigint): Piece => ({
  chain, protocol, what: `${rangeLabel(t0, t1, fee, ticks.tickLower, ticks.tickUpper)} #${id}`, amount: null,
  parts: [{ key: t0.key, units: toUnits(a0, t0.decimals) }, { key: t1.key, units: toUnits(a1, t1.decimals) }],
});

export async function aavePieces(client: PublicClient, chain: ChainKey, wallet: Address, block: bigint): Promise<Piece[]> {
  const c = OWN_PROTOCOLS['aave-v3'][chain];
  if (!c) return [];
  const at = { blockNumber: block }, pool = getAddress(c.pool);
  const reserves = await client.readContract({ address: pool, abi: aavePoolAbi, functionName: 'getReservesList', ...at });
  const rows = await Promise.all(reserves.map(async (asset) => {
    const d = await client.readContract({ address: pool, abi: aavePoolAbi, functionName: 'getReserveData', args: [asset], ...at });
    // A deposit token's balance is the supply with its interest; the debt token's, the loan with its interest.
    const [supplied, owed] = await Promise.all([d.aTokenAddress, d.variableDebtTokenAddress].map((t) => client.readContract({ address: t, abi: erc20Abi, functionName: 'balanceOf', args: [wallet], ...at })));
    return { asset, supplied: supplied!, owed: owed! };
  }));
  const pieces: Piece[] = [];
  for (const r of rows.filter((x) => x.supplied > 0n || x.owed > 0n)) {
    const t = await tokenOn(client, chain, r.asset);
    for (const [raw, sign, word] of [[r.supplied, 1, 'supplied'], [r.owed, -1, 'borrowed']] as const) {
      if (raw === 0n) continue;
      const units = sign * toUnits(raw, t.decimals);
      pieces.push({ chain, protocol: 'aave-v3', what: `${t.symbol} ${word}`, amount: units, parts: [{ key: t.key, units }] });
    }
  }
  return pieces;
}

export async function v3Pieces(client: PublicClient, chain: ChainKey, wallet: Address, block: bigint): Promise<Piece[]> {
  const c = OWN_PROTOCOLS['uniswap-v3'][chain];
  if (!c) return [];
  const at = { blockNumber: block }, npm = getAddress(c.positionManager);
  const count = await client.readContract({ address: npm, abi: v3ManagerAbi, functionName: 'balanceOf', args: [wallet], ...at });
  const ids = await Promise.all(Array.from({ length: Number(count) }, (_, i) => client.readContract({ address: npm, abi: v3ManagerAbi, functionName: 'tokenOfOwnerByIndex', args: [wallet, BigInt(i)], ...at })));
  const pieces = await Promise.all(ids.map(async (id): Promise<Piece | null> => {
    const [, , token0, token1, fee, tickLower, tickUpper, liquidity, , , owed0, owed1] = await client.readContract({ address: npm, abi: v3ManagerAbi, functionName: 'positions', args: [id], ...at });
    if (liquidity === 0n && owed0 === 0n && owed1 === 0n) return null; // an emptied NFT is history
    const pool = await client.readContract({ address: getAddress(c.factory), abi: v3FactoryAbi, functionName: 'getPool', args: [token0, token1, fee], ...at });
    // The fees a collect would pay now, as the wallet: the NFT's own owed amounts lag until the position is touched.
    const [[sqrtPriceX96], { result: [fees0, fees1] }, t0, t1] = await Promise.all([
      client.readContract({ address: pool, abi: v3PoolAbi, functionName: 'slot0', ...at }),
      client.simulateContract({ address: npm, abi: v3ManagerAbi, functionName: 'collect', account: wallet, args: [{ tokenId: id, recipient: wallet, amount0Max: maxUint128, amount1Max: maxUint128 }], ...at }),
      tokenOn(client, chain, token0), tokenOn(client, chain, token1),
    ]);
    const { a0, a1 } = rangeAmounts(sqrtPriceX96, tickLower, tickUpper, liquidity);
    return range('uniswap-v3', chain, id, t0, t1, fee, { tickLower, tickUpper }, a0 + fees0, a1 + fees1);
  }));
  return pieces.filter((p): p is Piece => p !== null);
}

/** `ids`: the NFTs ever sent to the wallet (scan.ts); those it no longer holds are left out here. */
export async function v4Pieces(client: PublicClient, chain: ChainKey, wallet: Address, block: bigint, ids: readonly bigint[]): Promise<Piece[]> {
  const c = OWN_PROTOCOLS['uniswap-v4'][chain];
  if (!c || !ids.length) return [];
  const at = { blockNumber: block }, pm = getAddress(c.positionManager), sv = getAddress(c.stateView);
  // A burnt NFT has no owner: its call fails, and it is no position.
  const owners = await Promise.all(ids.map((id) => client.readContract({ address: pm, abi: v4ManagerAbi, functionName: 'ownerOf', args: [id], ...at }).catch(() => null)));
  const held = ids.filter((_, i) => owners[i]?.toLowerCase() === wallet.toLowerCase());
  const pieces = await Promise.all(held.map(async (id): Promise<Piece | null> => {
    const [[key, info], liquidity] = await Promise.all([
      client.readContract({ address: pm, abi: v4ManagerAbi, functionName: 'getPoolAndPositionInfo', args: [id], ...at }),
      client.readContract({ address: pm, abi: v4ManagerAbi, functionName: 'getPositionLiquidity', args: [id], ...at }),
    ]);
    const pool = poolIdOf(key), ticks = ticksOfInfo(info);
    // The PositionManager holds every position's liquidity, salted with the NFT's id.
    const [[sqrtPriceX96], [, last0, last1], [in0, in1], t0, t1] = await Promise.all([
      client.readContract({ address: sv, abi: v4StateAbi, functionName: 'getSlot0', args: [pool], ...at }),
      client.readContract({ address: sv, abi: v4StateAbi, functionName: 'getPositionInfo', args: [pool, pm, ticks.tickLower, ticks.tickUpper, pad(toHex(id))], ...at }),
      client.readContract({ address: sv, abi: v4StateAbi, functionName: 'getFeeGrowthInside', args: [pool, ticks.tickLower, ticks.tickUpper], ...at }),
      tokenOn(client, chain, key.currency0), tokenOn(client, chain, key.currency1),
    ]);
    const fees0 = feesOwed(in0, last0, liquidity), fees1 = feesOwed(in1, last1, liquidity);
    if (liquidity === 0n && fees0 === 0n && fees1 === 0n) return null;
    const { a0, a1 } = rangeAmounts(sqrtPriceX96, ticks.tickLower, ticks.tickUpper, liquidity);
    return range('uniswap-v4', chain, id, t0, t1, key.fee, ticks, a0 + fees0, a1 + fees1);
  }));
  return pieces.filter((p): p is Piece => p !== null);
}
