/**
 * The owner's flows: what he put into a team's wallet (+) and took out of it (−), in the tokens moved and in dollars at
 * the first reading that prices the token. Three ways they are seen, each from facts and never guessed from a name:
 *   - a token's Transfer between the owner's address and the wallet, in either direction;
 *   - a native send to the owner that the signer journalled as mined (a withdrawal, or a team paying the owner);
 *   - native coin that came in while the wallet sent nothing: its balance rose and its nonce did not move, so the money
 *     came from outside. In an hour when the wallet sent a transaction this cannot be told apart, and is not seen.
 * Pure.
 */
import { nativeKey } from './holdings.js';

export interface Flow { at: number; chain: string; key: string; units: number; usd: number | null; ref: string }
export type Unpriced = Omit<Flow, 'usd'>;

/** A token moved, as a Transfer log says it (`ref`: the transaction and the log's place in it). */
export interface Move { at: number; chain: string; key: string; units: number; from: string; to: string; ref: string }

/** The gas coin of a wallet on one chain at a reading. */
export interface Native { wei: string; nonce: number }

/** A signer journal line, the fields the judge reads (signer/src/store.ts JournalLine). */
export interface JournalLine {
  at: number; action: string; verdict: string; reason?: string; hash?: string;
  call?: { chainId: number; to: string; value: string };
}

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

export function ownerFlows(moves: readonly Move[], wallet: string, owner: string): Unpriced[] {
  return moves.flatMap((m): Unpriced[] => {
    const sign = same(m.from, owner) && same(m.to, wallet) ? 1 : same(m.from, wallet) && same(m.to, owner) ? -1 : 0;
    return sign ? [{ at: m.at, chain: m.chain, key: m.key, units: sign * m.units, ref: m.ref }] : [];
  });
}

/**
 * The native coin that came from outside between two readings, or null. With no reading before, everything a wallet
 * that never sent anything holds came from outside; one that has sent before was funded before the judge looked.
 */
export function nativeInflow(chain: string, before: Native | undefined, after: Native, at: number, decimals: number): Unpriced | null {
  const rise = before ? (after.nonce === before.nonce ? BigInt(after.wei) - BigInt(before.wei) : 0n) : after.nonce === 0 ? BigInt(after.wei) : 0n;
  return rise > 0n ? { at, chain, key: nativeKey(chain), units: Number(rise) / 10 ** decimals, ref: `native:${chain}:${at}` } : null;
}

/** The native coin sent to the owner by mined transactions of the journal. `chainOf`: a chain id's name in the land and its coin's decimals. */
export function journalFlows(lines: readonly JournalLine[], owner: string, chainOf: (id: number) => { name: string; decimals: number } | null): Unpriced[] {
  return lines.flatMap((l): Unpriced[] => {
    const chain = l.call ? chainOf(l.call.chainId) : null;
    if (l.verdict !== 'sent' || !l.hash || !l.call || !chain || !same(l.call.to, owner) || BigInt(l.call.value) <= 0n) return [];
    return [{ at: l.at * 1000, chain: chain.name, key: nativeKey(chain.name), units: -Number(BigInt(l.call.value)) / 10 ** chain.decimals, ref: l.hash.toLowerCase() }];
  });
}

/** The flows known, with those just found that are not among them yet (unpriced). */
export function addFlows(known: readonly Flow[], found: readonly Unpriced[]): Flow[] {
  const seen = new Set(known.map((f) => `${f.ref}|${f.key}`));
  return [...known, ...found.filter((f) => !seen.has(`${f.ref}|${f.key}`)).map((f) => ({ ...f, usd: null }))].sort((a, b) => a.at - b.at);
}

/** Each flow not yet in dollars, priced at a reading's prices where the token has one there. */
export const priceFlows = (flows: readonly Flow[], px: Readonly<Record<string, number>>): Flow[] =>
  flows.map((f) => (f.usd !== null || px[f.key] === undefined ? f : { ...f, usd: f.units * px[f.key]! }));

/** What the owner put in minus what he took out, in dollars; unknown when one flow has no price. */
export function fundedOf(flows: readonly Flow[]): number | null {
  return flows.some((f) => f.usd === null) ? null : flows.reduce((s, f) => s + f.usd!, 0);
}
