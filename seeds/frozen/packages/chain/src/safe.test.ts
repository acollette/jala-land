import { describe, expect, it } from 'vitest';
import type { PublicClient } from 'viem';
import { deskOf, type ChainKey } from '@mm/registry';
import type { Clients } from './clients.js';
import { checkDeskSafe, safeAddressFor, safeProblem, type SafeRead } from './safe.js';

const W = '0x1111111111111111111111111111111111111111', X = '0x3333333333333333333333333333333333333333';

const S = '0x0000000000000000000000000000000000005afe' as const;
const safe = (o: Partial<SafeRead>) => ({ address: S, owners: [W], threshold: 1, ...o }) as Pick<SafeRead, 'address' | 'owners' | 'threshold'>;

describe('the desk\'s Safe', () => {
  it('counts only as the desk\'s own Safe for the wallet: the wallet its one owner, a threshold of 1 (its modules: roles.test.ts)', () => {
    expect(safeProblem(safe({ owners: [W.toUpperCase().replace('0X', '0x') as never] }), W, S)).toBeNull();
    // A Safe someone else made with the wallet as its owner (and a module of theirs) is not the desk's.
    expect(safeProblem(safe({ address: X as never }), W, S)).toMatch(/not the desk's own Safe/);
    expect(safeProblem(safe({ owners: [W, X] as never }), W, S)).toMatch(/not the desk wallet/);
    expect(safeProblem(safe({ owners: [X] as never }), W, S)).toMatch(/not the desk wallet/);
    expect(safeProblem(safe({ owners: [] }), W, S)).toMatch(/none/);
    expect(safeProblem(safe({ threshold: 2 }), W, S)).toMatch(/threshold is 2/);
  });
});

/** The chains, faked: the factory's creation code, which addresses have code, and what a Safe answers there. */
const CODE = '0x6080' as const;
function fakeClients(created: Partial<Record<ChainKey, string[]>>, modules: string[] = []): Clients {
  return ((chain: ChainKey) => ({
    getCode: async ({ address }: { address: string }) => (created[chain]?.includes(address.toLowerCase()) ? '0x60' : undefined),
    readContract: async ({ functionName }: { functionName: string }) => ({
      proxyCreationCode: CODE, VERSION: '1.4.1', getOwners: [W], getThreshold: 1n, nonce: 0n, getModulesPaginated: [modules, '0x0000000000000000000000000000000000000001'],
    } as Record<string, unknown>)[functionName],
  }) as unknown as PublicClient) as Clients;
}

describe('the desk\'s Safe checked at start, on every chain that keeps it', () => {
  const own = safeAddressFor('base', W, CODE);
  it('is the same address on each chain', () => expect(safeAddressFor('robinhood', W, CODE)).toBe(own));
  it('passes where it is created and the wallet\'s alone, and where it is not created yet', async () => {
    await expect(checkDeskSafe(fakeClients({ base: [own] }), deskOf(W, own))).resolves.toBeUndefined();
    await expect(checkDeskSafe(fakeClients({}), deskOf(W, own))).resolves.toBeUndefined();
  });
  it('refuses a Safe that is not the wallet\'s own, and one with a module other than the desk\'s role', async () => {
    await expect(checkDeskSafe(fakeClients({ base: [X] }), deskOf(W, X))).rejects.toThrow(/^Base: .*not the desk's own Safe/);
    await expect(checkDeskSafe(fakeClients({ base: [own], robinhood: [own] }, [X]), deskOf(W, own))).rejects.toThrow(/^Base: .*not the desk's own role module/);
    await expect(checkDeskSafe(fakeClients({ robinhood: [own] }, [X]), deskOf(W, own))).rejects.toThrow(/^Robinhood Chain: .*where the desk sets no role/);
  });
});
