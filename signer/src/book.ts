/**
 * A team's book of allowed contracts (owner 2026-11-30: a new contract is proposed by the team with its reasons, shown
 * in the recap, and usable after 24 hours unless the owner refuses it). Pure: the book is a value, and the time is
 * handed in. The signer keeps one book per team in a file only it can write.
 */
import { getAddress, type Address } from 'viem';

export const BOOK_RULES = {
  /** How long a proposed contract waits before the signer accepts it. */
  waitSec: 24 * 3600,
  /** A reason shorter than this says nothing the owner could judge. */
  minReasonLength: 20,
} as const;

export interface Entry {
  chainId: number;
  address: Address;
  /** What it is, in the team's words ("Aave v3 pool"). */
  label: string;
  /** Why the team wants it; shown to the owner. Empty for what the owner put there himself. */
  reason: string;
  /** Who entered it. The owner's entries are usable at once. */
  by: 'owner' | 'team';
  proposedAt: number;
  /** Set when the owner said no. A refused contract stays in the book so that it is not proposed again and again. */
  refusedAt?: number;
}

export interface Book { entries: Entry[] }

export type EntryState = 'allowed' | 'waiting' | 'refused';

const same = (e: Entry, chainId: number, address: Address) => e.chainId === chainId && e.address.toLowerCase() === address.toLowerCase();

export function find(book: Book, chainId: number, address: Address): Entry | undefined {
  return book.entries.find((e) => same(e, chainId, address));
}

export function stateOf(e: Entry, nowSec: number): EntryState {
  if (e.refusedAt !== undefined) return 'refused';
  if (e.by === 'owner') return 'allowed';
  return nowSec >= e.proposedAt + BOOK_RULES.waitSec ? 'allowed' : 'waiting';
}

export function allowed(book: Book, chainId: number, address: Address, nowSec: number): boolean {
  const e = find(book, chainId, address);
  return e !== undefined && stateOf(e, nowSec) === 'allowed';
}

/** The team proposes a contract. A contract already in the book keeps its first date: proposing again buys no time. */
export function propose(book: Book, p: { chainId: number; address: Address; label: string; reason: string }, nowSec: number): Book {
  if (p.reason.trim().length < BOOK_RULES.minReasonLength) throw new Error('a proposal needs its reason, in a sentence');
  if (find(book, p.chainId, p.address)) return book;
  const entry: Entry = { chainId: p.chainId, address: getAddress(p.address), label: p.label.trim(), reason: p.reason.trim(), by: 'team', proposedAt: nowSec };
  return { entries: [...book.entries, entry] };
}

/** The owner puts a contract in the book himself, or says yes to a waiting one: usable at once, and a refusal is lifted. */
export function accept(book: Book, p: { chainId: number; address: Address; label: string }, nowSec: number): Book {
  const old = find(book, p.chainId, p.address);
  const entry: Entry = { chainId: p.chainId, address: getAddress(p.address), label: old?.label || p.label.trim(), reason: old?.reason ?? '', by: 'owner', proposedAt: old?.proposedAt ?? nowSec };
  return { entries: [...book.entries.filter((e) => !same(e, p.chainId, p.address)), entry] };
}

/** The owner says no, to a waiting contract or to one already allowed. */
export function refuseEntry(book: Book, chainId: number, address: Address, nowSec: number): Book {
  if (!find(book, chainId, address)) throw new Error('not in the book');
  return { entries: book.entries.map((e) => (same(e, chainId, address) ? { ...e, refusedAt: nowSec } : e)) };
}

/** What the owner has not yet seen pass: the team's proposals still waiting, soonest first. */
export function waiting(book: Book, nowSec: number): (Entry & { usableAt: number })[] {
  return book.entries
    .filter((e) => stateOf(e, nowSec) === 'waiting')
    .map((e) => ({ ...e, usableAt: e.proposedAt + BOOK_RULES.waitSec }))
    .sort((a, b) => a.usableAt - b.usableAt);
}
