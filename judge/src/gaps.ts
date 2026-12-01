/**
 * What Zerion adds to a reading, for what the judge cannot value itself (coverage.ts). From Zerion's list of a
 * wallet's positions (zerion.ts) it takes:
 *   - the pieces outside the judge's coverage, each as its token (a loan against it): a token the registry does not
 *     know, a position in a protocol the judge does not read, anything on a land chain the judge does not read;
 *   - a price for every token Zerion prices, which holdings.ts uses only where the judge has none.
 * Zerion's entries for what the judge reads itself are left out, so nothing is counted twice; anything else it lists
 * on a land chain is counted, so nothing it sees is missing. Pure.
 */
import { judgeReads, tokenKey } from './coverage.js';
import type { Piece } from './holdings.js';

/** One of Zerion's positions, the fields the judge reads (developers.zerion.io, "wallet positions"). */
export interface Entry {
  chain: string;
  /** `wallet`, `deposit`, `loan`, `staked`, `locked`, `reward`, … */
  type: string;
  /** Zerion's dapp id, or null. */
  dapp: string | null;
  symbol: string;
  /** The token's address on `chain`; null for the gas coin. */
  address: string | null;
  quantity: number;
  /** Dollars per whole token, or null when Zerion has no value for it. */
  price: number | null;
}

export interface Fill { pieces: Piece[]; px: Record<string, number> }

const rec = (x: unknown): Record<string, unknown> | undefined => (typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : undefined);
const id = (relation: unknown): unknown => rec(rec(relation)?.['data'])?.['id'];

/** Zerion's answer, read strictly: one entry not as expected makes the whole answer unusable, never a smaller one. */
export function parsePositions(json: unknown): Entry[] {
  const data = rec(json)?.['data'];
  if (!Array.isArray(data)) throw new Error('Zerion\'s answer has no list of positions');
  return data.map((x, i): Entry => {
    const a = rec(rec(x)?.['attributes']), r = rec(rec(x)?.['relationships']), f = rec(a?.['fungible_info']);
    const chain = id(r?.['chain']), dapp = id(r?.['dapp']), type = a?.['position_type'], quantity = rec(a?.['quantity'])?.['float'];
    const value = a?.['value'] ?? null, price = a?.['price'], symbol = f?.['symbol'];
    const impl = Array.isArray(f?.['implementations']) ? f['implementations'].map(rec).find((m) => m?.['chain_id'] === chain) : undefined;
    const address = impl?.['address'];
    if (typeof chain !== 'string' || typeof symbol !== 'string' || typeof quantity !== 'number' || !Number.isFinite(quantity)
      || !(address === null || typeof address === 'string') || !(value === null || typeof value === 'number')) throw new Error(`Zerion's position ${i} is not as expected`);
    return {
      chain, type: typeof type === 'string' ? type : 'position', dapp: typeof dapp === 'string' ? dapp : null, symbol, address, quantity,
      // A null value is Zerion's "no price"; its price field is per whole token, else the value per token.
      price: value === null ? null : typeof price === 'number' ? price : quantity !== 0 ? Math.abs(value / quantity) : null,
    };
  });
}

/** Zerion's pieces and prices for one wallet: `served`, the chains the judge reads this hour; `land`, the land's chains. */
export function fillGaps(entries: readonly Entry[], served: readonly string[], land: readonly string[]): Fill {
  const pieces: Piece[] = [], px: Record<string, number> = {};
  for (const e of entries) {
    if (!land.includes(e.chain)) continue;
    const key = tokenKey(e.chain, e.address), protocol = e.type === 'wallet' ? 'wallet' : e.dapp ?? 'other';
    if (e.price !== null) px[key] ??= e.price;
    if (judgeReads(served, e.chain, protocol, key)) continue;
    // Zerion's sign for a loan is not documented: a loan always counts against its token.
    const units = e.type === 'loan' ? -Math.abs(e.quantity) : Math.abs(e.quantity);
    if (units !== 0) pieces.push({ chain: e.chain, protocol, what: protocol === 'wallet' ? e.symbol : `${e.symbol} ${e.type}`, amount: units, parts: [{ key, units }], zerion: true });
  }
  return { pieces, px };
}
