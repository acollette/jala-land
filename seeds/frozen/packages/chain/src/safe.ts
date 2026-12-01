/**
 * The desk's Safe, as read on-chain (step 8): who owns it, how many of them must sign, and the modules it has enabled.
 * Its holdings count as the desk's only while the Ledger's address is its one owner, at a threshold of 1
 * (docs/decisions.md, "Automatic re-centring with a Safe"): `safeProblem` says why not otherwise. Also where the factory
 * puts the desk's own Safe for a wallet (`safeAddressFor`, `deskSafeOf`), what the front creates and the check expects.
 */
import { concat, encodeFunctionData, getAddress, getContractAddress, keccak256, pad, parseAbi, toHex, zeroAddress, type Hex, type PublicClient } from 'viem';
import { CHAINS, CHAIN_KEYS, chainOf, lower, sameAddress, type Address, type ChainKey, type Desk, type SafeContracts } from '@mm/registry';
import type { Clients } from './clients.js';
import { MODULES_SENTINEL, modulesProblem } from './roles.js';

/** Safe 1.4.1's own functions the desk reads (a hand-written subset). */
export const SAFE_ABI = parseAbi([
  'function VERSION() view returns (string)',
  'function getOwners() view returns (address[])',
  'function getThreshold() view returns (uint256)',
  'function nonce() view returns (uint256)',
  'function getModulesPaginated(address start, uint256 pageSize) view returns (address[] array, address next)',
  'function setup(address[] _owners, uint256 _threshold, address to, bytes data, address fallbackHandler, address paymentToken, uint256 payment, address paymentReceiver)',
  'function execTransaction(address to, uint256 value, bytes data, uint8 operation, uint256 safeTxGas, uint256 baseGas, uint256 gasPrice, address gasToken, address refundReceiver, bytes signatures) payable returns (bool success)',
]);

/** Safe 1.4.1's proxy factory: a new Safe is a proxy of the singleton, set up in the same call. */
export const SAFE_FACTORY_ABI = parseAbi([
  'function createProxyWithNonce(address _singleton, bytes initializer, uint256 saltNonce) returns (address proxy)',
  'function proxyCreationCode() pure returns (bytes)',
  'event ProxyCreation(address indexed proxy, address singleton)',
]);

export interface SafeRead { address: Address; version: string; owners: Address[]; threshold: number; nonce: bigint; modules: Address[] }

export async function readSafe(client: PublicClient, address: string, blockNumber?: bigint): Promise<SafeRead> {
  const a = getAddress(address), at = blockNumber === undefined ? {} : { blockNumber };
  const [version, owners, threshold, nonce, [modules]] = await Promise.all([
    client.readContract({ address: a, abi: SAFE_ABI, functionName: 'VERSION', ...at }),
    client.readContract({ address: a, abi: SAFE_ABI, functionName: 'getOwners', ...at }),
    client.readContract({ address: a, abi: SAFE_ABI, functionName: 'getThreshold', ...at }),
    client.readContract({ address: a, abi: SAFE_ABI, functionName: 'nonce', ...at }),
    client.readContract({ address: a, abi: SAFE_ABI, functionName: 'getModulesPaginated', args: [MODULES_SENTINEL, 10n], ...at }),
  ]);
  const low = (x: string): Address => x.toLowerCase() as Address;
  return { address: low(a), version, owners: owners.map(low), threshold: Number(threshold), nonce, modules: modules.map(low) };
}

/**
 * Why the Safe's holdings must not count as the desk's (null: they do). It must be the desk's own Safe for the wallet
 * (`expected`: the factory's address for the desk's set-up: no module, no guard, Safe's own singleton and handler), so a
 * Safe someone else made with the wallet as owner and a module of theirs is refused; and its one owner the wallet, at a
 * threshold of 1. Its modules are checked on-chain apart (roles.ts modulesProblem: the desk's own role module alone).
 */
export function safeProblem(s: Pick<SafeRead, 'address' | 'owners' | 'threshold'>, wallet: string, expected: string): string | null {
  if (!sameAddress(s.address, expected)) return `it is not the desk's own Safe for the wallet, which is at ${expected}`;
  if (s.owners.length !== 1 || !sameAddress(s.owners[0]!, wallet)) return `its owners are ${s.owners.join(', ') || 'none'}, not the desk wallet ${wallet} alone`;
  if (s.threshold !== 1) return `its threshold is ${s.threshold}, not 1`;
  return null;
}

/** Reads the Safe on `chain` and checks it: throws, with the reason, when it is not the desk's (not its own Safe, not created, another owner, threshold, or a module other than the desk's role). */
export async function checkSafe(clients: Clients, chain: ChainKey, safe: string, wallet: string): Promise<SafeRead> {
  const [own, read] = await Promise.all([
    deskSafeOf(clients, chain, lower(wallet)),
    readSafe(clients(chain), safe).catch((e: unknown) => { throw new Error(`the Safe ${safe} could not be read (is it created on ${CHAINS[chain].name}?): ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`); }),
  ]);
  const why = safeProblem(read, wallet, own.address) ?? await modulesProblem(clients, chain, read.address, read.modules);
  if (why) throw new Error(`the Safe ${safe} is not the desk's: ${why}`);
  return read;
}

/**
 * The desk's Safe checked on every chain that keeps one (a chain's `safe` fact): throws, with the reason, at the first
 * where it is not the desk's. A chain where it is not created yet passes: it holds nothing there that anyone can move,
 * and only the desk's own set-up (the wallet its one owner, no module) can ever be created at its address.
 */
export async function checkDeskSafe(clients: Clients, desk: Desk): Promise<void> {
  if (!desk.safe) return;
  for (const k of CHAIN_KEYS) {
    if (!chainOf(k).safe) continue;
    const own = await deskSafeOf(clients, k, desk.wallet);
    if (sameAddress(own.address, desk.safe) && !own.created) continue;
    await checkSafe(clients, k, desk.safe, desk.wallet).catch((e: unknown) => { throw new Error(`${CHAINS[k].name}: ${e instanceof Error ? e.message : String(e)}`); });
  }
}

// ---- the desk's own Safe for a wallet: where the factory puts it ---------------------------------------------------

/** Each owner's one Safe: the factory's salt nonce the desk always uses, so the same owner always finds the same address. */
export const SAFE_SALT_NONCE = 0n;

export const safeContracts = (chain: ChainKey): SafeContracts => {
  const c = chainOf(chain).safe;
  if (!c) throw new Error(`the desk keeps no Safe on ${chainOf(chain).name}`);
  return c;
};

/** The Safe's set-up call: `owner` its one owner at a threshold of 1, Safe's own fallback handler (so it can take a position NFT), no module, no payment. */
export const safeInitializer = (chain: ChainKey, owner: Address): Hex =>
  encodeFunctionData({ abi: SAFE_ABI, functionName: 'setup', args: [[getAddress(owner)], 1n, zeroAddress, '0x', getAddress(safeContracts(chain).fallbackHandler), zeroAddress, 0n, zeroAddress] });

/**
 * Where the desk's Safe for `owner` is on `chain`, created or not: the factory's CREATE2 address for this set-up and salt.
 * `creationCode` is the factory's proxyCreationCode() (read on-chain by the caller).
 */
export function safeAddressFor(chain: ChainKey, owner: Address, creationCode: Hex): Address {
  const c = safeContracts(chain);
  const salt = keccak256(concat([keccak256(safeInitializer(chain, owner)), pad(toHex(SAFE_SALT_NONCE), { size: 32 })]));
  return lower(getContractAddress({ opcode: 'CREATE2', from: getAddress(c.proxyFactory), salt, bytecode: concat([creationCode, pad(getAddress(c.singletonL2), { size: 32 })]) }));
}

/** Where the desk's Safe for `owner` is on `chain` (created or not), and whether it has been created: its address is the same before and after. */
export async function deskSafeOf(clients: Clients, chain: ChainKey, owner: Address): Promise<{ address: Address; created: boolean }> {
  const client = clients(chain), code = await client.readContract({ address: getAddress(safeContracts(chain).proxyFactory), abi: SAFE_FACTORY_ABI, functionName: 'proxyCreationCode' });
  const address = safeAddressFor(chain, owner, code), deployed = await client.getCode({ address });
  return { address, created: !!deployed && deployed !== '0x' };
}

