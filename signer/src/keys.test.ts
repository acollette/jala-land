import { chmodSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { recoverMessageAddress } from 'viem';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { KEYCHAIN_SERVICE, keyStore, passphraseFile, passphraseKeychain, type Passphrase } from './keys.js';
import { tempDir } from './testkit.js';

const PASSPHRASE = 'a passphrase long enough for a test';
/** Light on purpose: the real cost would spend a second and 128 MB per key in every test. */
const cost = { N: 2 ** 10, r: 8, p: 1 };
const fixed = (passphrase: string): Passphrase => ({ of: async () => passphrase });

let dir: ReturnType<typeof tempDir>;
beforeEach(() => (dir = tempDir()));
afterEach(() => dir.remove());

const store = (passphrase = PASSPHRASE) => keyStore({ dir: dir.path, passphrase: fixed(passphrase), cost });
const keyFile = (team: string) => join(dir.path, `${team}.key.json`);

describe('the key store', () => {
  it('makes a key, gives only its address, and signs with it afterwards', async () => {
    const address = await store().create('amm');
    expect(store().address('amm')).toBe(address);
    // A new store: the key comes back from the file and the passphrase, not from memory.
    const account = await store().account('amm');
    expect(account.address).toBe(address);
    const signature = await account.signMessage({ message: 'hello' });
    expect(await recoverMessageAddress({ message: 'hello', signature })).toBe(address);
  });

  it('writes a file only its owner can read, random each time, with nothing in it that opens without the passphrase', async () => {
    await store().create('amm');
    await store().create('lending');
    expect(statSync(keyFile('amm')).mode & 0o777).toBe(0o600);
    const a = JSON.parse(readFileSync(keyFile('amm'), 'utf8')) as { kdf: { name: string; salt: string }; cipher: { name: string; nonce: string; text: string } };
    const b = JSON.parse(readFileSync(keyFile('lending'), 'utf8')) as typeof a;
    expect(a.kdf.name).toBe('scrypt');
    expect(a.cipher.name).toBe('aes-256-gcm');
    expect(a.kdf.salt).not.toBe(b.kdf.salt);
    expect(a.cipher.nonce).not.toBe(b.cipher.nonce);
    expect(a.cipher.text).toMatch(/^0x[0-9a-f]{64}$/);
    expect(readFileSync(keyFile('amm'), 'utf8')).not.toContain(PASSPHRASE);
  });

  it('does not open with a wrong passphrase, and does not say the passphrase it was given', async () => {
    await store().create('amm');
    const wrong = 'another passphrase, just as long';
    const error = await store(wrong).account('amm').catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(/does not open/);
    expect((error as Error).message).not.toContain(wrong);
  });

  it('tries again after a failure instead of keeping it', async () => {
    await store().create('amm');
    let passphrase = 'the wrong one, to begin with';
    const keys = keyStore({ dir: dir.path, passphrase: { of: async () => passphrase }, cost });
    await expect(keys.account('amm')).rejects.toThrow(/does not open/);
    passphrase = PASSPHRASE;
    expect((await keys.account('amm')).address).toBe(keys.address('amm'));
  });

  it('never writes over a key', async () => {
    const address = await store().create('amm');
    await expect(store().create('amm')).rejects.toThrow(/already exists/);
    expect(store().address('amm')).toBe(address);
  });

  it('does not open one team\'s file as another\'s, nor a file whose address was edited', async () => {
    await store().create('amm');
    const other = await store().create('lending');
    const file = JSON.parse(readFileSync(keyFile('amm'), 'utf8')) as { team: string; address: string };
    // Renamed only: the file still says whose it is.
    renameSync(keyFile('amm'), join(dir.path, 'stolen.key.json'));
    writeFileSync(join(dir.path, 'stolen.key.json'), JSON.stringify(file));
    await expect(store().account('stolen')).rejects.toThrow(/cannot be read/);
    // Renamed and relabelled: the team is bound into the box, so it does not open.
    writeFileSync(join(dir.path, 'stolen.key.json'), JSON.stringify({ ...file, team: 'stolen' }));
    await expect(store().account('stolen')).rejects.toThrow(/does not open/);
    writeFileSync(keyFile('amm'), JSON.stringify({ ...file, address: other }));
    await expect(store().account('amm')).rejects.toThrow(/does not open/);
  });

  it('takes no team id that could leave the key directory', async () => {
    await expect(store().create('../amm')).rejects.toThrow(/not a team id/);
    await expect(store().create('owner')).rejects.toThrow(/not a team id/);
  });
});

describe('the passphrase', () => {
  it('comes from a file only its owner can read, without its last newline', async () => {
    const path = join(dir.path, 'passphrase');
    writeFileSync(path, `${PASSPHRASE}\n`, { mode: 0o600 });
    expect(await passphraseFile(path).of('amm')).toBe(PASSPHRASE);
    chmodSync(path, 0o644);
    await expect(passphraseFile(path).of('amm')).rejects.toThrow(/chmod 600/);
  });

  it('is refused when too short to protect anything', async () => {
    const path = join(dir.path, 'passphrase');
    writeFileSync(path, 'short\n', { mode: 0o600 });
    await expect(passphraseFile(path).of('amm')).rejects.toThrow(/shorter than/);
  });

  it('is asked from the Keychain under the signer\'s own service, one item per team', async () => {
    // The command is replaced: no test opens the real Keychain.
    const asked: { file: string; args: readonly string[] }[] = [];
    const keychain = passphraseKeychain(async (file, args) => {
      asked.push({ file, args });
      return `${PASSPHRASE}\n`;
    });
    expect(await keychain.of('lending')).toBe(PASSPHRASE);
    expect(KEYCHAIN_SERVICE).toBe('jala-land-signer');
    expect(asked).toEqual([{ file: '/usr/bin/security', args: ['find-generic-password', '-s', 'jala-land-signer', '-a', 'lending', '-w'] }]);
    await expect(keychain.of('amm; rm')).rejects.toThrow(/not a team id/);
  });
});
