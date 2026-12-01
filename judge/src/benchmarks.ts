/**
 * The benchmarks, one rule per kind (facts.json `teams[].benchmark` names the kind; no rule knows a team). A kind says
 * its growth between two readings of the wallet; a kind that needs a figure of the market read with each reading (a
 * mark) says which. Pure.
 */

/** What the judge kept of one reading of a wallet. */
export interface Point {
  at: number;
  value: number | null;
  /** Each token's amount, wallet and positions together, by the keys of holdings.ts. */
  units: Record<string, number>;
  /** Each token's price per whole token at that reading. */
  px: Record<string, number>;
  /** The mark of the team's benchmark kind at that reading, or null. */
  mark: number | null;
  /** The keys whose figure was Zerion's at that reading (holdings.ts); absent from readings kept before Zerion. */
  zerion?: string[];
}

/** A figure of the market read with each reading: Aave v3's normalized income of one reserve. */
export interface Mark { protocol: 'aave-v3'; chain: string; asset: string }

export interface Kind { name: string; mark?: Mark; growth(start: Point, end: Point): number | null }

export const KINDS: Readonly<Record<string, Kind>> = {
  // What the wallet held at the start, every position as its tokens then, left alone and valued at the end's prices.
  // Zerion prices only what is held: a token whose figure was Zerion's at the start and that is gone from its answer
  // at the end is carried at its start price.
  'hold-start-of-day': {
    name: 'holding what the wallet held at the start of the day',
    growth(start, end) {
      let then = 0, now = 0;
      for (const [key, units] of Object.entries(start.units)) {
        if (units === 0) continue;
        const a = start.px[key], b = end.px[key] ?? (start.zerion?.includes(key) ? a : undefined);
        if (a === undefined || b === undefined) return null;
        then += units * a;
        now += units * b;
      }
      return then > 0 ? now / then - 1 : null;
    },
  },
  // A dollar supplied to the reserve grows as its normalized income does.
  'aave-v3-usdc-base': {
    name: 'a dollar supplied to Aave v3 USDC on Base',
    mark: { protocol: 'aave-v3', chain: 'base', asset: 'USDC' },
    growth: (start, end) => (start.mark !== null && end.mark !== null && start.mark > 0 ? end.mark / start.mark - 1 : null),
  },
};

export const kindOf = (kind: string): Kind | null => KINDS[kind] ?? null;
