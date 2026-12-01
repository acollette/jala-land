/**
 * Concentrated-liquidity (Uniswap v3 / Aerodrome Slipstream) maths for the LP replay.
 *
 * Research code, not a money path: it runs in float64 on raw token units (EURC and USDC both 6 decimals, so the
 * raw price is USDC per EURC). Relative error is ~1e-15, far below the bp-level effects being measured; the
 * live keeper must use the integer TickMath/SqrtPriceMath of the pool (AGENTS.md money rules).
 *
 * Conventions: token0 = EURC (x), token1 = USDC (y). s = sqrt(price). A position is [lo, hi] in sqrt-price
 * with liquidity L.
 */
export const Q96 = 2 ** 96;
export const sqrtFromX96 = (x96: bigint | string | number): number => Number(x96) / Q96;
export const priceOfTick = (tick: number): number => 1.0001 ** tick;
export const sqrtOfTick = (tick: number): number => 1.0001 ** (tick / 2);
/** Tick at or below a price. */
export const tickFloor = (price: number): number => Math.floor(Math.log(price) / Math.log(1.0001) + 1e-9);
/** Tick at or above a price. */
export const tickCeil = (price: number): number => Math.ceil(Math.log(price) / Math.log(1.0001) - 1e-9);

export interface Position { lo: number; hi: number; L: number }

/** Token amounts held by a position at sqrt price s. */
export function amounts(p: Position, s: number): { x: number; y: number } {
  if (s <= p.lo) return { x: p.L * (1 / p.lo - 1 / p.hi), y: 0 };
  if (s >= p.hi) return { x: 0, y: p.L * (p.hi - p.lo) };
  return { x: p.L * (1 / s - 1 / p.hi), y: p.L * (s - p.lo) };
}
/** Liquidity for a range entirely above the price, funded with x of token0 only. */
export const liquidityForX = (x: number, lo: number, hi: number): number => x / (1 / lo - 1 / hi);
/** Liquidity for a range entirely below the price, funded with y of token1 only. */
export const liquidityForY = (y: number, lo: number, hi: number): number => y / (hi - lo);

/** Length of the overlap between the price path [a, b] (either order) and [lo, hi], in sqrt units. */
export function overlap(a: number, b: number, lo: number, hi: number): { from: number; to: number } | undefined {
  const pLo = Math.max(Math.min(a, b), lo), pHi = Math.min(Math.max(a, b), hi);
  if (pHi <= pLo) return undefined;
  return a <= b ? { from: pLo, to: pHi } : { from: pHi, to: pLo };
}

/**
 * Input "distance" the swap covers in the token that is paid in: token1 (USDC) when the price rises, measured in
 * sqrt price; token0 (EURC) when it falls, measured in 1/sqrt price. Input consumed = liquidity × distance.
 */
export const inputDistance = (from: number, to: number): number => (to >= from ? to - from : 1 / to - 1 / from);

// Measured accuracy of the float views above (P1 audit MED-1; model-cl.test.ts). The head comment's "~1e-15" is not what
// they deliver against the exact core: the double nearest 1.0001 is 1.0001·(1 − 1.1e-17), so `1.0001 ** (t/2)` is off by
// ≈ 5.5e-18·|t| (≤ 1e-12 for |t| ≤ 150k; 1.1e-12 at WETH/USDC's ≈ −196k, 1.5e-12 at AERO/USDC's ≈ −276k, 2.4e-12 at
// 443k); `amounts`, measured on the position's value, ≤ 1e-12 for widths ≥ 10 ticks and |t| ≤ 100k, ≤ 1e-11 up to 443k.
// Kept verbatim (G1); a more accurate kernel view (exp/log1p: ≤ 1.5e-15 away from MIN_TICK, where the exact value's own
// 32 bits dominate, ≈ 2e-10, for any float formula) would be a new function beside these.

// ---------------------------------------------------------------------------------------------------------------------
// The exact core (docs/22 K1, K2): bigint TickMath / SqrtPriceMath / LiquidityAmounts, for anything that sizes a
// transaction (§3.1 rule 3), and κ. Copies, not moves: aero-tickmath.ts:8-53 and :101-129 (the only changes: its private
// `Q96` is `Q96n` here, beside the float `Q96` above; and amountsForLiquidity's `roundUp` has no default, P1 audit MED-2)
// and lp-keeper minimums.ts liquidityForAmounts (with its `mulDiv`).
// model-cl.test.ts pins each to its source (bigint ===). aero-tickmath re-exports these once mm-5f agrees (P1, §8.2).
// ---------------------------------------------------------------------------------------------------------------------
const Q96n = 1n << 96n;
const MAX_U256 = (1n << 256n) - 1n;
export const MIN_TICK = -887_272, MAX_TICK = 887_272;

/** TickMath.getSqrtRatioAtTick: the exact sqrt price (Q64.96) of a tick. */
export function sqrtRatioAtTick(tick: number): bigint {
  if (!Number.isInteger(tick) || Math.abs(tick) > MAX_TICK) throw new Error(`tick ${tick} out of range`);
  const t = BigInt(Math.abs(tick));
  let r = t & 0x1n ? 0xfffcb933bd6fad37aa2d162d1a594001n : 0x100000000000000000000000000000000n;
  const k: [bigint, bigint][] = [
    [0x2n, 0xfff97272373d413259a46990580e213an], [0x4n, 0xfff2e50f5f656932ef12357cf3c7fdccn], [0x8n, 0xffe5caca7e10e4e61c3624eaa0941cd0n],
    [0x10n, 0xffcb9843d60f6159c9db58835c926644n], [0x20n, 0xff973b41fa98c081472e6896dfb254c0n], [0x40n, 0xff2ea16466c96a3843ec78b326b52861n],
    [0x80n, 0xfe5dee046a99a2a811c461f1969c3053n], [0x100n, 0xfcbe86c7900a88aedcffc83b479aa3a4n], [0x200n, 0xf987a7253ac413176f2b074cf7815e54n],
    [0x400n, 0xf3392b0822b70005940c7a398e4b70f3n], [0x800n, 0xe7159475a2c29b7443b29c7fa6e889d9n], [0x1000n, 0xd097f3bdfd2022b8845ad8f792aa5825n],
    [0x2000n, 0xa9f746462d870fdf8a65dc1f90e061e5n], [0x4000n, 0x70d869a156d2a1b890bb3df62baf32f7n], [0x8000n, 0x31be135f97d08fd981231505542fcfa6n],
    [0x10000n, 0x9aa508b5b7a84e1c677de54f3e99bc9n], [0x20000n, 0x5d6af8dedb81196699c329225ee604n], [0x40000n, 0x2216e584f5fa1ea926041bedfe98n],
    [0x80000n, 0x48a170391f7dc42444e8fa2n],
  ];
  for (const [bit, m] of k) if (t & bit) r = (r * m) >> 128n;
  if (tick > 0) r = MAX_U256 / r;
  return (r >> 32n) + (r % (1n << 32n) === 0n ? 0n : 1n);
}

const divUp = (a: bigint, d: bigint) => a / d + (a % d === 0n ? 0n : 1n);
const order = (a: bigint, b: bigint): [bigint, bigint] => (a > b ? [b, a] : [a, b]);

/** SqrtPriceMath.getAmount0Delta. */
export function amount0Delta(sa: bigint, sb: bigint, L: bigint, roundUp: boolean): bigint {
  [sa, sb] = order(sa, sb);
  if (sa <= 0n) throw new Error('sqrt price must be positive');
  const n1 = L << 96n, n2 = sb - sa;
  return roundUp ? divUp(divUp(n1 * n2, sb), sa) : (n1 * n2) / sb / sa;
}
/** SqrtPriceMath.getAmount1Delta. */
export function amount1Delta(sa: bigint, sb: bigint, L: bigint, roundUp: boolean): bigint {
  [sa, sb] = order(sa, sb);
  return roundUp ? divUp(L * (sb - sa), Q96n) : (L * (sb - sa)) / Q96n;
}

/** The raw amounts of liquidity L in [sa, sb] at sqrt price s: rounded up (what a mint takes) or down (what a burn pays).
 * `roundUp` is required here (P1 audit MED-2): aero-tickmath defaults it to true, lp-keeper minimums.ts to false, and the
 * kernel replaces both, so every caller states the side. */
export function amountsForLiquidity(s: bigint, sa: bigint, sb: bigint, L: bigint, roundUp: boolean): { a0: bigint; a1: bigint } {
  [sa, sb] = order(sa, sb);
  if (s <= sa) return { a0: amount0Delta(sa, sb, L, roundUp), a1: 0n };
  if (s < sb) return { a0: amount0Delta(s, sb, L, roundUp), a1: amount1Delta(sa, s, L, roundUp) };
  return { a0: 0n, a1: amount1Delta(sa, sb, L, roundUp) };
}

const mulDiv = (a: bigint, b: bigint, d: bigint) => (a * b) / d;
/** LiquidityAmounts.getLiquidityForAmount0 / Amount1: the liquidity `a0` of token0 gives between lo and sb, `a1` of token1 between sa and hi. */
const liquidityFor0 = (lo: bigint, sb: bigint, a0: bigint): bigint => mulDiv(a0, mulDiv(lo, sb, Q96n), sb - lo);
const liquidityFor1 = (sa: bigint, hi: bigint, a1: bigint): bigint => mulDiv(a1, Q96n, hi - sa);
/** LiquidityAmounts.getLiquidityForAmounts: the liquidity the position manager mints for desired amounts at s. */
export function liquidityForAmounts(s: bigint, sa: bigint, sb: bigint, a0: bigint, a1: bigint): bigint {
  [sa, sb] = order(sa, sb);
  if (s <= sa) return liquidityFor0(sa, sb, a0);
  if (s < sb) { const x = liquidityFor0(s, sb, a0), y = liquidityFor1(sa, s, a1); return x < y ? x : y; }
  return liquidityFor1(sa, sb, a1);
}

/**
 * The swap between a pool's two tokens, in the pool itself, after which (amount0, amount1) fit the range
 * [tickLower, tickUpper) with nothing left over: the pool's fee and the swap's own move of the price counted. It is the
 * problem Arcadia's rebalancer solves (asset-managers RebalanceOptimizationMath._getAmountOutWithSlippage), with the same
 * model: the pool's liquidity taken as constant over the move (`liquidity`, what is in range at its price), so a swap
 * that crosses an initialised tick is sized a little off; the chain's own quote is what a plan then shows and holds to.
 * Solved by halving on the price after the swap (the split the range takes moves one way with it, what the swap leaves
 * the other), on the exact core above, not by Arcadia's iteration: off-chain there is no gas to save.
 * `amountIn`: what to sell, fee included. Null: nothing to sell (they already fit, or the pool has no liquidity at its
 * price to size a swap on).
 */
export function swapToFit(o: { sqrtPriceX96: bigint; liquidity: bigint; feePpm: number; tickLower: number; tickUpper: number; amount0: bigint; amount1: bigint }): { zeroForOne: boolean; amountIn: bigint } | null {
  const s = o.sqrtPriceX96, L = o.liquidity, [sa, sb] = order(sqrtRatioAtTick(o.tickLower), sqrtRatioAtTick(o.tickUpper));
  if (L <= 0n || (o.amount0 <= 0n && o.amount1 <= 0n)) return null;
  const net = BigInt(1_000_000 - Math.round(o.feePpm));
  // The liquidity each token gives at p: null where the range takes none of the other (the price outside it).
  const l0 = (p: bigint, a0: bigint) => (p >= sb ? null : liquidityFor0(p > sa ? p : sa, sb, a0));
  const l1 = (p: bigint, a1: bigint) => (p <= sa ? null : liquidityFor1(sa, p < sb ? p : sb, a1));
  const x = l0(s, o.amount0), y = l1(s, o.amount1);
  // Too much of token0 for the range at this price: it is sold (the price falls); else token1 (the price rises).
  const zeroForOne = x === null || (y !== null && x > y);
  /** Selling down (or up) to the price p: what goes in, fee included, and whether that is too far (nothing left of it, or now too little of it). */
  const at = (p: bigint): { amountIn: bigint; over: boolean } => {
    const amountIn = divUp((zeroForOne ? amount0Delta(p, s, L, true) : amount1Delta(s, p, L, true)) * 1_000_000n, net);
    const out = zeroForOne ? amount1Delta(p, s, L, false) : amount0Delta(s, p, L, false);
    if (amountIn > (zeroForOne ? o.amount0 : o.amount1)) return { amountIn, over: true };
    const a = l0(p, zeroForOne ? o.amount0 - amountIn : o.amount0 + out), b = l1(p, zeroForOne ? o.amount1 + out : o.amount1 - amountIn);
    return { amountIn, over: zeroForOne ? a === null ? false : b === null || b >= a : b === null ? false : a === null || a >= b };
  };
  // Between the price now (nothing sold) and the range's far edge (where it takes none of what is bought): the furthest price not too far.
  let near = s, far = zeroForOne ? (sa < s ? sa : s) : sb > s ? sb : s;
  if (!at(far).over) near = far;
  else while ((zeroForOne ? near - far : far - near) > 1n) { const mid = (near + far) / 2n; if (at(mid).over) far = mid; else near = mid; }
  const amountIn = near === s ? 0n : at(near).amountIn;
  return amountIn > 0n ? { zeroForOne, amountIn } : null;
}

/** Liquidity used to value a range: amounts of 1e18 units of L are exact to well under a ppm for any pool. */
const L_REF = 10n ** 18n;

/**
 * Our liquidity for a position worth `usd` in [tickLower, tickUpper) at the pool's current sqrt price: the USD value of
 * L_REF units (amounts rounded up, as a mint takes them, at the given token prices), then l = ⌊usd · L_REF / that⌋.
 * Exact tick maths; the only float is the USD conversion of the two amounts.
 */
export function liquidityForUsd(o: { usd: number; sqrtPriceX96: bigint; tickLower: number; tickUpper: number; dec0: number; dec1: number; usd0: number; usd1: number }): { liquidity: bigint; usdPerLRef: number; amount0PerUsd: number; amount1PerUsd: number } {
  if (!(o.usd >= 0) || !Number.isFinite(o.usd)) throw new Error('usd must be ≥ 0');
  const sa = sqrtRatioAtTick(o.tickLower), sb = sqrtRatioAtTick(o.tickUpper);
  const { a0, a1 } = amountsForLiquidity(o.sqrtPriceX96, sa, sb, L_REF, true);
  const usdPerLRef = (Number(a0) / 10 ** o.dec0) * o.usd0 + (Number(a1) / 10 ** o.dec1) * o.usd1;
  if (!(usdPerLRef > 0)) throw new Error('range holds nothing at this price');
  const liquidity = BigInt(Math.floor((o.usd / usdPerLRef) * 1e18));
  return { liquidity, usdPerLRef, amount0PerUsd: Number(a0) / usdPerLRef, amount1PerUsd: Number(a1) / usdPerLRef };
}

/**
 * κ: the liquidity per dollar in the range over the liquidity per dollar full range (2√P per unit L in token1), at the
 * current price. κ(±5 %) = 41.5 (study V's convention, Pa = p/(1+w), Pb = p(1+w)). LVR per dollar in range = κ·σ²/8.
 */
export function concentration(sqrtPriceX96: bigint, tickLower: number, tickUpper: number): number {
  const s = Number(sqrtPriceX96) / 2 ** 96, sa = Number(sqrtRatioAtTick(tickLower)) / 2 ** 96, sb = Number(sqrtRatioAtTick(tickUpper)) / 2 ** 96;
  const sc = Math.min(Math.max(s, sa), sb);
  const valuePerL = (1 / sc - 1 / sb) * s * s + (sc - sa); // token1 units: x·P + y
  return valuePerL > 0 ? (2 * s) / valuePerL : Infinity;
}
