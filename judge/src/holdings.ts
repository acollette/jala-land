/**
 * A wallet's value from what was read of it. Each thing held is a piece (a token in the wallet, a range position, a
 * supply or a debt) made of amounts of tokens, each token named by a key: `<chain>:<asset>` for an asset of the
 * registry, `<chain>:native` for the gas coin, `<chain>:<address>` for a token the registry does not know (which only
 * Zerion prices). A piece Zerion saw (gaps.ts), or one priced with a price only Zerion gave, is marked as Zerion's. A
 * piece whose token has no price at all makes the value unknown and says why: never a smaller number. Pure.
 */

export interface Part { key: string; units: number }
export interface Piece {
  chain: string; protocol: string; what: string; parts: Part[]; amount: number | null;
  /** Seen by Zerion, not read by the judge (gaps.ts). */
  zerion?: true;
}
/** As judge.json shows a position (land/README.md). */
export interface PositionRow { chain: string; protocol: string; what: string; amount: number | null; usd: number | null; source: 'judge' | 'zerion' }

export const keyOf = (chain: string, asset: string): string => `${chain}:${asset}`;
export const nativeKey = (chain: string): string => `${chain}:native`;
export const isAddressKey = (key: string): boolean => /:0x[0-9a-f]{40}$/.test(key);

/**
 * The value, the positions, every token's amount summed over the pieces (a debt counts against its token), and the
 * keys whose figure is Zerion's. `px`: the judge's prices; `fallback`: Zerion's, used only where the judge has none.
 * `why`: why a key has no price, when known.
 */
export function assemble(pieces: readonly Piece[], px: Readonly<Record<string, number>>, why: (key: string) => string | undefined = () => undefined, fallback: Readonly<Record<string, number>> = {}): { value: number | null; positions: PositionRow[]; units: Record<string, number>; zerion: string[]; problems: string[] } {
  const units: Record<string, number> = {}, zerion = new Set<string>(), problems: string[] = [];
  const positions = pieces.map((p): PositionRow => {
    let usd: number | null = 0, source: PositionRow['source'] = p.zerion ? 'zerion' : 'judge';
    for (const { key, units: u } of p.parts) {
      units[key] = (units[key] ?? 0) + u;
      const price = px[key] ?? fallback[key];
      if (p.zerion || (px[key] === undefined && price !== undefined)) { zerion.add(key); source = 'zerion'; }
      if (price === undefined) { const w = why(key); problems.push(`${p.what} on ${p.chain}: no price for ${key.slice(p.chain.length + 1)}${w ? `: ${w}` : ''}`); usd = null; }
      else if (usd !== null) usd += u * price;
    }
    return { chain: p.chain, protocol: p.protocol, what: p.what, amount: p.amount, usd, source };
  });
  return { value: problems.length ? null : positions.reduce((s, p) => s + p.usd!, 0), positions, units, zerion: [...zerion].sort(), problems };
}
