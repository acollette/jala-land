/**
 * A range position (Uniswap v3 and v4) as tokens: what an exit would return at the pool's price, the fees it is owed,
 * and its name in a few words. The tick maths is the desks' (frozen markets/math cl.ts). Pure.
 */
import { encodeAbiParameters, keccak256, parseAbiParameters, type Address, type Hex } from 'viem';
import { amountsForLiquidity, sqrtRatioAtTick } from './frozen.js';

/** The two tokens a range's liquidity holds at a √price (Q96), rounded down as an exit pays. */
export const rangeAmounts = (sqrtPriceX96: bigint, tickLower: number, tickUpper: number, liquidity: bigint): { a0: bigint; a1: bigint } =>
  amountsForLiquidity(sqrtPriceX96, sqrtRatioAtTick(tickLower), sqrtRatioAtTick(tickUpper), liquidity, false);

const int24 = (x: bigint): number => { const v = Number(x & 0xffffffn); return v >= 0x800000 ? v - 0x1000000 : v; };
/** Uniswap v4's packed position info: the lower tick in bits 8 to 31, the upper in bits 32 to 55, each signed. */
export const ticksOfInfo = (info: bigint): { tickLower: number; tickUpper: number } => ({ tickLower: int24(info >> 8n), tickUpper: int24(info >> 32n) });

const Q128 = 2n ** 128n, U256 = 2n ** 256n;
/** The fees owed since the position's checkpoint: the growth inside its range since then, per unit of liquidity (counters wrap, as the pool's do). */
export const feesOwed = (inside: bigint, last: bigint, liquidity: bigint): bigint => ((((inside - last) % U256) + U256) % U256) * liquidity / Q128;

/** Uniswap v4 names a pool by the hash of its key. */
export interface PoolKey { currency0: Address; currency1: Address; fee: number; tickSpacing: number; hooks: Address }
const KEY = parseAbiParameters('address, address, uint24, int24, address');
export const poolIdOf = (k: PoolKey): Hex => keccak256(encodeAbiParameters(KEY, [k.currency0, k.currency1, k.fee, k.tickSpacing, k.hooks]));

const short = (x: number): string => String(Number(x.toPrecision(4)));
/** "WETH/USDC 0.05 % range 3100–3500": the pair, the fee, and the range in the second token per the first. */
export function rangeLabel(t0: { symbol: string; decimals: number }, t1: { symbol: string; decimals: number }, feePpm: number, tickLower: number, tickUpper: number): string {
  const price = (tick: number) => 1.0001 ** tick * 10 ** (t0.decimals - t1.decimals);
  return `${t0.symbol}/${t1.symbol} ${feePpm / 1e4} % range ${short(price(tickLower))}–${short(price(tickUpper))}`;
}
