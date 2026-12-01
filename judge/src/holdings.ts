/**
 * A wallet's value from what was read of it. Each thing held is a piece (a token in the wallet, a range position, a
 * supply or a debt) made of amounts of tokens, each token named by a key: `<chain>:<asset>` for an asset of the
 * registry, `<chain>:native` for the gas coin, `<chain>:<address>` for a token the registry does not know (never
 * priced). A piece whose token has no price makes the value unknown and says why: never a smaller number. Pure.
 */

export interface Part { key: string; units: number }
export interface Piece { chain: string; protocol: string; what: string; parts: Part[]; amount: number | null }
/** As judge.json shows a position (land/README.md). */
export interface PositionRow { chain: string; protocol: string; what: string; amount: number | null; usd: number | null }

export const keyOf = (chain: string, asset: string): string => `${chain}:${asset}`;
export const nativeKey = (chain: string): string => `${chain}:native`;

/** The value, the positions, and every token's amount summed over the pieces (a debt counts against its token). `why`: why a key has no price, when known. */
export function assemble(pieces: readonly Piece[], px: Readonly<Record<string, number>>, why: (key: string) => string | undefined = () => undefined): { value: number | null; positions: PositionRow[]; units: Record<string, number>; problems: string[] } {
  const units: Record<string, number> = {}, problems: string[] = [];
  const positions = pieces.map((p): PositionRow => {
    let usd: number | null = 0;
    for (const { key, units: u } of p.parts) {
      units[key] = (units[key] ?? 0) + u;
      const price = px[key];
      if (price === undefined) { const w = why(key); problems.push(`${p.what} on ${p.chain}: no price for ${key.slice(p.chain.length + 1)}${w ? `: ${w}` : ''}`); usd = null; }
      else if (usd !== null) usd += u * price;
    }
    return { chain: p.chain, protocol: p.protocol, what: p.what, amount: p.amount, usd };
  });
  return { value: problems.length ? null : positions.reduce((s, p) => s + p.usd!, 0), positions, units, problems };
}
