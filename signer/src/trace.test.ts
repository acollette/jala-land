import { createClient, custom, encodeAbiParameters, encodeErrorResult, pad, parseAbi, toEventSelector, toHex, type Address, type Hex } from 'viem';
import { describe, expect, it } from 'vitest';
import { movementsOf, readSimulation, revertReason, trace, WITNESS, type RawLog } from './trace.js';

const SELF: Address = '0x1111111111111111111111111111111111111111';
const POOL: Address = '0x3333333333333333333333333333333333333333';
const THIEF: Address = '0x5555555555555555555555555555555555555555';

const TRANSFER = toEventSelector('Transfer(address,address,uint256)');
const word = (a: Address): Hex => pad(a, { size: 32 });
const amount = (n: bigint): Hex => toHex(n, { size: 32 });

/** A Transfer as a token writes it, and as the node writes a native transfer under `traceTransfers`. */
const transfer = (from: Address, to: Address): RawLog => ({ topics: [TRANSFER, word(from), word(to)], data: amount(5n) });

const witnessed = { status: 'success' as const, data: '0x' as Hex, logs: [transfer(WITNESS.from, WITNESS.to)] };

describe('movementsOf', () => {
  it('reads an ERC-20 or native Transfer, and an ERC-721 one with its id indexed', () => {
    const nft: RawLog = { topics: [TRANSFER, word(POOL), word(SELF), amount(42n)], data: '0x' };
    expect(movementsOf([transfer(SELF, POOL), nft])).toEqual({ ok: true, movements: [{ from: SELF, to: POOL }, { from: POOL, to: SELF }] });
  });

  it('reads an ERC-1155 transfer, whose first indexed argument is the operator and not the sender', () => {
    const single: RawLog = { topics: [toEventSelector('TransferSingle(address,address,address,uint256,uint256)'), word(POOL), word(SELF), word(THIEF)], data: '0x' };
    const batch: RawLog = { topics: [toEventSelector('TransferBatch(address,address,address,uint256[],uint256[])'), word(POOL), word(SELF), word(THIEF)], data: '0x' };
    expect(movementsOf([single, batch])).toEqual({ ok: true, movements: [{ from: SELF, to: THIEF }, { from: SELF, to: THIEF }] });
  });

  it('reads an old token that indexes nothing', () => {
    const data = encodeAbiParameters([{ type: 'address' }, { type: 'address' }, { type: 'uint256' }], [SELF, THIEF, 1n]);
    expect(movementsOf([{ topics: [TRANSFER], data }])).toEqual({ ok: true, movements: [{ from: SELF, to: THIEF }] });
  });

  it('leaves aside the logs that move nothing', () => {
    const approval: RawLog = { topics: [toEventSelector('Approval(address,address,uint256)'), word(SELF), word(POOL)], data: amount(5n) };
    expect(movementsOf([approval, { topics: [], data: '0x' }])).toEqual({ ok: true, movements: [] });
  });

  it('refuses a Transfer it cannot read, instead of leaving it out', () => {
    const short: RawLog = { topics: [TRANSFER, word(SELF)], data: amount(5n) };
    const dirty: RawLog = { topics: [TRANSFER, word(SELF), `0x01${'00'.repeat(11)}${THIEF.slice(2)}`], data: amount(5n) };
    for (const log of [short, dirty]) {
      const t = movementsOf([transfer(SELF, POOL), log]);
      expect(t.ok ? null : t.reason).toMatch(/cannot be read/);
    }
  });
});

describe('revertReason', () => {
  it('says what the contract said', () => {
    expect(revertReason(encodeErrorResult({ abi: parseAbi(['error Error(string)']), args: ['not enough'] }))).toBe('not enough');
    expect(revertReason(encodeErrorResult({ abi: parseAbi(['error Panic(uint256)']), args: [17n] }))).toBe('panic 17');
    expect(revertReason('0xdeadbeef00')).toBe('error 0xdeadbeef');
    expect(revertReason('0x')).toBe('no reason given');
    expect(revertReason(undefined)).toBe('no reason given');
  });
});

describe('readSimulation', () => {
  it('gives the movements of the team\'s call, and not the witness\'s', () => {
    const mine = { status: 'success' as const, data: '0x' as Hex, logs: [transfer(SELF, POOL), transfer(POOL, THIEF)] };
    expect(readSimulation([mine, witnessed])).toEqual({ ok: true, movements: [{ from: SELF, to: POOL }, { from: POOL, to: THIEF }] });
  });

  it('refuses a call that would revert, with its reason', () => {
    const data = encodeErrorResult({ abi: parseAbi(['error Error(string)']), args: ['health factor too low'] });
    const t = readSimulation([{ status: 'failure', data }, witnessed]);
    expect(t.ok ? null : t.reason).toBe('the call would revert: health factor too low');
  });

  it('refuses a node that does not show the witness\'s native transfer: no logs is not no movement', () => {
    const mine = { status: 'success' as const, data: '0x' as Hex, logs: [] };
    for (const witness of [{ status: 'success' as const, data: '0x' as Hex }, { status: 'success' as const, logs: [] }, { status: 'failure' as const, logs: [] }]) {
      const t = readSimulation([mine, witness]);
      expect(t.ok ? null : t.reason).toMatch(/does not trace native transfers/);
    }
  });

  it('refuses an answer with fewer calls than were asked', () => {
    expect(readSimulation([]).ok).toBe(false);
    expect(readSimulation([witnessed]).ok).toBe(false);
  });
});

/** A node that is a function: the transport hands it every JSON-RPC request. */
function node(answer: (method: string, params: unknown) => unknown) {
  const methods: string[] = [];
  const client = createClient({
    transport: custom({
      request: async ({ method, params }: { method: string; params?: unknown }) => {
        methods.push(method);
        return answer(method, params);
      },
    }, { retryCount: 0 }),
  });
  return { client, methods };
}

/** One simulated block as a node answers it, with only what viem reads. */
const block = (calls: unknown[]) => [{ number: '0x1', timestamp: '0x1', gasLimit: '0x1c9c380', gasUsed: '0x5208', baseFeePerGas: '0x0', transactions: [], calls }];
const rpcLog = (l: RawLog) => ({ address: '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', topics: l.topics, data: l.data, blockNumber: '0x1', logIndex: '0x0', transactionIndex: '0x0', removed: false });
const call = { chainId: 8453, to: POOL, data: '0x' as Hex, value: 3n };

describe('trace, over a faked transport', () => {
  it('asks eth_simulateV1 for the transfers, from the team\'s address, with the witness behind', async () => {
    let asked: unknown;
    const { client, methods } = node((_method, params) => {
      asked = params;
      return block([
        { status: '0x1', returnData: '0x', gasUsed: '0x5208', logs: [rpcLog(transfer(SELF, POOL)), rpcLog(transfer(POOL, THIEF))] },
        { status: '0x1', returnData: '0x', gasUsed: '0x5208', logs: [rpcLog(transfer(WITNESS.from, WITNESS.to))] },
      ]);
    });
    expect(await trace(client, SELF, call)).toEqual({ ok: true, movements: [{ from: SELF, to: POOL }, { from: POOL, to: THIEF }] });
    expect(methods).toEqual(['eth_simulateV1']);
    const [request] = asked as [{ traceTransfers: boolean; blockStateCalls: { calls: { from: string; to: string; value: string }[] }[] }];
    expect(request.traceTransfers).toBe(true);
    const calls = request.blockStateCalls[0]!.calls;
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({ from: SELF, to: POOL, value: '0x3' });
    expect(calls[1]).toMatchObject({ from: WITNESS.from, to: WITNESS.to, value: '0x1' });
  });

  it('refuses when the node does not know the method', async () => {
    const { client } = node(() => {
      throw Object.assign(new Error('Method not found'), { code: -32601 });
    });
    const t = await trace(client, SELF, call);
    expect(t.ok ? null : t.reason).toBe('the call cannot be simulated: this node does not offer eth_simulateV1');
  });

  it('refuses when the node fails, and repeats no URL from its error', async () => {
    const { client } = node(() => {
      throw Object.assign(new Error('upstream https://rpc.example/v2/SECRETKEY timed out'), { code: -32000 });
    });
    const t = await trace(client, SELF, call);
    expect(t.ok).toBe(false);
    expect(t.ok ? '' : t.reason).toMatch(/^the call cannot be simulated: /);
    expect(JSON.stringify(t)).not.toMatch(/SECRETKEY|https:/);
  });

  it('refuses a simulated revert with the contract\'s words', async () => {
    const data = encodeErrorResult({ abi: parseAbi(['error Error(string)']), args: ['paused'] });
    const { client } = node(() => block([
      { status: '0x0', returnData: data, gasUsed: '0x5208', error: { code: 3, message: 'execution reverted' }, logs: [] },
      { status: '0x1', returnData: '0x', gasUsed: '0x5208', logs: [rpcLog(transfer(WITNESS.from, WITNESS.to))] },
    ]));
    expect(await trace(client, SELF, call)).toEqual({ ok: false, reason: 'the call would revert: paused' });
  });
});
