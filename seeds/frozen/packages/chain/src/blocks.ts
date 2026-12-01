import type { PublicClient } from 'viem';

/** The last block whose timestamp is at or before `tsSec`, by bisection on the chain's own block times (any chain, any block clock). */
export async function blockAtOrBefore(client: Pick<PublicClient, 'getBlock' | 'getBlockNumber'>, tsSec: number): Promise<{ number: bigint; tsMs: number }> {
  const tsOf = async (n: bigint) => Number((await client.getBlock({ blockNumber: n })).timestamp);
  let hi = await client.getBlockNumber(), hiTs = await tsOf(hi);
  if (hiTs <= tsSec) return { number: hi, tsMs: hiTs * 1000 };
  let lo = 0n, loTs = await tsOf(lo);
  if (loTs > tsSec) throw new Error(`no block at or before ${new Date(tsSec * 1000).toISOString()}`);
  while (hi - lo > 1n) {
    const mid = (lo + hi) / 2n, t = await tsOf(mid);
    if (t <= tsSec) { lo = mid; loTs = t; } else hi = mid;
  }
  return { number: lo, tsMs: loTs * 1000 };
}
