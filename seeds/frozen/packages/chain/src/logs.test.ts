/** The log reader (logs.ts) against a fake endpoint: spans, halving, and each log's time. */
import { describe, expect, it } from 'vitest';
import { TIME_GRID, logsInRange } from './logs.js';

/** A chain whose block n is made at 1,000 + n ÷ 10 s (whole seconds); logs at `at` blocks; a query over more than `cap` blocks is refused. */
function fake(at: readonly bigint[], o: { cap?: bigint; stamp?: boolean } = {}) {
  const calls = { logs: 0, blocks: 0 }, time = (n: bigint) => 1000 + Number(n / 10n);
  return { calls, client: {
    request: async ({ params: [p] }: { params: [{ fromBlock: string; toBlock: string }] }) => {
      calls.logs++;
      const lo = BigInt(p.fromBlock), hi = BigInt(p.toBlock);
      if (o.cap !== undefined && hi - lo + 1n > o.cap) throw new Error('range too wide');
      return at.filter((b) => b >= lo && b <= hi).map((b) => ({ address: '0xABC', topics: ['0x1'], data: '0x', blockNumber: `0x${b.toString(16)}`, logIndex: '0x0', blockTimestamp: o.stamp ? `0x${time(b).toString(16)}` : '0x0' }));
    },
    getBlock: async ({ blockNumber }: { blockNumber: bigint }) => { calls.blocks++; return { timestamp: BigInt(time(blockNumber)) }; },
  } as never, time };
}

describe('logs over a range', () => {
  it('a range wider than the chain\'s span is asked in spans; a refused span is halved; in chain order', async () => {
    const f = fake([5n, 150_000n, 250_000n], { cap: 60_000n });
    const logs = await logsInRange(f.client, 'robinhood', { address: ['0xabc'], topics: ['0x1'] }, 0n, 260_000n);
    expect(logs.map((l) => l.block)).toEqual([5n, 150_000n, 250_000n]);
    expect(logs[0]!.address).toBe('0xabc');
    expect(f.calls.logs).toBeGreaterThan(5);
  });

  it('a quiet span: each block\'s own time, read once', async () => {
    const f = fake([12_345n, 12_346n]), logs = await logsInRange(f.client, 'robinhood', { address: ['0xabc'], topics: ['0x1'] }, 10_000n, 20_000n);
    expect(logs.map((l) => [l.tsSec, l.tsExact])).toEqual([[f.time(12_345n), true], [f.time(12_346n), true]]);
    expect(f.calls.blocks).toBe(2);
  });

  it('a busy span: placed between the grid\'s blocks, at most a grid block a log; the endpoint\'s own time when it gives one', async () => {
    const at = Array.from({ length: 50 }, (_, i) => 3_000_000n + 7n + BigInt(i) * 37n), f = fake(at);
    const logs = await logsInRange(f.client, 'robinhood', { address: ['0xabc'], topics: ['0x1'] }, 3_000_000n, 3_000_000n + TIME_GRID - 1n);
    expect(logs.every((l) => !l.tsExact && Math.abs(l.tsSec - f.time(l.block)) <= 1)).toBe(true); // the fake's clock is a straight line
    expect(f.calls.blocks).toBe(2);
    const g = fake(at, { stamp: true }), own = await logsInRange(g.client, 'robinhood', { address: ['0xabc'], topics: ['0x1'] }, 3_000_000n, 3_000_000n + TIME_GRID - 1n);
    expect(own.every((l) => l.tsExact && l.tsSec === g.time(l.block))).toBe(true);
    expect(g.calls.blocks).toBe(0);
  });

  it('a second topic, when given, is asked of the endpoint as topic 1 (a singleton\'s logs for one pool)', async () => {
    let asked: unknown;
    const client = { request: async ({ params: [p] }: { params: [{ topics: unknown }] }) => { asked = p.topics; return []; }, getBlock: async () => ({ timestamp: 0n }) } as never;
    await logsInRange(client, 'robinhood', { address: ['0xabc'], topics: ['0x1'], topic1: ['0x2'] }, 0n, 10n);
    expect(asked).toEqual([['0x1'], ['0x2']]);
    await logsInRange(client, 'robinhood', { address: ['0xabc'], topics: ['0x1'] }, 0n, 10n);
    expect(asked).toEqual([['0x1']]);
    // A third topic (a factory's pools of two listed tokens); a second left out matches anything.
    await logsInRange(client, 'robinhood', { address: ['0xabc'], topics: ['0x1'], topic1: ['0x2'], topic2: ['0x3', '0x4'] }, 0n, 10n);
    expect(asked).toEqual([['0x1'], ['0x2'], ['0x3', '0x4']]);
    await logsInRange(client, 'robinhood', { address: ['0xabc'], topics: ['0x1'], topic2: ['0x3'] }, 0n, 10n);
    expect(asked).toEqual([['0x1'], null, ['0x3']]);
  });
});
