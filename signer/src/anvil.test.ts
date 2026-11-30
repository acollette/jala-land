/**
 * The whole signer against a real node: a local Anvil started here on a free port, no fork, stopped at the end. The
 * key is made by the key store in a temporary directory and funded by Anvil's own cheat; nothing real is touched.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { pad, type Address, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rpcChain } from './chain.js';
import { SignerRefused, signerSend } from './client.js';
import type { Tokens } from './config.js';
import { keyStore, passphraseFile } from './keys.js';
import { listen, signerServer } from './server.js';
import { createService, type Service } from './service.js';
import { fileStore } from './store.js';
import { tempDir } from './testkit.js';

const ANVIL_CHAIN = 31337;
const hasAnvil = spawnSync('anvil', ['--version']).status === 0;

/** Sends msg.value on to the address given as the call data: an allowed contract told whom to pay. */
const FORWARDER_CODE: Hex = '0x6000600060006000346000355af100';
/** Reverts whatever it is asked. */
const REVERTER_CODE: Hex = '0x60006000fd';
const FORWARDER: Address = '0x00000000000000000000000000000000000f0a4d';
const REVERTER: Address = '0x00000000000000000000000000000000000bad00';

const tokens: Tokens = { owner: 'o'.repeat(40), teams: { amm: 'a'.repeat(40) } };
// Addresses nobody holds a key to after this line, and that have no code: a person's wallet, to the chain.
const owner = privateKeyToAccount(generatePrivateKey()).address;
const stranger = privateKeyToAccount(generatePrivateKey()).address;

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });
}

describe.skipIf(!hasAnvil)('the signer against a local Anvil', () => {
  let anvil: ChildProcess | undefined;
  let server: Server | undefined;
  let dir: ReturnType<typeof tempDir> | undefined;
  let rpcUrl = '';
  let service: Service;
  let self: Address;
  let send: ReturnType<typeof signerSend>;

  async function rpc<T>(method: string, params: unknown[] = []): Promise<T> {
    const response = await fetch(rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    const json = (await response.json()) as { result?: T; error?: { message: string } };
    if (json.error) throw new Error(json.error.message);
    return json.result as T;
  }
  const balance = async (a: Address) => BigInt(await rpc<Hex>('eth_getBalance', [a, 'latest']));

  beforeAll(async () => {
    try {
      rpcUrl = `http://127.0.0.1:${await freePort()}`;
      anvil = spawn('anvil', ['--host', '127.0.0.1', '--port', new URL(rpcUrl).port, '--chain-id', String(ANVIL_CHAIN), '--silent'], { stdio: 'ignore' });
      for (let i = 0; ; i++) {
        try {
          await rpc('eth_chainId');
          break;
        } catch (e) {
          if (i > 100) throw e;
          await new Promise((r) => setTimeout(r, 100));
        }
      }

      dir = tempDir();
      const passphrase = join(dir.path, 'passphrase');
      writeFileSync(passphrase, 'a passphrase for the anvil test\n', { mode: 0o600 });
      const keys = keyStore({ dir: join(dir.path, 'keys'), passphrase: passphraseFile(passphrase), cost: { N: 2 ** 10, r: 8, p: 1 } });
      self = await keys.create('amm');
      await rpc('anvil_setBalance', [self, '0x8ac7230489e80000']);
      await rpc('anvil_setCode', [FORWARDER, FORWARDER_CODE]);
      await rpc('anvil_setCode', [REVERTER, REVERTER_CODE]);

      service = createService({
        owner,
        teams: ['amm'],
        chains: [{ id: ANVIL_CHAIN, name: 'anvil', client: rpcChain({ id: ANVIL_CHAIN, name: 'anvil', rpcUrl, receiptTimeoutMs: 20_000, pollMs: 50 }) }],
        store: fileStore(join(dir.path, 'state')),
        account: (team) => keys.account(team),
        now: () => Math.floor(Date.now() / 1000),
      });
      server = signerServer({ service, tokens });
      send = signerSend({ url: `http://127.0.0.1:${await listen(server, 0)}`, team: 'amm', token: tokens.teams['amm']! });
    } catch (e) {
      // beforeAll failing must not leave a node behind.
      anvil?.kill();
      throw e;
    }
  }, 30_000);

  afterAll(async () => {
    try {
      if (server) await new Promise((r) => server!.close(r));
    } finally {
      anvil?.kill();
      dir?.remove();
    }
  });

  it('sends plain value to the owner, and it is mined', async () => {
    const hash = await send({ chain: ANVIL_CHAIN, to: owner, value: 10n ** 16n });
    const receipt = await rpc<{ status: Hex; from: Address; to: Address }>('eth_getTransactionReceipt', [hash]);
    expect(receipt.status).toBe('0x1');
    expect(receipt.from.toLowerCase()).toBe(self.toLowerCase());
    expect(await balance(owner)).toBe(10n ** 16n);
    expect(service.journal('amm').at(-1)).toMatchObject({ verdict: 'sent', hash });
  }, 30_000);

  it('refuses plain value to a stranger, and nothing leaves', async () => {
    const before = await rpc<Hex>('eth_getTransactionCount', [self, 'latest']);
    await expect(send({ chain: 'anvil', to: stranger, value: 10n ** 16n })).rejects.toThrow(SignerRefused);
    expect(await balance(stranger)).toBe(0n);
    expect(await rpc<Hex>('eth_getTransactionCount', [self, 'latest'])).toBe(before);
  }, 30_000);

  it('sees, in the node\'s own simulation, an allowed contract passing the value on to a stranger\'s wallet', async () => {
    expect(service.accept('amm', { chain: ANVIL_CHAIN, address: FORWARDER, label: 'a forwarder' })).toEqual({ ok: true });
    const to = (a: Address) => ({ chain: ANVIL_CHAIN, to: FORWARDER, data: pad(a, { size: 32 }), value: 10n ** 15n });

    const refusal = await send(to(stranger)).catch((e: unknown) => e);
    expect(refusal).toBeInstanceOf(SignerRefused);
    expect((refusal as SignerRefused).reason).toBe(`the call would pay the wallet ${stranger}, which is neither the team's nor the owner's`);
    expect(await balance(stranger)).toBe(0n);

    // The same contract paying the owner, or another contract, passes and is mined.
    const paid = await balance(owner);
    await send(to(owner));
    expect(await balance(owner)).toBe(paid + 10n ** 15n);
    await rpc('anvil_setCode', [stranger, '0x00']);
    await send(to(stranger));
    expect(await balance(stranger)).toBe(10n ** 15n);
  }, 30_000);

  it('refuses a call the simulation shows reverting, and one to a contract not in the book', async () => {
    const unknown = await send({ chain: ANVIL_CHAIN, to: REVERTER, data: '0x12345678' }).catch((e: unknown) => e);
    expect((unknown as SignerRefused).reason).toMatch(/is not allowed/);
    service.accept('amm', { chain: ANVIL_CHAIN, address: REVERTER, label: 'a reverter' });
    const reverting = await send({ chain: ANVIL_CHAIN, to: REVERTER, data: '0x12345678' }).catch((e: unknown) => e);
    expect((reverting as SignerRefused).reason).toBe('the call would revert: no reason given');
  }, 30_000);

  it('takes a contract as a proposal and a wallet not, by the code the node reports', async () => {
    const reason = 'A contract the test put there to be proposed.';
    expect(await service.propose('amm', { chain: ANVIL_CHAIN, address: REVERTER, label: 'again', reason })).toMatchObject({ ok: true });
    const fresh = privateKeyToAccount(generatePrivateKey()).address;
    expect(await service.propose('amm', { chain: ANVIL_CHAIN, address: fresh, label: 'a wallet', reason })).toMatchObject({ ok: false });
  }, 30_000);

  it('orders funds back to the owner', async () => {
    const before = await balance(owner);
    expect((await service.withdraw('amm', { chain: ANVIL_CHAIN, amount: 10n ** 17n })).kind).toBe('sent');
    expect(await balance(owner)).toBe(before + 10n ** 17n);
  }, 30_000);
});
