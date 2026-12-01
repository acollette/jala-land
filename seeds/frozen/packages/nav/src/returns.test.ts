// The old desk's tests (fx-mm packages/nav/src/returns.test.ts), by value. Where the old ones went through its
// finalizeDay (its day.ts, not lifted: this desk has one series and no keeper snapshots), the same figures are asked of
// dayReturn directly, which is what finalizeDay called.
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { modifiedDietz, chainReturns, compound, maxDrawdown, sharpe, dayReturn, type DatedFlow, type NavPoint } from './returns.js';

const T0 = Date.parse('2026-10-01T00:00:00Z'), T1 = T0 + 86_400_000;
const money = fc.double({ min: -1e5, max: 1e5, noNaN: true, noDefaultInfinity: true });
const flowArb = fc.record({ tsMs: fc.integer({ min: T0, max: T1 }), amountUsd: money });
const flowOf = (tsMs: number, amountUsd: number): DatedFlow => ({ tsMs, amountUsd });
/** A day as the old finalizeDay returned it: the P&L and the return. */
const finalizeDay = (o: { navOpenUsd: number; navCloseUsd: number; flows?: DatedFlow[]; navPath?: NavPoint[] }) => {
  const flows = o.flows ?? [], r = dayReturn({ openUsd: o.navOpenUsd, closeUsd: o.navCloseUsd, flows, startMs: T0, endMs: T1, ...(o.navPath ? { path: o.navPath } : {}) });
  return { pnlUsd: o.navCloseUsd - o.navOpenUsd - flows.reduce((t, f) => t + f.amountUsd, 0), retTwr: r.ret, warnings: r.warning ? [r.warning] : [] };
};
const day = <T,>(o: T): T => o;

describe('returns', () => {
  it('property: flows never count as performance (the P&L and its sign do not depend on the flows)', () => {
    fc.assert(fc.property(fc.double({ min: 1, max: 1e6, noNaN: true }), money, fc.array(flowArb, { maxLength: 5 }), (open, pnl, flows) => {
      const close = open + pnl + flows.reduce((t, f) => t + f.amountUsd, 0);
      const d = finalizeDay(day({ navOpenUsd: open, navCloseUsd: close, flows: flows.map((f) => flowOf(f.tsMs, f.amountUsd)) }));
      expect(d.pnlUsd).toBeCloseTo(pnl, 4);
      const r = d.retTwr;
      if (r !== null && Math.abs(pnl) > 1e-6) expect(Math.sign(r)).toBe(Math.sign(d.pnlUsd));
    }));
  });

  it('property: a zero-P&L day returns 0 whenever capital was at work, whatever its flows; with none, null', () => {
    fc.assert(fc.property(fc.double({ min: 0, max: 1e6, noNaN: true }), fc.array(flowArb, { maxLength: 5 }), (open, flows) => {
      const close = open + flows.reduce((t, f) => t + f.amountUsd, 0);
      const capital = open + flows.reduce((t, f) => t + ((T1 - f.tsMs) / (T1 - T0)) * f.amountUsd, 0);
      const r = modifiedDietz({ openUsd: open, closeUsd: close, flows: flows.map((f) => ({ ...f })), startMs: T0, endMs: T1 });
      if (capital > 1e-6) expect(r).toBe(0); else if (capital <= 0) expect(r).toBeNull();
    }));
  });

  it('a zero-capital day has no return (null, not 0): it is not an observation for the Sharpe ratio (audit L5)', () => {
    expect(modifiedDietz({ openUsd: 0, closeUsd: 0, flows: [], startMs: T0, endMs: T1 })).toBeNull();
    expect(sharpe([0.01, null, 0.02, null]).n).toBe(2);
  });

  it('a book that starts at 23:59 is measured from its start, to the close snapshot (audit M6)', () => {
    // $1,000 comes in at 23:59, the close snapshot is at 00:00:30, $0.50 of P&L: 0.05 %, not 70 %.
    const start = T1 - 60_000, end = T1 + 30_000;
    expect(modifiedDietz({ openUsd: 0, closeUsd: 1000.5, flows: [{ tsMs: start, amountUsd: 1000 }], startMs: start, endMs: end })).toBeCloseTo(0.0005, 12);
    expect(modifiedDietz({ openUsd: 0, closeUsd: 1000.5, flows: [{ tsMs: start, amountUsd: 1000 }], startMs: T0, endMs: T1 })!).toBeGreaterThan(0.5);
  });

  it('a deposit is weighted by the time it was in the book (Modified Dietz)', () => {
    // 1,000 all day, +1,000 at noon, +15 P&L: capital at work 1,500.
    expect(modifiedDietz({ openUsd: 1000, closeUsd: 2015, flows: [{ tsMs: T0 + 43_200_000, amountUsd: 1000 }], startMs: T0, endMs: T1 })).toBeCloseTo(0.01, 12);
    // A book that starts at 18:00 from nothing: capital 1,000 × 6/24.
    expect(modifiedDietz({ openUsd: 0, closeUsd: 1002.5, flows: [{ tsMs: T0 + 18 * 3.6e6, amountUsd: 1000 }], startMs: T0, endMs: T1 })).toBeCloseTo(0.01, 12);
    // Nothing at work and a P&L: undefined.
    expect(modifiedDietz({ openUsd: 0, closeUsd: 1, flows: [], startMs: T0, endMs: T1 })).toBeNull();
  });

  it('chains returns into a growth index with a high-water mark and drawdown', () => {
    const c = chainReturns([0.1, -0.2, 0.05, null]);
    expect(c[0]!.cumRet).toBeCloseTo(0.1, 12);
    expect(c[1]!.cumRet).toBeCloseTo(1.1 * 0.8 - 1, 12);
    expect(c[1]!.hwm).toBeCloseTo(1.1, 12);
    expect(c[1]!.drawdown).toBeCloseTo(-0.2, 12);
    expect(c[3]!.cumRet).toBeCloseTo(c[2]!.cumRet, 12); // a null day leaves the index where it was
    expect(compound([0.1, -0.2, 0.05])).toBeCloseTo(c[2]!.cumRet, 12);
    expect(maxDrawdown([0.1, -0.2, 0.05])).toBeCloseTo(-0.2, 12);
    // Continuing a chain from its last point gives the same as chaining everything.
    const all = chainReturns([0.01, -0.03, 0.02, 0.04]), tail = chainReturns([0.02, 0.04], all[1]);
    expect(tail[1]!.cumRet).toBeCloseTo(all[3]!.cumRet, 12); expect(tail[1]!.drawdown).toBeCloseTo(all[3]!.drawdown, 12);
  });

  it('Sharpe: annualised by √365, flagged under 90 days', () => {
    const s = sharpe([0.001, 0.002, -0.001, 0.0015]);
    expect(s.short).toBe(true); expect(s.n).toBe(4);
    const xs = [0.001, 0.002, -0.001, 0.0015], m = xs.reduce((a, b) => a + b) / 4, sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / 3);
    expect(s.value).toBeCloseTo((m / sd) * Math.sqrt(365), 9);
    expect(sharpe(Array.from({ length: 90 }, (_, i) => (i % 3) * 0.001)).short).toBe(false);
    expect(sharpe([0.01]).value).toBeNull();
  });

  describe('large flows: the return is chained at each flow (audit 2026-10-14 nav/N1)', () => {
    // A path of valued snapshots every minute, flat at `v(t)`.
    const minutes = (from: number, to: number, v: (t: number) => number): NavPoint[] => {
      const out: NavPoint[] = [];
      for (let t = from; t <= to; t += 60_000) out.push({ tsMs: t, usd: v(t) });
      return out;
    };
    it('case A: a dust sleeve funded at 23:58 with a $1.50 entry cost loses 0.30 %, not 207 %', () => {
      const fund = T1 - 120_000;
      const path = minutes(T0, T1, (t) => (t <= fund ? 0.03 : 498.53));
      const d = finalizeDay(day({ navOpenUsd: 0.03, navCloseUsd: 498.53, flows: [flowOf(fund, 500)], navPath: path }));
      expect(d.retTwr).toBeCloseTo(498.53 / 500.03 - 1, 12);
      // Without the snapshots, the flow is 1/720 of the day's weight but 23× the opening: no return, and a warning.
      const bare = finalizeDay(day({ navOpenUsd: 0.03, navCloseUsd: 498.53, flows: [flowOf(fund, 500)] }));
      expect(bare.retTwr).toBeNull();
      expect(bare.warnings.join(' ')).toMatch(/no return/);
    });
    it('case B: a book fully defunded at 00:02 after a $0.20 exit cost loses 0.04 %, not 21.6 %', () => {
      const out = T0 + 120_000;
      const path = minutes(T0, T1, (t) => (t < out ? 500 : 0.03));
      const d = finalizeDay(day({ navOpenUsd: 500, navCloseUsd: 0.03, flows: [flowOf(out, -499.77)], navPath: path }));
      expect(d.retTwr).toBeCloseTo(499.8 / 500 - 1, 12);
    });
    it('a flow stamped before the snapshots show it is bracketed where they do (a defund booked 3 h early)', () => {
      // 1,189 all morning, 550 defunded at 12:19 by the allocation record; the book's value only drops at 15:33. +$1 at 18:00.
      const stamp = T0 + 12 * 3.6e6 + 19 * 60_000, shows = T0 + 15 * 3.6e6 + 33 * 60_000, gain = T0 + 18 * 3.6e6;
      const path = minutes(T0, T1, (t) => (t < shows ? 1189 : t < gain ? 639 : 640));
      const d = finalizeDay(day({ navOpenUsd: 1189, navCloseUsd: 640, flows: [flowOf(stamp, -550)], navPath: path }));
      expect(d.retTwr).toBeCloseTo(1 / 639, 12);
    });
    it('a dust stub beside the day\'s capital moves the return by its dollars, not its percentage (nav/N1 revision)', () => {
      // $0.03 drifting to $0.029 by 14:00, funded $1,500 at 14:00:10 at no cost: the book earned nothing (it read −3.33 %).
      const fund = T0 + 14 * 3.6e6;
      const path = minutes(T0, T1, (t) => (t <= fund ? 0.03 - (0.001 * (t - T0)) / (fund - T0) : 1500.029));
      const d = finalizeDay(day({ navOpenUsd: 0.03, navCloseUsd: 1500.029, flows: [flowOf(fund + 10_000, 1500)], navPath: path }));
      expect(Math.abs(d.retTwr!)).toBeLessThan(1e-5);
      expect(d.retTwr).toBeCloseTo(-0.001 / 1500.03, 12);
      // A book on dust all day keeps its chain (the summary floors it).
      const dust = minutes(T0, T1, (t) => (t <= fund ? 0.03 : 0.045));
      expect(dayReturn({ openUsd: 0.03, closeUsd: 0.045, flows: [{ tsMs: fund + 10_000, amountUsd: 0.01 }], startMs: T0, endMs: T1, path: dust }).ret).toBeCloseTo(0.045 / 0.04 - 1, 12);
    });
    it('money in and out inside one bracket: its P&L is on the most the bracket held, not on the dust (nav/N1 revision)', () => {
      // $0.01 unallocated, +550 at 12:00:10, −550 at 12:00:40, $0.008 lost; snapshots each minute (it read −80 %).
      const t = T0 + 12 * 3.6e6;
      const path = minutes(T0, T1, (x) => (x <= t ? 0.01 : 0.002));
      const r = dayReturn({ openUsd: 0.01, closeUsd: 0.002, flows: [{ tsMs: t + 10_000, amountUsd: 550 }, { tsMs: t + 40_000, amountUsd: -550 }], startMs: T0, endMs: T1, path });
      expect(r.ret).toBeCloseTo(-0.008 / 550.01, 12);
      // Legs at one time are netted first (the desk's internal moves): the bracket's capital is its value before.
      const r2 = dayReturn({ openUsd: 1000, closeUsd: 999, flows: [{ tsMs: t + 10_000, amountUsd: 550 }, { tsMs: t + 10_000, amountUsd: -550 }], startMs: T0, endMs: T1, path: minutes(T0, T1, (x) => (x <= t ? 1000 : 999)) });
      expect(r2.ret).toBeCloseTo(-1 / 1000, 12);
    });
    it('small flows without snapshots keep Modified Dietz; no flow inside the window is Modified Dietz exactly', () => {
      expect(finalizeDay(day({ navOpenUsd: 1000, navCloseUsd: 1055, flows: [flowOf(T0 + 43_200_000, 50)] })).retTwr).toBe(modifiedDietz({ openUsd: 1000, closeUsd: 1055, flows: [{ tsMs: T0 + 43_200_000, amountUsd: 50 }], startMs: T0, endMs: T1 }));
      const start = T1 - 60_000;
      const r = dayReturn({ openUsd: 0, closeUsd: 1000.5, flows: [{ tsMs: start, amountUsd: 1000 }], startMs: start, endMs: T1, path: [{ tsMs: start, usd: 1000 }, { tsMs: T1, usd: 1000.5 }] });
      expect(r.ret).toBe(modifiedDietz({ openUsd: 0, closeUsd: 1000.5, flows: [{ tsMs: start, amountUsd: 1000 }], startMs: start, endMs: T1 }));
    });
    it('property: the growth index stays > 0 whenever every value is > 0, with or without the snapshots, flows anywhere', () => {
      const step = 3_600_000;
      fc.assert(fc.property(
        fc.array(fc.double({ min: 0.01, max: 1e5, noNaN: true }), { minLength: 25, maxLength: 25 }),
        fc.array(fc.record({ h: fc.integer({ min: 0, max: 23 }), f: fc.double({ min: -1e5, max: 1e5, noNaN: true }) }), { maxLength: 4 }),
        fc.boolean(), fc.boolean(),
        (vals, fl, withPath, consistent) => {
          // A path of hourly values; each flow at hh:30, shown by the next snapshot when `consistent` (cost: 0.5 % of it).
          const v = [...vals];
          const flows = fl.map(({ h, f }) => ({ tsMs: T0 + h * step + step / 2, amountUsd: f }));
          if (consistent) for (const { h, f } of fl) for (let i = h + 1; i < v.length; i++) v[i] = Math.max(0.01, v[i]! + f - 0.005 * Math.abs(f));
          const path = v.map((usd, i) => ({ tsMs: T0 + i * step, usd }));
          const r = dayReturn({ openUsd: v[0]!, closeUsd: v.at(-1)!, flows, startMs: T0, endMs: T1, ...(withPath ? { path } : {}) });
          if (r.ret !== null) expect(1 + r.ret).toBeGreaterThan(0);
          const idx = chainReturns([0.01, r.ret, 0.01]).map((p) => 1 + p.cumRet);
          for (const i of idx) expect(i).toBeGreaterThan(0);
        }), { numRuns: 500 });
    });
  });
});
