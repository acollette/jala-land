/**
 * The issuer reads against the live chains, read-only. Not on an Anvil fork: B20 tokens and Base's policy registry are
 * native precompiles (their code is the single byte 0xef), which Anvil cannot run ("OpcodeNotFound", tried 2026-11-16),
 * so this file reads the public endpoints the registry lists. Run with the fork tests (`pnpm test:fork`): it needs the
 * network like them.
 */
import { erc20Abi, getAddress } from 'viem';
import { describe, expect, it } from 'vitest';
import { ASSET_LIST, ASSETS, CHAINS, assetOf, shareFactor, type ChainKey } from '@mm/registry';
import { makeClients } from './clients.js';
import { assetPerToken, issuerStops } from './issuer.js';

const clients = makeClients();
const tokensOn = (chain: ChainKey) => ASSET_LIST.flatMap((a) => (a.tokens[chain] ? [{ key: a.key, ...a.tokens[chain]! }] : []));

describe('the registry\'s tokens, read on the live chains', () => {
  it('every token on Base and Robinhood Chain has the registry\'s decimals; every scaled one answers its uiMultiplier', async () => {
    for (const chain of ['base', 'robinhood'] as const) {
      const client = clients(chain);
      for (const t of tokensOn(chain)) {
        expect([t.key, await client.readContract({ address: getAddress(t.address), abi: erc20Abi, functionName: 'decimals' })]).toEqual([t.key, t.decimals]);
        const per = await assetPerToken(client, chain, t.address);
        // A dividend raises it a little; a split multiplies it by the ratio the registry records (`splits`). Beyond a
        // few percent over that, the token has had a split the registry lacks.
        const sinceSplits = per / shareFactor(assetOf(t.key), Date.now());
        if (t.scaled) expect(sinceSplits, t.key).toBeGreaterThanOrEqual(1); else expect(per).toBe(1);
        if (t.scaled) expect(sinceSplits, t.key).toBeLessThan(1.1);
      }
    }
  }, 300_000);

  it('a B20 token\'s issuer, read through Base\'s policy registry: the wallet, an Aero pool and a router allowed, transfers running', async () => {
    const client = clients('base'), NVDAc = ASSETS.NVDA.tokens.base!.address;
    expect(CHAINS.base.b20PolicyRegistry).toBe('0x8453000000000000000000000000000000000002');
    const parties = [
      { label: 'a wallet', address: '0x00000000000000000000000000000000000de5c0' },
      { label: 'the Aero pool USDC/NVDAc', address: '0xF668e21993f0ACd7ab00BB1cFbAeD0df28A3C8EC' },
      { label: 'Uniswap SwapRouter02', address: '0x2626664c2603336E57B271c5C0b26F421741e481' },
    ] as const;
    expect(await issuerStops(client, 'base', NVDAc, parties)).toEqual({ paused: false, blocked: [] });
    expect(await issuerStops(client, 'base', ASSETS.USDC.tokens.base.address, parties)).toBeNull();
  });
});
