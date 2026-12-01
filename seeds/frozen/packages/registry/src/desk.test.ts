import { describe, expect, it } from 'vitest';
import { deskFromEnv, holdersOn, isDeskOn } from './desk.js';

const W = '0x1111111111111111111111111111111111111111', S = '0x2222222222222222222222222222222222222222';

describe('the desk\'s accounts', () => {
  it('holds by the Ledger\'s address alone until there is a Safe', () => {
    const { desk } = deskFromEnv({ MM_WALLET: W });
    expect(desk).toEqual({ wallet: W, safe: null });
    expect(holdersOn(desk!, 'base')).toEqual([W]);
  });

  it('adds the Safe on the chains that keep one, and only there', () => {
    const { desk } = deskFromEnv({ MM_WALLET: W, MM_SAFE: ` ${S.toUpperCase().replace('0X', '0x')} ` });
    expect(holdersOn(desk!, 'base')).toEqual([W, S]);
    expect(holdersOn(desk!, 'robinhood')).toEqual([W, S]);
    // Arbitrum, the way to the hedge venue, stays the wallet's alone.
    expect(holdersOn(desk!, 'arbitrum')).toEqual([W]);
    expect(isDeskOn(desk!, 'base', S)).toBe(true);
    expect(isDeskOn(desk!, 'arbitrum', S)).toBe(false);
  });

  it('refuses what is not an address, and a Safe that is the wallet', () => {
    expect(deskFromEnv({})).toEqual({ desk: null, problem: null });
    expect(deskFromEnv({ MM_SAFE: S }).problem).toMatch(/MM_WALLET is not/);
    expect(deskFromEnv({ MM_WALLET: 'nope' }).problem).toMatch(/MM_WALLET/);
    expect(deskFromEnv({ MM_WALLET: W, MM_SAFE: '0x12' }).problem).toMatch(/MM_SAFE/);
    expect(deskFromEnv({ MM_WALLET: W, MM_SAFE: W }).problem).toMatch(/another account/);
  });
});
