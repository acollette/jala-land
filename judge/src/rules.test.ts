/** The small rules: the 75 % pause, the market prices of dollars, judge.json's series and sends. */
import { describe, expect, it } from 'vitest';
import { pauseStep } from './pause.js';
import { ASSET_LIST } from './frozen.js';
import { DOLLAR_MARKETS, priceable, withUnpriced } from './market.js';
import { SENDS, seriesOf, sendsOf } from './report.js';
import type { JournalLine } from './flows.js';

describe('the 75 % pause', () => {
  it('is asked once when the value falls under 75 % of what the owner put in', () => {
    const first = pauseStep({ value: 149, funded: 200, paused: false, asked: false });
    expect(first.ask).toMatch(/\$149\.00, under 75 % of the \$200\.00/);
    expect(pauseStep({ value: 140, funded: 200, paused: true, asked: true })).toEqual({ asked: true, ask: null });
  });
  it('leaves a team the owner resumed while under the line, until it has been above again', () => {
    expect(pauseStep({ value: 140, funded: 200, paused: false, asked: true })).toEqual({ asked: true, ask: null });
    expect(pauseStep({ value: 150, funded: 200, paused: false, asked: true })).toEqual({ asked: false, ask: null });
  });
  it('asks nothing when a figure is unknown, or when the signer cannot say whether the team is paused', () => {
    expect(pauseStep({ value: null, funded: 200, paused: false, asked: false }).ask).toBeNull();
    expect(pauseStep({ value: 1, funded: null, paused: false, asked: false }).ask).toBeNull();
    expect(pauseStep({ value: 1, funded: 200, paused: null, asked: false })).toEqual({ asked: false, ask: null });
    expect(pauseStep({ value: 1, funded: 200, paused: true, asked: false })).toEqual({ asked: true, ask: null });
  });
});

describe('the prices the judge asks for', () => {
  it('reads a dollar at its market price, never at par, and leaves one it has no market for unpriced', () => {
    const asked = priceable(ASSET_LIST);
    expect(asked.find((a) => a.key === 'USDC')!.price).toEqual(DOLLAR_MARKETS['USDC']);
    expect(asked.some((a) => a.price.kind === 'par')).toBe(false);
    expect(asked.find((a) => a.key === 'WETH')!.price).toEqual(ASSET_LIST.find((a) => a.key === 'WETH')!.price);
    const prices = withUnpriced(ASSET_LIST, { USDC: { usd: 0.9999 } });
    expect(prices['USDC']).toEqual({ usd: 0.9999 });
    expect(prices['reUSD']!.usd).toBeNull();
  });
});

describe('judge.json\'s lists', () => {
  it('keeps the last reading of each hour over 14 days', () => {
    const H = 3_600_000, now = 20 * 24 * H;
    const pts = [now - 15 * 24 * H, now - 2 * H + 5, now - 2 * H + 3_000_000, now - H].map((at, i) => ({ at, value: i, units: {}, px: {}, mark: null }));
    expect(seriesOf(pts, now).map((p) => p.value)).toEqual([2, 3]);
  });

  it('lists the last sends and withdrawals, newest first, with their book labels', () => {
    const lines: JournalLine[] = [
      ...Array.from({ length: 25 }, (_, i): JournalLine => ({ at: i, action: 'send', verdict: 'sent', hash: `0x${i}`, call: { chainId: 8453, to: '0xAAaa000000000000000000000000000000000001', value: '0' } })),
      { at: 30, action: 'propose', verdict: 'done' },
      { at: 31, action: 'send', verdict: 'refused', reason: 'not in the book', call: { chainId: 1, to: '0xbb00000000000000000000000000000000000002', value: '0' } },
    ];
    const s = sendsOf(lines, { '8453:0xaaaa000000000000000000000000000000000001': 'Aave v3 pool' }, (id) => (id === 8453 ? 'base' : 'ethereum'));
    expect(s).toHaveLength(SENDS);
    expect(s[0]).toEqual({ time: new Date(31_000).toISOString(), chain: 'ethereum', to: '0xbb00000000000000000000000000000000000002', label: null, hash: null, ok: false, reason: 'not in the book' });
    expect(s[1]).toMatchObject({ chain: 'base', label: 'Aave v3 pool', hash: '0x24', ok: true });
  });
});
