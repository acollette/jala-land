import { describe, expect, it } from 'vitest';
import type { PublicClient } from 'viem';
import type { ChainKey } from '@mm/registry';
import type { Clients } from './clients.js';
import { MODULES_SENTINEL, moduleBefore, modulesProblem, readAllowance, rolesAddressFor } from './roles.js';

const SAFE = '0x0000000000000000000000000000000000005afe' as const, X = '0x3333333333333333333333333333333333333333';

/** A chain whose desk role module answers with these owner, avatar and target. */
const fake = (o: { owner?: string; avatar?: string; target?: string } = {}): Clients =>
  ((_: ChainKey) => ({ readContract: async ({ functionName }: { functionName: string }) => ({ owner: SAFE, avatar: SAFE, target: SAFE, ...o } as Record<string, unknown>)[functionName] }) as unknown as PublicClient) as Clients;

describe('the bot\'s role module on the desk\'s Safe', () => {
  const own = rolesAddressFor('base', SAFE);
  it('is at an address fixed by the Safe (Zodiac\'s factory, the desk\'s set-up and salt)', () => {
    expect(own).toMatch(/^0x[0-9a-f]{40}$/);
    expect(rolesAddressFor('base', X)).not.toBe(own);
  });
  it('is the one module the Safe may have, owned by the Safe and acting for it', async () => {
    expect(await modulesProblem(fake(), 'base', SAFE, [])).toBeNull();
    expect(await modulesProblem(fake(), 'base', SAFE, [own])).toBeNull();
    expect(await modulesProblem(fake(), 'base', SAFE, [X])).toMatch(/not the desk's own role module/);
    expect(await modulesProblem(fake({ owner: X }), 'base', SAFE, [own])).toMatch(/not the Safe/);
    expect(await modulesProblem(fake({ avatar: X }), 'base', SAFE, [own])).toMatch(/not the Safe/);
    expect(await modulesProblem(fake(), 'robinhood', SAFE, [own])).toMatch(/where the desk sets no role/);
  });
  it('names the module before one in a list as disableModule asks: the sentinel before the first', () => {
    const A = '0x000000000000000000000000000000000000000a', B = '0x000000000000000000000000000000000000000b';
    expect(moduleBefore([A, B], A)).toBe(MODULES_SENTINEL);
    expect(moduleBefore([A, B], B.toUpperCase().replace('0X', '0x'))).toBe(A);
    expect(() => moduleBefore([A], B)).toThrow(/not in the list/);
  });
  it('reads a daily limit as Zodiac accrues it: refilled once a period has passed, never above its most', async () => {
    const at = (balance: bigint, timestamp: bigint) => ({ readContract: async () => [100n, 100n, 86_400n, balance, timestamp] }) as unknown as PublicClient;
    expect((await readAllowance(at(30n, 1_000n), own, '0x01', 1_000 + 3_600)).left).toBe(30n);
    expect((await readAllowance(at(30n, 1_000n), own, '0x01', 1_000 + 86_400)).left).toBe(100n);
    expect((await readAllowance(at(0n, 1_000n), own, '0x01', 1_000 + 86_400)).left).toBe(100n);
  });
});
