/**
 * A contract's logs over a block range, read through the public endpoints whatever their caps: the range is asked in
 * spans of the chain's `logRange` (the registry), a span the endpoint refuses (too wide, too many logs) is halved and
 * asked again, and the span grows back after an answer.
 *
 * Each log comes with its block's time: the endpoint's own `blockTimestamp` where it gives one (Robinhood Chain's
 * answers 0x0, 2026-11-15), else read from the chain. Its blocks are read one by one where that costs no more than a grid
 * (a quiet span, an hourly run); in a busy span the time is placed between the blocks of a grid every `TIME_GRID` blocks,
 * read from the chain, on a straight line: within about 15 s on Robinhood Chain (measured 2026-11-15 against every
 * thousandth block of two 100,000-block spans: 7.6 s and 13.4 s at worst), where a block a log is no request a log.
 * The endpoint refuses batched requests (429), so each block is one request; the grid's blocks are kept for the process.
 */
import type { PublicClient } from 'viem';
import { CHAINS, type Chain, type ChainKey, type Hex } from '@mm/registry';

/** One log as the desk reads it: its block's time in seconds (`tsExact` false: placed on the grid, within about 15 s). */
export interface ChainLog { address: string; topics: Hex[]; data: Hex; block: bigint; logIndex: number; tsSec: number; tsExact: boolean }

/** The endpoints' common cap on a log query's block range, for a chain that states none. */
export const DEFAULT_LOG_RANGE = 10_000;
/** The grid a busy span's block times are placed on, and how many blocks are read side by side. */
export const TIME_GRID = 5_000n, TIME_READS = 4;

interface RpcLog { address: string; topics: Hex[]; data: Hex; blockNumber: Hex; logIndex: Hex; blockTimestamp?: Hex; removed?: boolean }

/** Block times read, by chain and block: a grid's blocks serve every pool on the chain. Cleared past `MAX_KEPT`. */
const kept = new Map<string, number>(), MAX_KEPT = 200_000;

/** The times of these blocks (seconds), read from the chain, a few at a time, each once a process. */
async function blockTimes(client: Pick<PublicClient, 'getBlock'>, chain: ChainKey, blocks: readonly bigint[]): Promise<Map<bigint, number>> {
  if (kept.size > MAX_KEPT) kept.clear();
  const todo = [...new Set(blocks)].filter((b) => !kept.has(`${chain}:${b}`));
  for (let i = 0; i < todo.length; i += TIME_READS)
    await Promise.all(todo.slice(i, i + TIME_READS).map(async (b) => { kept.set(`${chain}:${b}`, Number((await client.getBlock({ blockNumber: b })).timestamp)); }));
  return new Map(blocks.map((b) => [b, kept.get(`${chain}:${b}`)!]));
}

/**
 * The times of the blocks `need` in the span [lo, hi]: each read when they are no more than the grid's blocks would be,
 * else placed between the grid blocks around each (the span's end standing for the grid's last). Pure but for the reads.
 */
async function spanTimes(client: Pick<PublicClient, 'getBlock'>, chain: ChainKey, need: readonly bigint[], hi: bigint): Promise<{ ts: Map<bigint, number>; exact: boolean }> {
  const G = TIME_GRID, around = (b: bigint): [bigint, bigint] => { const a = (b / G) * G, z = a + G; return [a, z > hi ? hi : z]; };
  const grid = [...new Set(need.flatMap((b) => around(b)))];
  if (need.length <= grid.length) return { ts: await blockTimes(client, chain, need), exact: true };
  const at = await blockTimes(client, chain, grid), ts = new Map<bigint, number>();
  for (const b of need) {
    const [a, z] = around(b), ta = at.get(a)!, tz = at.get(z)!;
    ts.set(b, z === a ? ta : Math.round(ta + ((tz - ta) * Number(b - a)) / Number(z - a)));
  }
  return { ts, exact: false };
}

/**
 * The logs of `address` (one or more) whose first topic is one of `topics` (and, with `topic1`, whose second is one of
 * those: a singleton's logs for one of its pools; with `topic2`, whose third is one of those: a factory's pools of two
 * listed tokens; with `topic3`, whose fourth is: the same where the pool comes first), in blocks [from, to], in chain
 * order. Throws when a single block cannot be read.
 */
export async function logsInRange(client: Pick<PublicClient, 'request' | 'getBlock'>, chain: ChainKey, q: { address: readonly string[]; topics: readonly Hex[]; topic1?: readonly Hex[]; topic2?: readonly Hex[]; topic3?: readonly Hex[] }, from: bigint, to: bigint, o: { times?: boolean } = {}): Promise<ChainLog[]> {
  const max = BigInt((CHAINS[chain] as Chain).logRange ?? DEFAULT_LOG_RANGE), out: ChainLog[] = [];
  // A topic left out matches anything (null); trailing ones are not sent.
  const topics = [[...q.topics], ...[q.topic1, q.topic2, q.topic3].map((t) => (t ? [...t] : null))];
  while (topics.length > 1 && topics.at(-1) === null) topics.pop();
  let span = max;
  for (let lo = from; lo <= to;) {
    const hi = lo + span - 1n < to ? lo + span - 1n : to;
    let got: RpcLog[];
    try {
      got = (await client.request({ method: 'eth_getLogs', params: [{ address: [...q.address] as Hex[], topics, fromBlock: `0x${lo.toString(16)}`, toBlock: `0x${hi.toString(16)}` }] } as never)) as RpcLog[];
    } catch (e) {
      if (span === 1n) throw e;
      span = span / 2n; // too wide or too many logs: the same start, half the span
      continue;
    }
    const live = got.filter((l) => !l.removed), own = (l: RpcLog) => (l.blockTimestamp === undefined ? 0 : Number(BigInt(l.blockTimestamp)));
    // `times: false`: a caller that needs no time (a sum over blocks) is spared the block reads; tsSec is then 0.
    const { ts, exact } = o.times === false ? { ts: new Map<bigint, number>(), exact: false } : await spanTimes(client, chain, [...new Set(live.filter((l) => own(l) <= 0).map((l) => BigInt(l.blockNumber)))], hi);
    for (const l of live) {
      const block = BigInt(l.blockNumber), given = own(l) > 0;
      out.push({ address: l.address.toLowerCase(), topics: l.topics, data: l.data, block, logIndex: Number(BigInt(l.logIndex)), tsSec: given ? own(l) : ts.get(block) ?? 0, tsExact: given || exact });
    }
    lo = hi + 1n;
    if (span < max) span = span * 2n > max ? max : span * 2n;
  }
  return out.sort((a, b) => (a.block === b.block ? a.logIndex - b.logIndex : a.block < b.block ? -1 : 1));
}
