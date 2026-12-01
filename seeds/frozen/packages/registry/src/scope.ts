/**
 * THE PERIMETER'S RULE: the one place that says which pools the desk takes (owner 2026-11-16, docs/decisions.md "Aero and
 * the perimeter"). A pool is in scope when
 *
 *   1. both its tokens are registry assets (the owner's list of assets is the registry);
 *   2. it is not a `major` asset (ETH, BTC) against a dollar (class `usd`), on every protocol;
 *   3. every volatile leg has a hedge market (two volatile legs: two shorts).
 *
 * It reads the assets' facts (class, `major`, `hedge`), never a name (CLAUDE.md rule 8). It sits in the registry because
 * it is a statement about the registry's assets alone, read by every place a pool enters the perimeter (the CLI, the
 * API, and a protocol's pool discovery) without any of them depending on another.
 */
import { assetOf, type Asset } from './assets.js';

/** A pool's token as the rule reads it: its symbol (for the reason) and its registry asset, if any. */
export interface ScopeLeg { symbol: string; asset: Asset | undefined }

/** Why a pool of these two legs is outside the desk's scope, in words; null when it is in. */
export function outOfScope(legs: readonly [ScopeLeg, ScopeLeg]): string | null {
  const unknown = legs.find((l) => !l.asset);
  if (unknown) return `${unknown.symbol} is not a registry asset`;
  const major = legs.find((l) => l.asset!.major && l.asset!.class === 'volatile'), dollar = legs.find((l) => l.asset!.class === 'usd');
  if (major && dollar) return `${major.symbol} against the dollar ${dollar.symbol}: the desk takes no ETH or BTC against a dollar`;
  const unhedged = legs.find((l) => l.asset!.class === 'volatile' && !l.asset!.hedge);
  if (unhedged) return `${unhedged.symbol} has no hedge market`;
  return null;
}

/** The rule on a pool's two tokens as the desk reads them (a symbol, and the registry key or null). */
export const poolOutOfScope = (tokens: readonly [{ symbol: string; asset: string | null }, { symbol: string; asset: string | null }]): string | null =>
  outOfScope([leg(tokens[0]), leg(tokens[1])]);

const leg = (t: { symbol: string; asset: string | null }): ScopeLeg => ({ symbol: t.symbol, asset: t.asset ? assetOf(t.asset) : undefined });
