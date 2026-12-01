/**
 * The bot's role on the desk's Safe, as read on-chain (step 8; docs/decisions.md, "Automatic re-centring with a Safe"):
 * a Zodiac Roles v2 module (the registry's `roles` fact), owned by the Safe, acting for the Safe, enabled on it as its
 * one module. The Safe sets the role (Ledger-signed); the bot's key calls `execTransactionWithRole`, and the module lets
 * through only what the role allows. Its address is fixed by the Safe (Zodiac's factory, the desk's set-up and salt), so
 * a module someone else made cannot pass for the desk's. Also the role's daily limits as they stand now.
 */
import { concat, encodeAbiParameters, encodeFunctionData, getAddress, getContractAddress, keccak256, pad, parseAbi, stringToHex, toHex, type Hex, type PublicClient } from 'viem';
import { chainOf, lower, sameAddress, type Address, type ChainKey, type RolesContracts } from '@mm/registry';
import type { Clients } from './clients.js';

/** Zodiac Roles v2's own functions the desk calls or reads (a hand-written subset of the verified source). */
export const ROLES_ABI = parseAbi([
  'struct ConditionFlat { uint8 parent; uint8 paramType; uint8 operator; bytes compValue; }',
  'function setUp(bytes initParams)',
  'function owner() view returns (address)',
  'function avatar() view returns (address)',
  'function target() view returns (address)',
  'function getModulesPaginated(address start, uint256 pageSize) view returns (address[] array, address next)',
  'function disableModule(address prevModule, address module)',
  'function allowances(bytes32 key) view returns (uint128 refill, uint128 maxRefill, uint64 period, uint128 balance, uint64 timestamp)',
  'function assignRoles(address module, bytes32[] roleKeys, bool[] memberOf)',
  'function scopeTarget(bytes32 roleKey, address targetAddress)',
  'function revokeTarget(bytes32 roleKey, address targetAddress)',
  'function scopeFunction(bytes32 roleKey, address targetAddress, bytes4 selector, ConditionFlat[] conditions, uint8 options)',
  'function setAllowance(bytes32 key, uint128 balance, uint128 maxRefill, uint128 refill, uint64 period, uint64 timestamp)',
  'function execTransactionWithRole(address to, uint256 value, bytes data, uint8 operation, bytes32 roleKey, bool shouldRevert) returns (bool success)',
]);

const MODULE_FACTORY_ABI = parseAbi(['function deployModule(address masterCopy, bytes initializer, uint256 saltNonce) returns (address proxy)']);

/** The one role the desk sets: re-centring. Its key is this name, as Zodiac's own tools write a role's key. */
export const RECENTRE_ROLE: Hex = stringToHex('recentre', { size: 32 });
/** The desk's one module per Safe: Zodiac's factory salt the desk always uses, so the Safe always finds the same address. */
export const ROLES_SALT_NONCE = 0n;

/** The start of a Safe's, or a Zodiac module's, linked list of modules: the same sentinel in both. */
export const MODULES_SENTINEL: Address = '0x0000000000000000000000000000000000000001';

/** The module before `m` in `list` (as read, in order), as `disableModule` asks for it: the sentinel before the first. */
export function moduleBefore(list: readonly string[], m: string): Address {
  const i = list.findIndex((x) => sameAddress(x, m));
  if (i < 0) throw new Error(`${m} is not in the list of modules`);
  return lower(i === 0 ? MODULES_SENTINEL : list[i - 1]!);
}

export const rolesContracts = (chain: ChainKey): RolesContracts => {
  const c = chainOf(chain).roles;
  if (!c) throw new Error(`the bot's role cannot be set on ${chainOf(chain).name}`);
  return c;
};

/** The module's set-up: the Safe its owner (only the Safe changes the role), its avatar and its target (it acts as the Safe). */
export const rolesInitializer = (safe: Address): Hex =>
  encodeFunctionData({ abi: ROLES_ABI, functionName: 'setUp', args: [encodeAbiParameters([{ type: 'address' }, { type: 'address' }, { type: 'address' }], [getAddress(safe), getAddress(safe), getAddress(safe)])] });

/** Where the desk's module for `safe` is on `chain`, made or not: Zodiac's factory puts a minimal proxy of the mastercopy at CREATE2(keccak256(keccak256(initializer), salt)). */
export function rolesAddressFor(chain: ChainKey, safe: Address): Address {
  const c = rolesContracts(chain);
  const salt = keccak256(concat([keccak256(rolesInitializer(safe)), pad(toHex(ROLES_SALT_NONCE), { size: 32 })]));
  const bytecode = concat(['0x602d8060093d393df3363d3d373d3d3d363d73', getAddress(c.mastercopy), '0x5af43d82803e903d91602b57fd5bf3']);
  return lower(getContractAddress({ opcode: 'CREATE2', from: getAddress(c.moduleFactory), salt, bytecode }));
}

/** The call that makes the desk's module for `safe` (anyone may send it; the Safe sends it in its set-up). */
export const deployRolesCall = (chain: ChainKey, safe: Address): { to: Address; data: Hex } => {
  const c = rolesContracts(chain);
  return { to: lower(c.moduleFactory), data: encodeFunctionData({ abi: MODULE_FACTORY_ABI, functionName: 'deployModule', args: [getAddress(c.mastercopy), rolesInitializer(safe), ROLES_SALT_NONCE] }) };
};

export interface RolesRead {
  address: Address;
  /** The module has code. */
  created: boolean;
  /**
   * Every key enabled on the module, in its list's order (none while it is not made). The role's set-up gives the bot's
   * key the role and enables it in one call, and disables any other key; Zodiac keeps no readable list of a role's
   * members, but a key not enabled can make no call through the module.
   */
  keys: Address[];
  /** The bot's key is among them (null: the module is not made, or no bot key is named). */
  keyEnabled: boolean | null;
}

/** More keys than the desk ever enables: a list this long is not read in part and taken for the whole. */
const KEYS_PAGE = 20n;

/** The desk's module for `safe` on `chain`: where it is, whether it is made, the keys enabled on it, and whether `bot` is one. */
export async function readRoles(client: PublicClient, chain: ChainKey, safe: Address, bot: Address | null): Promise<RolesRead> {
  const address = rolesAddressFor(chain, safe), code = await client.getCode({ address });
  const created = !!code && code !== '0x';
  const [listed] = created ? await client.readContract({ address, abi: ROLES_ABI, functionName: 'getModulesPaginated', args: [MODULES_SENTINEL, KEYS_PAGE] }) : [[]];
  if (BigInt(listed.length) >= KEYS_PAGE) throw new Error(`the role module ${address} has ${KEYS_PAGE} keys or more enabled: they cannot all be read`);
  const keys = listed.map(lower);
  return { address, created, keys, keyEnabled: created && bot ? keys.some((k) => sameAddress(k, bot)) : null };
}

/**
 * Why a module enabled on the Safe is not the desk's (null: it is): it must be at the desk's own address for the Safe
 * (made by Zodiac's factory from the mastercopy with the desk's set-up), and still owned by the Safe, acting for it.
 */
async function rolesProblem(client: PublicClient, chain: ChainKey, safe: Address, module: string): Promise<string | null> {
  if (!chainOf(chain).roles) return `a module is enabled (${module}) where the desk sets no role`;
  const own = rolesAddressFor(chain, safe);
  if (!sameAddress(module, own)) return `a module is enabled (${module}) that is not the desk's own role module (${own})`;
  const read = (functionName: 'owner' | 'avatar' | 'target') => client.readContract({ address: getAddress(own), abi: ROLES_ABI, functionName });
  const [owner, avatar, target] = await Promise.all([read('owner'), read('avatar'), read('target')]);
  if (!sameAddress(owner, safe) || !sameAddress(avatar, safe) || !sameAddress(target, safe)) return `the role module's owner, avatar and target are ${owner}, ${avatar} and ${target}, not the Safe`;
  return null;
}

/** A daily limit of the role, as it stands now: what is left to use today, and what it refills to each day. */
export interface RoleAllowance { key: Hex; left: bigint; perDay: bigint; period: number }

/**
 * A limit's balance now: Zodiac's own accrual (AllowanceTracker._accruedAllowance), so the figure is what a call made now
 * would be checked against. A key never set reads as all zeros: nothing allowed.
 */
export async function readAllowance(client: PublicClient, roles: Address, key: Hex, nowSec: number): Promise<RoleAllowance> {
  const [refill, maxRefill, period, balance, timestamp] = await client.readContract({ address: getAddress(roles), abi: ROLES_ABI, functionName: 'allowances', args: [key] });
  let left = balance;
  if (period > 0n && BigInt(nowSec) >= timestamp + period && balance < maxRefill) {
    const n = (BigInt(nowSec) - timestamp) / period, grown = balance + refill * n;
    left = grown < maxRefill ? grown : maxRefill;
  }
  return { key, left, perDay: refill, period: Number(period) };
}

/** Why the Safe's enabled modules are not the desk's (null: none, or only the desk's own role module, as it was made). */
export async function modulesProblem(clients: Clients, chain: ChainKey, safe: Address, modules: readonly string[]): Promise<string | null> {
  for (const m of modules) {
    const why = await rolesProblem(clients(chain), chain, safe, m);
    if (why) return why;
  }
  return null;
}
