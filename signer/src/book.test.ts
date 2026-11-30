import type { Address } from 'viem';
import { describe, expect, it } from 'vitest';
import { accept, allowed, BOOK_RULES, propose, refuseEntry, stateOf, waiting, type Book } from './book.js';

const A: Address = '0x3333333333333333333333333333333333333333';
const B: Address = '0x4444444444444444444444444444444444444444';
const BASE = 8453;
const T0 = 1_800_000_000;
const DAY = BOOK_RULES.waitSec;
const REASON = 'Its USDC market pays more than Aave at our size.';
const empty: Book = { entries: [] };

describe('the book of allowed contracts', () => {
  it('makes a proposed contract wait a day', () => {
    const book = propose(empty, { chainId: BASE, address: A, label: 'Morpho', reason: REASON }, T0);
    expect(allowed(book, BASE, A, T0)).toBe(false);
    expect(allowed(book, BASE, A, T0 + DAY - 1)).toBe(false);
    expect(allowed(book, BASE, A, T0 + DAY)).toBe(true);
    expect(waiting(book, T0).map((e) => e.usableAt)).toEqual([T0 + DAY]);
    expect(waiting(book, T0 + DAY)).toEqual([]);
  });

  it('allows it on its own chain only', () => {
    const book = propose(empty, { chainId: BASE, address: A, label: 'Morpho', reason: REASON }, T0);
    expect(allowed(book, 1, A, T0 + DAY)).toBe(false);
  });

  it('refuses a proposal without a reason', () => {
    expect(() => propose(empty, { chainId: BASE, address: A, label: 'x', reason: 'because' }, T0)).toThrow(/reason/);
  });

  it('buys no time by proposing again', () => {
    const once = propose(empty, { chainId: BASE, address: A, label: 'Morpho', reason: REASON }, T0);
    const twice = propose(once, { chainId: BASE, address: A, label: 'Morpho', reason: REASON }, T0 + 100);
    expect(twice).toBe(once);
  });

  it('keeps a refused contract refused, also when it is proposed again', () => {
    let book = propose(empty, { chainId: BASE, address: A, label: 'Morpho', reason: REASON }, T0);
    book = refuseEntry(book, BASE, A, T0 + 10);
    book = propose(book, { chainId: BASE, address: A, label: 'Morpho', reason: REASON }, T0 + 20);
    expect(allowed(book, BASE, A, T0 + 10 * DAY)).toBe(false);
    expect(stateOf(book.entries[0]!, T0 + 10 * DAY)).toBe('refused');
  });

  it('lets the owner allow at once, lift a refusal, and take back what was allowed', () => {
    let book = accept(empty, { chainId: BASE, address: A, label: 'Aave v3 pool' }, T0);
    expect(allowed(book, BASE, A, T0)).toBe(true);
    book = refuseEntry(book, BASE, A, T0 + 5);
    expect(allowed(book, BASE, A, T0 + 5)).toBe(false);
    book = accept(book, { chainId: BASE, address: A, label: '' }, T0 + 6);
    expect(allowed(book, BASE, A, T0 + 6)).toBe(true);
    expect(book.entries).toHaveLength(1);
    expect(book.entries[0]!.label).toBe('Aave v3 pool');
  });

  it('lets the owner say yes to a waiting proposal before its day is over', () => {
    let book = propose(empty, { chainId: BASE, address: B, label: 'Pendle router', reason: REASON }, T0);
    book = accept(book, { chainId: BASE, address: B, label: '' }, T0 + 60);
    expect(allowed(book, BASE, B, T0 + 60)).toBe(true);
    expect(book.entries[0]!.reason).toBe(REASON);
  });
});
