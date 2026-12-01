/**
 * Which legs of a pool the desk hedges. The rule (docs/00-plan.md §6): 'auto' hedges a pool when it has a volatile leg and
 * every volatile leg has a hedge market; 'on' hedges every leg that has one; 'off' hedges nothing. Dollar and other
 * stablecoins are never hedged.
 */
import { assetOf } from './assets.js';

export type HedgeSetting = 'auto' | 'on' | 'off';
/** A hedged leg: the asset, its venue and market, and (a proxy hedge only) the units of the market one token is hedged by. */
export interface HedgeLeg { asset: string; venue: string; market: string; unitsPerToken?: number }

export function hedgeLegs(assetKeys: readonly (string | null)[], setting: HedgeSetting): HedgeLeg[] {
  if (setting === 'off') return [];
  const assets = assetKeys.map((k) => (k ? assetOf(k) : undefined));
  const volatile = assets.filter((a) => !a || a.class === 'volatile'); // an unknown token counts as volatile
  if (setting === 'auto' && (volatile.length === 0 || volatile.some((a) => !a?.hedge))) return [];
  return volatile.flatMap((a) => (a?.hedge ? [{ asset: a.key, venue: a.hedge.venue, market: a.hedge.market, ...(a.hedge.unitsPerToken === undefined ? {} : { unitsPerToken: a.hedge.unitsPerToken }) }] : []));
}

/** A pool of stablecoins only (nothing to hedge, valued near par). */
export const isStablePair = (assetKeys: readonly (string | null)[]): boolean => assetKeys.every((k) => { const a = k ? assetOf(k) : undefined; return !!a && a.class !== 'volatile'; });
