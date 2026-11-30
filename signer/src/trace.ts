/**
 * Where the money of a call would really go: the call is simulated from the team's address and every movement of value
 * is read from the logs. `eth_simulateV1` with `traceTransfers` makes the node write a native transfer as a Transfer
 * log too, so one decoding covers tokens and value.
 *
 * An unknown figure is never zero: a node that cannot simulate, a call that reverts, a Transfer log that cannot be
 * read, or a node that does not prove it traces native value, is a refusal and never an empty list of movements.
 */
import { BaseError, decodeErrorResult, getAddress, keccak256, MethodNotFoundRpcError, MethodNotSupportedRpcError, toEventSelector, toHex, type Address, type Client, type Hex } from 'viem';
import { simulateBlocks } from 'viem/actions';
import { brief } from './errors.js';
import type { Call, Movement } from './policy.js';

export type Trace = { ok: true; movements: Movement[] } | { ok: false; reason: string };

const refuse = (reason: string): Trace => ({ ok: false, reason });

/** ERC-20 and ERC-721 share this signature, and so does the log the node writes for native value. */
const TRANSFER = toEventSelector('Transfer(address,address,uint256)');
/** ERC-1155 moves value as well; its sender and recipient are the second and third indexed arguments. */
const TRANSFER_SINGLE = toEventSelector('TransferSingle(address,address,address,uint256,uint256)');
const TRANSFER_BATCH = toEventSelector('TransferBatch(address,address,address,uint256[],uint256[])');

export interface RawLog { topics: readonly Hex[]; data: Hex }

/** An address as a 32-byte word. Anything in the upper twelve bytes means this is not an address: unreadable. */
function wordAddress(word: string | undefined): Address | null {
  if (word === undefined || !/^[0-9a-fA-F]{64}$/.test(word) || !/^0{24}/.test(word)) return null;
  return getAddress(`0x${word.slice(24)}`);
}

const topicAddress = (topic: Hex | undefined): Address | null => wordAddress(topic?.slice(2));

function movementOf(log: RawLog): Movement | null | 'unreadable' {
  const [signature, a, b, c] = log.topics;
  let from: Address | null;
  let to: Address | null;
  if (signature === TRANSFER) {
    if (log.topics.length === 3 || log.topics.length === 4) {
      // ERC-20 (the amount in the data) or ERC-721 (the id as a third indexed argument).
      from = topicAddress(a);
      to = topicAddress(b);
    } else if (log.topics.length === 1 && log.data.length === 2 + 3 * 64) {
      // Old tokens index nothing: both addresses are in the data.
      from = wordAddress(log.data.slice(2, 66));
      to = wordAddress(log.data.slice(66, 130));
    } else return 'unreadable';
  } else if (signature === TRANSFER_SINGLE || signature === TRANSFER_BATCH) {
    if (log.topics.length !== 4) return 'unreadable';
    from = topicAddress(b);
    to = topicAddress(c);
  } else return null;
  return from && to ? { from, to } : 'unreadable';
}

/** Pure: the movements of value in a list of logs, amounts left aside (a rule on who is paid needs no amount). */
export function movementsOf(logs: readonly RawLog[]): Trace {
  const movements: Movement[] = [];
  for (const log of logs) {
    const m = movementOf(log);
    if (m === 'unreadable') return refuse('the simulation has a Transfer log that cannot be read');
    if (m) movements.push(m);
  }
  return { ok: true, movements };
}

/** Pure: what a reverted call said, in a few words. */
export function revertReason(data: Hex | undefined): string {
  if (!data || data === '0x') return 'no reason given';
  try {
    const d = decodeErrorResult({ data });
    if (d.errorName === 'Error') return String(d.args?.[0]);
    if (d.errorName === 'Panic') return `panic ${String(d.args?.[0])}`;
  } catch {
    // A custom error of the contract: its selector is all we can name.
  }
  return `error ${data.slice(0, 10)}`;
}

/**
 * The witness: one wei between two addresses nobody uses, simulated after the team's call in the same request. Its
 * log proves that this node, for this very answer, traced native transfers. Without it, value an allowed contract
 * passes on to a stranger would be invisible on a node that ignores `traceTransfers`, and the call would pass.
 */
export const WITNESS: { from: Address; to: Address } = {
  from: nobody('jala-land-signer: the witness pays'),
  to: nobody('jala-land-signer: the witness is paid'),
};

/** An address derived from a sentence: no key, no code, and no chain's precompile sits there. */
function nobody(sentence: string): Address {
  return getAddress(`0x${keccak256(toHex(sentence)).slice(-40)}`);
}

export interface SimulatedCall { status: 'success' | 'failure'; data?: Hex | undefined; logs?: readonly RawLog[] | undefined }

/** Pure: the node's answer for [the team's call, the witness] read into movements or a refusal. */
export function readSimulation(calls: readonly SimulatedCall[]): Trace {
  const [mine, witness] = calls;
  if (!mine || !witness || calls.length !== 2) return refuse('the call cannot be simulated: the node answered something else than was asked');
  if (mine.status !== 'success') return refuse(`the call would revert: ${revertReason(mine.data)}`);
  const seen = witness.status === 'success' ? movementsOf(witness.logs ?? []) : null;
  const traced = seen?.ok && seen.movements.some((m) => m.from === WITNESS.from && m.to === WITNESS.to);
  if (!traced) return refuse('the call cannot be checked: this node does not trace native transfers');
  return movementsOf(mine.logs ?? []);
}

function unsupported(e: unknown): boolean {
  return e instanceof BaseError && e.walk((x) => x instanceof MethodNotFoundRpcError || x instanceof MethodNotSupportedRpcError) !== null;
}

/** Simulates one call from `from` on the latest block. Never throws: what cannot be simulated is a refusal. */
export async function trace(client: Client, from: Address, call: Call): Promise<Trace> {
  try {
    const blocks = await simulateBlocks(client, {
      blocks: [{
        calls: [
          { account: from, to: call.to, data: call.data, value: call.value },
          { account: WITNESS.from, to: WITNESS.to, value: 1n },
        ],
        stateOverrides: [{ address: WITNESS.from, balance: 10n ** 18n }],
      }],
      traceTransfers: true,
    });
    return readSimulation(blocks[0]?.calls ?? []);
  } catch (e) {
    if (unsupported(e)) return refuse('the call cannot be simulated: this node does not offer eth_simulateV1');
    return refuse(`the call cannot be simulated: ${brief(e)}`);
  }
}
