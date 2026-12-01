/**
 * For the tests only: a fake node that answers the calls the judge makes from a plain object the test changes, and a
 * temporary folder. No network, no key. Nothing here is imported by the judge itself.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPublicClient, custom, decodeFunctionData, encodeFunctionResult, erc20Abi, numberToHex, parseAbi, type Abi, type Hex, type PublicClient } from 'viem';
import { aavePoolAbi, v3FactoryAbi, v3ManagerAbi, v3PoolAbi, v4ManagerAbi, v4StateAbi } from './abis.js';

export function tempDir(): { path: string; remove(): void } {
  const path = mkdtempSync(join(tmpdir(), 'jala-judge-test-'));
  return { path, remove: () => rmSync(path, { recursive: true, force: true }) };
}

const otherAbi = parseAbi([
  'function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)',
  'function uiMultiplier() view returns (uint256)',
]);
const ABI = [...erc20Abi, ...aavePoolAbi, ...v3ManagerAbi, ...v3FactoryAbi, ...v3PoolAbi, ...v4ManagerAbi, ...v4StateAbi, ...otherAbi] as Abi;

export const GENESIS_SEC = 1_700_000_000;
/** One block a minute from GENESIS_SEC. */
export const blockAt = (ms: number): bigint => BigInt(Math.floor((ms / 1000 - GENESIS_SEC) / 60));

export interface FakeLog { address: string; topics: Hex[]; data: Hex; block: bigint }
export interface World {
  now: number;
  /** `<contract>:<function>` (lower-case address) → the answer to a call, given its arguments. */
  calls: Record<string, (args: readonly unknown[]) => unknown>;
  /** `<token>:<holder>` (lower case) → raw balance; anything else holds nothing. */
  balances: Record<string, bigint>;
  wei: Record<string, bigint>;
  nonces: Record<string, number>;
  logs: FakeLog[];
  /** Methods to fail, as a node that does not answer. */
  down: Set<string>;
}

export function fakeNode(): { client: PublicClient; world: World } {
  const world: World = { now: 0, calls: {}, balances: {}, wei: {}, nonces: {}, logs: [], down: new Set() };
  const head = () => blockAt(world.now);
  const blockTag = (x: unknown): bigint => (typeof x === 'string' && x.startsWith('0x') ? BigInt(x) : head());
  const block = (n: bigint) => ({ number: numberToHex(n), timestamp: numberToHex(GENESIS_SEC + Number(n) * 60), hash: numberToHex(n, { size: 32 }), parentHash: numberToHex(0, { size: 32 }), transactions: [], logsBloom: null, nonce: null });
  const matches = (want: unknown, got: Hex | undefined) => want === null || want === undefined || (Array.isArray(want) ? want.map((x: string) => x.toLowerCase()).includes(got?.toLowerCase() ?? '') : String(want).toLowerCase() === got?.toLowerCase());

  async function request({ method, params }: { method: string; params?: unknown }): Promise<unknown> {
    const p = (params ?? []) as unknown[];
    if (world.down.has(method)) throw new Error(`${method}: the node is down`);
    switch (method) {
      case 'eth_chainId': return '0x2105';
      case 'eth_blockNumber': return numberToHex(head());
      case 'eth_getBlockByNumber': return block(blockTag(p[0]));
      case 'eth_getBalance': return numberToHex(world.wei[String(p[0]).toLowerCase()] ?? 0n);
      case 'eth_getTransactionCount': return numberToHex(world.nonces[String(p[0]).toLowerCase()] ?? 0);
      case 'eth_getLogs': {
        const q = p[0] as { address: string[]; topics: unknown[]; fromBlock: Hex; toBlock: Hex };
        return world.logs.filter((l) => l.block >= BigInt(q.fromBlock) && l.block <= BigInt(q.toBlock) && q.address.some((a) => a.toLowerCase() === l.address.toLowerCase()) && q.topics.every((t, i) => matches(t, l.topics[i])))
          .map((l, i) => ({ address: l.address, topics: l.topics, data: l.data, blockNumber: numberToHex(l.block), logIndex: numberToHex(i), blockTimestamp: numberToHex(GENESIS_SEC + Number(l.block) * 60) }));
      }
      case 'eth_call': {
        const { to, data } = p[0] as { to: string; data: Hex };
        const { functionName, args = [] } = decodeFunctionData({ abi: ABI, data });
        const own = world.calls[`${to.toLowerCase()}:${functionName}`];
        let result: unknown;
        if (own) result = own(args);
        else if (functionName === 'balanceOf') result = world.balances[`${to.toLowerCase()}:${String(args[0]).toLowerCase()}`] ?? 0n;
        else if (functionName === 'uiMultiplier') result = 10n ** 18n;
        else if (functionName === 'getReservesList') result = [];
        else throw new Error('execution reverted');
        return encodeFunctionResult({ abi: ABI, functionName, result } as never);
      }
      default: throw new Error(`the fake node does not answer ${method}`);
    }
  }
  return { client: createPublicClient({ transport: custom({ request }, { retryCount: 0 }) }) as PublicClient, world };
}

/** A fetch that answers with `answer(url, init)` as JSON, and fails for what it returns undefined. */
export function fakeFetch(answer: (url: string, init: RequestInit | undefined) => { status?: number; body: unknown } | undefined): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const a = answer(String(input), init);
    if (!a) throw new TypeError('fetch failed');
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
}
