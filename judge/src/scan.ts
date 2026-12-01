/**
 * What the judge looks for in a chain's logs, from the block it last looked at to the head: the registry tokens'
 * Transfers between the wallet and the owner (flows.ts), and the Uniswap v4 position NFTs sent to the wallet (v4's
 * PositionManager does not list an owner's NFTs). The frozen logsInRange splits a range to the node's caps.
 */
import { decodeEventLog, erc20Abi, getAddress, pad, toEventSelector, type Address, type Hex, type PublicClient } from 'viem';
import type { Move } from './flows.js';
import { ASSET_LIST, UNISWAP_V4, assetByToken, logsInRange, toUnits, type ChainKey } from './frozen.js';
import { keyOf } from './holdings.js';

/** ERC-20's Transfer, and ERC-721's: the same event, its amount or its id last. */
const TRANSFER = toEventSelector('Transfer(address,address,uint256)');
const topic = (a: string): Hex => pad(a.toLowerCase() as Address);
/** A public node takes this many addresses in one log query (Base's publicnode, 2026-11-30). */
const ADDRESSES_PER_QUERY = 10;

/** Every registry token's Transfer between the two addresses, either way, in blocks [from, to]. */
export async function transferMoves(client: PublicClient, chain: ChainKey, wallet: string, owner: string, from: bigint, to: bigint): Promise<Move[]> {
  const tokens = ASSET_LIST.flatMap((a) => (a.tokens[chain] ? [a.tokens[chain]!.address] : []));
  if (!tokens.length || from > to) return [];
  const both = [topic(wallet), topic(owner)], groups = Array.from({ length: Math.ceil(tokens.length / ADDRESSES_PER_QUERY) }, (_, i) => tokens.slice(i * ADDRESSES_PER_QUERY, (i + 1) * ADDRESSES_PER_QUERY));
  const logs = (await Promise.all(groups.map((address) => logsInRange(client, chain, { address, topics: [TRANSFER], topic1: both, topic2: both }, from, to)))).flat();
  return logs.flatMap((l): Move[] => {
    const asset = assetByToken(chain, l.address);
    if (!asset) return [];
    const { args } = decodeEventLog({ abi: erc20Abi, eventName: 'Transfer', data: l.data, topics: l.topics as [Hex, ...Hex[]] });
    return [{ at: l.tsSec * 1000, chain, key: keyOf(chain, asset.key), units: toUnits(args.value, asset.tokens[chain]!.decimals), from: args.from, to: args.to, ref: `${chain}:${l.block}:${l.logIndex}` }];
  });
}

/** The ids of the v4 position NFTs sent to the wallet in blocks [from, to] (whether it still holds them is read later). */
export async function v4Received(client: PublicClient, chain: ChainKey, wallet: string, from: bigint, to: bigint): Promise<bigint[]> {
  const c = UNISWAP_V4[chain];
  if (!c || from > to) return [];
  const logs = await logsInRange(client, chain, { address: [getAddress(c.positionManager)], topics: [TRANSFER], topic2: [topic(wallet)] }, from, to, { times: false });
  return logs.map((l) => BigInt(l.topics[3]!));
}
