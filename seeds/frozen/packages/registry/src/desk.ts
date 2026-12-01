/**
 * The desk's accounts (step 8, owner 2026-11-20): the Ledger's own address, and the Safe it owns on the chains that keep
 * one (a chain's `safe` fact). They are read as one desk: a position or a token either holds is the desk's, and a move
 * between them is neither a flow nor a result. The record stays keyed by the Ledger's address (`wallet`).
 */
import { chainOf, type ChainKey } from './chains.js';
import { lower, sameAddress, type Address } from './types.js';

export interface Desk {
  /** The Ledger's address: it signs every transaction, and the record is kept under it. */
  wallet: Address;
  /** The Safe the Ledger owns (MM_SAFE), or null before there is one. */
  safe: Address | null;
}

/** The desk of a wallet and, when there is one, its Safe (addresses in lower case). */
export const deskOf = (wallet: string, safe?: string | null): Desk => ({ wallet: lower(wallet), safe: safe ? lower(safe) : null });

/** The desk's accounts that may hold something on `chain`: the Ledger's address, then the Safe where the chain keeps one. */
export const holdersOn = (d: Desk, chain: ChainKey): Address[] => (d.safe && chainOf(chain).safe ? [d.wallet, d.safe] : [d.wallet]);

/** Is `address` one of the desk's accounts on `chain`? */
export const isDeskOn = (d: Desk, chain: ChainKey, address: string): boolean => holdersOn(d, chain).some((h) => sameAddress(h, address));

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

/**
 * The desk as a service's environment names it: <PREFIX>_WALLET (required for a desk), <PREFIX>_SAFE (optional); the
 * pool desk's are MM_…, the lending desk's LEND_…. Null with the reason when the wallet is not an address, or the Safe
 * is set to something else than an address other than the wallet's.
 */
export function deskFromEnv(env: Record<string, string | undefined>, prefix = 'MM'): { desk: Desk | null; problem: string | null } {
  const W = `${prefix}_WALLET`, S = `${prefix}_SAFE`, wallet = env[W]?.trim() ?? '', safe = env[S]?.trim() ?? '';
  if (!wallet) return { desk: null, problem: safe ? `${S} is set but ${W} is not: a Safe is read only with the wallet that owns it` : null };
  if (!ADDRESS.test(wallet)) return { desk: null, problem: `${W}="${wallet}" is not an address` };
  if (!safe) return { desk: deskOf(wallet), problem: null };
  if (!ADDRESS.test(safe)) return { desk: null, problem: `${S}="${safe}" is not an address` };
  if (sameAddress(safe, wallet)) return { desk: null, problem: `${S} is the wallet's own address: the Safe is another account` };
  return { desk: deskOf(wallet, safe), problem: null };
}
