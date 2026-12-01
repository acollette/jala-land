/**
 * Return maths for the daily NAV record. Pure, floats: returns are ratios (display and statistics), never amounts.
 *
 * Lifted unchanged from the old desk (fx-mm packages/nav/src/returns.ts, the same file Caravel carries), where its audit
 * history lives (the "audit nav/N1", "H1", "L5" notes below refer to it). Do not change a formula or a constant here
 * without the owner.
 */

/** A flow into (+) or out of (−) a scope, in USD, at a time: deposits, withdrawals, transfers between books. */
export interface DatedFlow { tsMs: number; amountUsd: number }

/**
 * The day's return on capital, flows excluded: Modified Dietz with the flows' own timestamps. dayReturn uses it as it is
 * for a day with no flow inside its window, and as the fallback for small flows the snapshots do not bracket (nav/N1).
 *
 *   r = (V1 − V0 − F) / (V0 + Σ wᵢ·Fᵢ),   wᵢ = (T1 − tᵢ) / (T1 − T0) ∈ [0, 1]
 *
 * V0, V1 the NAV at the window's start and end, F = ΣFᵢ. The numerator is the P&L, so a flow is never performance;
 * the denominator is the capital at work, each flow weighted by the share of the window it was in the book. A day
 * with no capital at work (≤ 1e-9) has no return (null: not an observation, audit L5); otherwise zero P&L (under half
 * a micro-dollar, the ledger's unit) returns 0. A null day leaves the growth index where it was and is left out of the
 * Sharpe ratio (chainReturns, sharpe), so both treat it the same way.
 */
export function modifiedDietz(o: { openUsd: number; closeUsd: number; flows: readonly DatedFlow[]; startMs: number; endMs: number }): number | null {
  const f = o.flows.reduce((t, x) => t + x.amountUsd, 0);
  const pnl = o.closeUsd - o.openUsd - f;
  const span = o.endMs - o.startMs;
  const w = (t: number) => (span > 0 ? Math.min(1, Math.max(0, (o.endMs - t) / span)) : 0);
  const capital = o.openUsd + o.flows.reduce((t, x) => t + w(x.tsMs) * x.amountUsd, 0);
  if (capital <= 1e-9) return null;
  return Math.abs(pnl) < 5e-7 ? 0 : pnl / capital; // below the ledger's micro-dollar: no P&L
}

/**
 * The display floor (owner request 2026-10-14): a day a book opens and closes under this many dollars, with no more
 * capital at work in between, has no capital worth a return. A few cents left in a wallet move by fractions of a cent
 * and read as ±20 % days; compounded, they draw a book that "performs" without money in it. The summary floors such
 * days (summary.ts isDustDay; display only: the ledger keeps every row as computed); dayReturn puts a dust step's P&L on
 * the day's capital when it has some.
 */
export const DUST_FLOOR_USD = 10;

/** The scope's value at a valued snapshot (USD): the points a day's return is chained over. */
export interface NavPoint { tsMs: number; usd: number }

/** A bracket is widened to find the snapshots that show its flows, at most this long, and at most this many back. */
export const BRACKET_MAX_MS = 6 * 3_600_000;
const BRACKET_BACK = 2;
/** A bracket shows its flows when what it leaves (its P&L) is within max($0.01, 1 % of the value either side). */
const bracketTolerance = (a: number, b: number): number => Math.max(0.01, 0.01 * Math.max(Math.abs(a), Math.abs(b)));
/** Without brackets, Modified Dietz stands only while the weighted flows are at most this share of the opening capital. */
export const DIETZ_MAX_FLOW_SHARE = 0.1;

/**
 * The day's time-weighted return, chained at each flow (audit 2026-10-14 nav/N1): Modified Dietz divides by the capital
 * at work, which a large flow near the window's end (a dust sleeve funded at 23:58) or start (a book fully defunded at
 * 00:02) shrinks to almost nothing, so the day's return is amplified by 1/w and can fall below −100 %.
 *
 * The points: the window's start (the open, plus the flows at or before it: a book's start deposit, the records its
 * first NAV holds), the valued snapshots inside the window (`path`), and its end (the close). A flow at t belongs to the
 * interval that ends at the first point at or after t (a snapshot holds what came in up to it). Each flow's interval is
 * its bracket. A bracket must show its flows: what it leaves, V_b − V_a − ΣF, within max($0.01, 1 %). If not (the record
 * is stamped before or after the snapshots show the money: the reads lag the stamps, audit H1), it is widened to the
 * points that do, up to 2 points back and 6 h in all. Then
 *
 *   1 + r = Π (V_aₖ / V_bₖ₋₁) · (1 + pₖ / Dₖ),   pₖ = V_bₖ − V_aₖ − ΣFₖ,   Dₖ = V_aₖ + max(0, peak running Σ of Fₖ)
 *
 * the value's growth between brackets, and in each bracket its P&L on the most capital it held: its value before plus
 * the peak of its flows' running sum in time order, legs at one time netted first (money in at the bracket's start, out
 * at its end: the cost of a funding, a defund or a pass-through is on the capital moved, never on the dust beside it;
 * the desk's internal legs net to D = V_a). A step on dust (its base, V_a or D, under DUST_FLOOR_USD) on a day whose
 * peak capital C (the points and the brackets' D) is not: its P&L on C (1 + pnl/C), so a few cents' drift moves the day
 * by its dollars, not by its percentage (audit nav/N1 revision: jEUR's $0.03 stub after its 2026-10-08 defund grew
 * 4.6 % and read +4.49 % on a day that lost $0.12 of $246). Every factor is > 0 while every value is (pnl > −base ≥ −C),
 * so the growth index stays > 0. A day on dust throughout keeps its chain; the summary floors it.
 *
 * With no flow inside the window, or no P&L, this is Modified Dietz exactly (the same figure, to the bit). Without the snapshots
 * (`path` absent, or a flow no bracket of 6 h shows), Modified Dietz stands only while |Σ wᵢFᵢ| ≤ 10 % of the opening
 * capital and above −100 %; otherwise the day has no return (null) and says why.
 */
export function dayReturn(o: { openUsd: number; closeUsd: number; flows: readonly DatedFlow[]; startMs: number; endMs: number; path?: readonly NavPoint[] }): { ret: number | null; warning?: string } {
  const inner = o.flows.filter((f) => f.tsMs > o.startMs);
  // No flow inside the window, or no P&L (0 on any capital): Modified Dietz says it exactly.
  if (!inner.length || Math.abs(o.closeUsd - o.openUsd - o.flows.reduce((t, f) => t + f.amountUsd, 0)) < 5e-7) return { ret: modifiedDietz(o) };
  if (o.path) {
    const r = chained({ ...o, path: o.path });
    if (r !== undefined) return { ret: r };
  }
  const v0 = o.openUsd + o.flows.filter((f) => f.tsMs <= o.startMs).reduce((t, f) => t + f.amountUsd, 0);
  const span = o.endMs - o.startMs, w = (t: number) => (span > 0 ? Math.min(1, Math.max(0, (o.endMs - t) / span)) : 0);
  const wF = inner.reduce((t, f) => t + w(f.tsMs) * f.amountUsd, 0), md = modifiedDietz(o);
  if (Math.abs(wF) <= DIETZ_MAX_FLOW_SHARE * v0 && (md === null || md > -1)) return { ret: md };
  const fl = inner.reduce((t, f) => t + f.amountUsd, 0);
  return { ret: null, warning: `no return: flows of $${fl.toFixed(2)} inside the window that no snapshots bracket, and Modified Dietz would weigh them $${wF.toFixed(2)} against an opening of $${v0.toFixed(2)} (more than ${DIETZ_MAX_FLOW_SHARE * 100} %${md !== null && md <= -1 ? ', or below −100 %' : ''})` };
}

/**
 * A window's points (dayReturn): its start (the open plus the flows at or before it), the path strictly inside it, its
 * end (the close). As a step function (the last point at or before t), it is the scope's value with every flow in.
 */
export function windowPoints(o: { openUsd: number; closeUsd: number; flows: readonly DatedFlow[]; startMs: number; endMs: number; path?: readonly NavPoint[] }): NavPoint[] {
  const opening = o.flows.filter((f) => f.tsMs <= o.startMs).reduce((t, f) => t + f.amountUsd, 0);
  return [{ tsMs: o.startMs, usd: o.openUsd + opening }, ...(o.path ?? []).filter((p) => p.tsMs > o.startMs && p.tsMs < o.endMs), { tsMs: o.endMs, usd: o.closeUsd }];
}

/** The chained return over the points, or undefined when a flow has no bracket that shows it (or a value appears from nothing). */
function chained(o: { openUsd: number; closeUsd: number; flows: readonly DatedFlow[]; startMs: number; endMs: number; path: readonly NavPoint[] }): number | null | undefined {
  const pts = windowPoints(o);
  const n = pts.length;
  // Each flow inside the window: the index of the first point at or after it (the window's end for a later one).
  const inner = o.flows.filter((f) => f.tsMs > o.startMs).map((f) => {
    let lo = 1, hi = n - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (pts[m]!.tsMs >= f.tsMs) hi = m; else lo = m + 1; }
    return { j: lo, tsMs: f.tsMs, usd: f.amountUsd };
  }).sort((a, b) => a.tsMs - b.tsMs); // j follows the time
  const flowIn = (s: number, e: number) => inner.filter((f) => f.j > s && f.j <= e).reduce((t, f) => t + f.usd, 0);
  // The most a bracket's flows held at once: the peak of their running sum in time order, legs at one time netted first.
  const peakIn = (s: number, e: number): number => {
    const fl = inner.filter((f) => f.j > s && f.j <= e);
    let run = 0, peak = 0;
    fl.forEach((f, i) => { run += f.usd; if (fl[i + 1]?.tsMs !== f.tsMs) peak = Math.max(peak, run); });
    return peak;
  };
  // The chain's steps: the value's growth between brackets (base V_a, P&L V_b − V_a) and each bracket (base D, P&L p).
  const steps: { base: number; pnl: number }[] = [];
  // Growth between two points with no flow in between: false when a value comes from nothing.
  const grow = (a: number, b: number): boolean => {
    if (a > 1e-9) { steps.push({ base: a, pnl: b - a }); return true; }
    return Math.abs(b - a) < 5e-7;
  };
  let prev = 0, capital = Math.max(0, pts[0]!.usd), q = 0;
  while (q < inner.length) {
    const j = inner[q]!.j;
    let hit: { s: number; e: number; f: number; p: number } | null = null;
    for (let e = j; e < n && !hit; e++) {
      for (let s = j - 1; s >= Math.max(prev, j - 1 - BRACKET_BACK) && !hit; s--) {
        if (pts[e]!.tsMs - pts[s]!.tsMs > BRACKET_MAX_MS) continue;
        const f = flowIn(s, e), p = pts[e]!.usd - pts[s]!.usd - f;
        if (Math.abs(p) <= bracketTolerance(pts[s]!.usd, pts[e]!.usd)) hit = { s, e, f, p };
      }
      if (pts[e]!.tsMs - pts[j - 1]!.tsMs > BRACKET_MAX_MS) break;
    }
    if (!hit) return undefined;
    if (!grow(pts[prev]!.usd, pts[hit.s]!.usd)) return undefined;
    const d = pts[hit.s]!.usd + peakIn(hit.s, hit.e);
    if (d > 1e-9) steps.push({ base: d, pnl: hit.p });
    else if (Math.abs(hit.p) >= 5e-7) return undefined;
    capital = Math.max(capital, d);
    prev = hit.e;
    while (q < inner.length && inner[q]!.j <= hit.e) q++;
  }
  if (!grow(pts[prev]!.usd, pts[n - 1]!.usd)) return undefined;
  for (const p of pts) capital = Math.max(capital, p.usd);
  if (capital <= 1e-9) return null;
  // A step on dust beside a day's capital: its P&L on that capital (pnl > −base ≥ −capital, so the factor stays > 0).
  const hasCapital = capital >= DUST_FLOOR_USD;
  const g = steps.reduce((x, k) => x * (1 + k.pnl / (hasCapital && k.base < DUST_FLOOR_USD ? capital : k.base)), 1);
  const pnl = o.closeUsd - o.openUsd - o.flows.reduce((t, f) => t + f.amountUsd, 0);
  return Math.abs(pnl) < 5e-7 ? 0 : g - 1; // below the ledger's micro-dollar: no P&L
}

export interface ChainPoint { cumRet: number; hwm: number; drawdown: number }
/**
 * Chains daily returns into a growth index I (I = 1 at inception): cumulative return I − 1, high-water mark max I so far
 * (an index, not a NAV, so deposits never raise it), drawdown I / HWM − 1 (≤ 0). A day with no defined return (null)
 * counts as 0 and leaves the index where it was.
 */
export function chainReturns(rets: readonly (number | null)[], start: ChainPoint = { cumRet: 0, hwm: 1, drawdown: 0 }): ChainPoint[] {
  let idx = 1 + start.cumRet, hwm = start.hwm;
  return rets.map((r) => {
    idx *= 1 + (r ?? 0);
    hwm = Math.max(hwm, idx);
    return { cumRet: idx - 1, hwm, drawdown: idx / hwm - 1 };
  });
}

/** Compounded return over a run of days. */
export const compound = (rets: readonly (number | null)[]): number => rets.reduce<number>((g, r) => g * (1 + (r ?? 0)), 1) - 1;

/** The worst peak-to-trough fall of the growth index (≤ 0). */
export const maxDrawdown = (rets: readonly (number | null)[]): number => chainReturns(rets).reduce((m, p) => Math.min(m, p.drawdown), 0);

/**
 * Sharpe ratio of daily returns, annualised by √365 (the books trade every day; FX books earn and are marked at
 * weekends too), against a zero risk-free rate. Flagged when there are fewer than 90 days: a short record says little.
 */
export function sharpe(rets: readonly (number | null)[]): { value: number | null; n: number; short: boolean } {
  const xs = rets.filter((r): r is number => r !== null && Number.isFinite(r));
  const n = xs.length;
  if (n < 2) return { value: null, n, short: true };
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  return { value: sd > 0 ? (mean / sd) * Math.sqrt(365) : null, n, short: n < 90 };
}
