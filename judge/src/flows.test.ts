import { describe, expect, it } from 'vitest';
import { addFlows, fundedOf, journalFlows, nativeInflow, ownerFlows, priceFlows, type JournalLine, type Move } from './flows.js';

const OWNER = '0x00000000000000000000000000000000000000aa', WALLET = '0x00000000000000000000000000000000000000bb', OTHER = '0x00000000000000000000000000000000000000cc';
const move = (from: string, to: string, units: number, ref: string): Move => ({ at: 1, chain: 'base', key: 'base:USDC', units, from, to, ref });

describe('the owner\'s flows', () => {
  it('keeps the token moves between the owner and the wallet, in (+) and out (−), and nothing else', () => {
    const f = ownerFlows([move(OWNER, WALLET.toUpperCase().replace('0X', '0x'), 100, 'a'), move(WALLET, OWNER, 30, 'b'), move(OTHER, WALLET, 5, 'c'), move(WALLET, OTHER, 7, 'd')], WALLET, OWNER);
    expect(f.map((x) => [x.ref, x.units])).toEqual([['a', 100], ['b', -30]]);
  });

  it('counts native coin as come from outside only while the wallet sent nothing', () => {
    expect(nativeInflow('base', { wei: '1000', nonce: 3 }, { wei: '3000', nonce: 3 }, 9, 3)!.units).toBe(2);
    expect(nativeInflow('base', { wei: '1000', nonce: 3 }, { wei: '3000', nonce: 4 }, 9, 3)).toBeNull();
    expect(nativeInflow('base', { wei: '3000', nonce: 3 }, { wei: '1000', nonce: 3 }, 9, 3)).toBeNull();
    // First look: a wallet that never sent anything got all it holds from outside; one that has sent, nobody knows.
    expect(nativeInflow('base', undefined, { wei: '5000', nonce: 0 }, 9, 3)).toEqual({ at: 9, chain: 'base', key: 'base:native', units: 5, ref: 'native:base:9' });
    expect(nativeInflow('base', undefined, { wei: '5000', nonce: 2 }, 9, 3)).toBeNull();
  });

  it('takes the native sends to the owner that the signer journalled as mined', () => {
    const lines: JournalLine[] = [
      { at: 100, action: 'withdraw', verdict: 'sent', hash: '0xAB', call: { chainId: 8453, to: OWNER, value: '2000000000000000000' } },
      { at: 101, action: 'withdraw', verdict: 'failed', hash: '0xAC', call: { chainId: 8453, to: OWNER, value: '1' } },
      { at: 102, action: 'send', verdict: 'sent', hash: '0xAD', call: { chainId: 8453, to: OTHER, value: '1' } },
      { at: 103, action: 'withdraw', verdict: 'sent', hash: '0xAE', call: { chainId: 8453, to: '0x0000000000000000000000000000000000000ddd', value: '0' } },
    ];
    const chainOf = (id: number) => (id === 8453 ? { name: 'base', decimals: 18 } : null);
    expect(journalFlows(lines, OWNER, chainOf)).toEqual([{ at: 100_000, chain: 'base', key: 'base:native', units: -2, ref: '0xab' }]);
  });

  it('adds a flow once, prices it at the first reading that can, and sums what the owner put in', () => {
    const one = { at: 1, chain: 'base', key: 'base:USDC', units: 100, ref: 'a' }, two = { at: 2, chain: 'base', key: 'base:native', units: 0.01, ref: 'b' };
    let flows = addFlows([], [one]);
    flows = addFlows(flows, [one, two]);
    expect(flows).toHaveLength(2);
    flows = priceFlows(flows, { 'base:USDC': 0.999 });
    expect(fundedOf(flows)).toBeNull();
    flows = priceFlows(flows, { 'base:USDC': 2, 'base:native': 2000 });
    expect(flows.map((f) => f.usd)).toEqual([99.9, 20]);
    expect(fundedOf(flows)).toBeCloseTo(119.9, 9);
    expect(fundedOf([])).toBe(0);
  });
});
