/**
 * The rules a team's call must pass before the signer signs it (docs/00-plan.md §3, the signer). Pure: what is allowed
 * is handed in, nothing here reads a chain or a file.
 *
 * Two looks at every call. Before simulation (`checkCall`): who is called, and who a standard token call approves or
 * pays. After simulation (`checkTrace`): where the wallet's money really went. The second is what catches a recipient
 * hidden in the arguments of an allowed contract, which no decoding of ours could know for every protocol.
 */
import { decodeFunctionData, getAddress, isAddressEqual, parseAbi, zeroAddress, type Address, type Hex } from 'viem';

export interface Call { chainId: number; to: Address; data: Hex; value: bigint }

/** Who a team may deal with: its allowed contracts (book.ts), itself, and the owner (a team may always pay him back). */
export interface Party {
  self: Address;
  owner: Address;
  allowed(chainId: number, address: Address): boolean;
}

export type Verdict = { ok: true } | { ok: false; reason: string };

const ok: Verdict = { ok: true };
const refuse = (reason: string): Verdict => ({ ok: false, reason });

/**
 * The calls every token answers the same way. For these the question is who is approved or paid, not which token is
 * called: a call to a token the team does not hold moves nothing, and a new token needs no day's wait.
 */
const TOKEN_CALLS = parseAbi([
  'function approve(address spender, uint256 amount)',
  'function increaseAllowance(address spender, uint256 added)',
  'function setApprovalForAll(address operator, bool approved)',
  'function transfer(address to, uint256 amount)',
  'function transferFrom(address from, address to, uint256 amountOrId)',
  'function safeTransferFrom(address from, address to, uint256 id)',
  'function safeTransferFrom(address from, address to, uint256 id, bytes data)',
]);

/** Permit2's own approval: the contract is called like any other (it must be allowed), and its spender is checked too. */
const PERMIT2_CALLS = parseAbi(['function approve(address token, address spender, uint160 amount, uint48 expiration)']);

const SPENDER_CALLS = new Set(['approve', 'increaseAllowance', 'setApprovalForAll']);

function decoded(abi: typeof TOKEN_CALLS | typeof PERMIT2_CALLS, data: Hex): { name: string; args: readonly unknown[] } | null {
  try {
    const d = decodeFunctionData({ abi, data });
    return { name: d.functionName, args: d.args ?? [] };
  } catch {
    return null;
  }
}

function known(p: Party, chainId: number, a: Address): boolean {
  return isAddressEqual(a, p.self) || isAddressEqual(a, p.owner) || p.allowed(chainId, a);
}

/** The first look: refused here, a call is not even simulated. */
export function checkCall(call: Call, p: Party): Verdict {
  const to = getAddress(call.to);

  // Plain value with no call: money leaving, to a known party only.
  if (call.data === '0x') {
    if (call.value === 0n) return refuse('an empty call');
    return known(p, call.chainId, to) ? ok : refuse(`value sent to ${to}, which is not allowed`);
  }

  const token = decoded(TOKEN_CALLS, call.data);
  if (token) {
    // A token is never paid in value, whatever it says it is.
    if (call.value !== 0n) return refuse('value sent with a token call');
    if (SPENDER_CALLS.has(token.name)) {
      const spender = token.args[0] as Address;
      // An approval may only go to a contract on the list; neither the team's own address nor the owner's spends.
      return p.allowed(call.chainId, spender) ? ok : refuse(`${token.name} for ${spender}, which is not allowed`);
    }
    const recipient = (token.name === 'transfer' ? token.args[0] : token.args[1]) as Address;
    return known(p, call.chainId, recipient) ? ok : refuse(`${token.name} to ${recipient}, which is not allowed`);
  }

  if (!p.allowed(call.chainId, to)) return refuse(`${to} is not allowed`);

  const permit2 = decoded(PERMIT2_CALLS, call.data);
  if (permit2) {
    const spender = permit2.args[1] as Address;
    if (!p.allowed(call.chainId, spender)) return refuse(`Permit2 approval for ${spender}, which is not allowed`);
  }
  return ok;
}

/** One movement of value seen in the simulation: a token's Transfer, or native value passed in a call. */
export interface Movement { from: Address; to: Address }

/**
 * The second look, on the simulated call. `wallets` are the recipients that have no code: a person's address.
 *
 * - What leaves the team's wallet goes to a known party.
 * - Nobody's wallet is paid by a team's transaction, at any depth, but the team's own and the owner's. An allowed
 *   contract told to pay a stranger (a swap's `recipient`, a withdrawal's `to`) is caught here.
 * - A burn pays nobody: a Transfer to the zero address is how a token is destroyed (Aave burns the wallet's aTokens on
 *   every withdrawal, a pool burns its shares), and no one holds that address's key. Asking for it by name stays
 *   refused in `checkCall`.
 */
export function checkTrace(chainId: number, movements: readonly Movement[], wallets: readonly Address[], p: Party): Verdict {
  const paid = movements.filter((m) => !burn(m));
  for (const m of paid) {
    if (isAddressEqual(m.from, p.self) && !known(p, chainId, m.to)) return refuse(`the wallet would pay ${getAddress(m.to)}, which is not allowed`);
  }
  for (const w of wallets) {
    if (isAddressEqual(w, p.self) || isAddressEqual(w, p.owner)) continue;
    if (paid.some((m) => isAddressEqual(m.to, w))) return refuse(`the call would pay the wallet ${getAddress(w)}, which is neither the team's nor the owner's`);
  }
  return ok;
}

const burn = (m: Movement) => isAddressEqual(m.to, zeroAddress);

/** The recipients of a simulation that are not already known: the ones whose code the signer must look at. */
export function strangers(chainId: number, movements: readonly Movement[], p: Party): Address[] {
  const seen = new Map<string, Address>();
  for (const m of movements) if (!burn(m) && !known(p, chainId, m.to)) seen.set(m.to.toLowerCase(), getAddress(m.to));
  return [...seen.values()];
}
