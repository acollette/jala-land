/**
 * The key store (owner 2026-11-30: each team's key lives in a separate signer the agents cannot read). One encrypted
 * file per team: scrypt turns the passphrase into the key of an AES-256-GCM box around the private key. The file can
 * be backed up as it is; without the passphrase it opens nothing.
 *
 * The raw key exists in two places only, both inside this module: where it is made and sealed, and where it is opened
 * and handed to viem's account. No function returns it, prints it or puts it in an error.
 */
import { execFile } from 'node:child_process';
import { createCipheriv, createDecipheriv, randomBytes, scrypt, type BinaryLike, type ScryptOptions } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getAddress, isAddress, isHex, type Address, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts';
import { isTeamId, privateFile, type PassphraseSource } from './config.js';

/** Where the passphrase of a team's key file comes from. */
export interface Passphrase { of(team: string): Promise<string> }

const MIN_PASSPHRASE_LENGTH = 16;

/** A passphrase as a file or the Keychain gives it: its one line, and long enough. */
function checked(output: string): string {
  const passphrase = output.replace(/\r?\n$/, '');
  if (passphrase.length < MIN_PASSPHRASE_LENGTH) throw new Error(`the passphrase is shorter than ${MIN_PASSPHRASE_LENGTH} characters`);
  return passphrase;
}

/** One file holding the passphrase of every team, for tests and for machines without a Keychain. */
export function passphraseFile(path: string): Passphrase {
  return { of: async () => checked(privateFile(path)) };
}

export const KEYCHAIN_SERVICE = 'jala-land-signer';

export type Run = (file: string, args: readonly string[]) => Promise<string>;

const security: Run = (file, args) =>
  new Promise((resolve, reject) => {
    execFile(file, [...args], { encoding: 'utf8' }, (error, stdout) => {
      // The command's own error may quote its arguments; it holds no secret, but the sentence below says enough.
      if (error) reject(new Error('the Keychain did not give the passphrase (is the item there, and is this the owner\'s session?)'));
      else resolve(stdout);
    });
  });

/** The macOS Keychain of the account the signer runs under: service `jala-land-signer`, account = the team id. */
export function passphraseKeychain(run: Run = security): Passphrase {
  return {
    async of(team) {
      if (!isTeamId(team)) throw new Error('not a team id');
      return checked(await run('/usr/bin/security', ['find-generic-password', '-s', KEYCHAIN_SERVICE, '-a', team, '-w']));
    },
  };
}

export function passphraseFrom(source: PassphraseSource): Passphrase {
  return source.from === 'keychain' ? passphraseKeychain() : passphraseFile(source.path);
}

/** What is written to disk. Nothing in it is secret without the passphrase; the address is there to be read freely. */
interface KeyFile {
  version: 1;
  team: string;
  address: Address;
  kdf: { name: 'scrypt'; N: number; r: number; p: number; salt: Hex };
  cipher: { name: 'aes-256-gcm'; nonce: Hex; tag: Hex; text: Hex };
}

/** scrypt's cost. 2^17 with r = 8 is about 128 MB and a fraction of a second: paid once, when the signer starts. */
const SCRYPT = { N: 2 ** 17, r: 8, p: 1 } as const;

function stretch(passphrase: string, salt: BinaryLike, cost: { N: number; r: number; p: number }): Promise<Buffer> {
  const options: ScryptOptions = { ...cost, maxmem: 256 * cost.N * cost.r };
  return new Promise((resolve, reject) => scrypt(passphrase, salt, 32, options, (e, key) => (e ? reject(e) : resolve(key))));
}

const hex = (b: Buffer): Hex => `0x${b.toString('hex')}`;
const bytes = (h: Hex): Buffer => Buffer.from(h.slice(2), 'hex');

/** Bound into the box, so that a file renamed to another team, or with its address edited, does not open. */
const bound = (team: string, address: Address) => Buffer.from(`jala-land-signer:1:${team}:${address}`);

async function seal(team: string, passphrase: string, cost: { N: number; r: number; p: number }): Promise<KeyFile> {
  const key = generatePrivateKey();
  const address = privateKeyToAccount(key).address;
  const salt = randomBytes(32);
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', await stretch(passphrase, salt, cost), nonce);
  cipher.setAAD(bound(team, address));
  const text = Buffer.concat([cipher.update(bytes(key)), cipher.final()]);
  return {
    version: 1,
    team,
    address,
    kdf: { name: 'scrypt', ...cost, salt: hex(salt) },
    cipher: { name: 'aes-256-gcm', nonce: hex(nonce), tag: hex(cipher.getAuthTag()), text: hex(text) },
  };
}

async function open(file: KeyFile, team: string, passphrase: string): Promise<PrivateKeyAccount> {
  const decipher = createDecipheriv('aes-256-gcm', await stretch(passphrase, bytes(file.kdf.salt), file.kdf), bytes(file.cipher.nonce));
  decipher.setAAD(bound(team, file.address));
  decipher.setAuthTag(bytes(file.cipher.tag));
  let account: PrivateKeyAccount;
  try {
    account = privateKeyToAccount(hex(Buffer.concat([decipher.update(bytes(file.cipher.text)), decipher.final()])));
  } catch {
    throw new Error(`the key of ${team} does not open: a wrong passphrase, or a file that was changed`);
  }
  if (account.address !== file.address) throw new Error(`the key of ${team} is not the key of the address its file names`);
  return account;
}

function parse(json: string, team: string): KeyFile {
  const bad = new Error(`the key file of ${team} cannot be read`);
  let f: Partial<KeyFile>;
  try {
    f = JSON.parse(json) as Partial<KeyFile>;
  } catch {
    throw bad;
  }
  const { kdf, cipher } = f;
  const whole = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n > 0;
  if (f.version !== 1 || f.team !== team || typeof f.address !== 'string' || !isAddress(f.address)) throw bad;
  if (!kdf || kdf.name !== 'scrypt' || !whole(kdf.N) || !whole(kdf.r) || !whole(kdf.p) || !isHex(kdf.salt)) throw bad;
  if (!cipher || cipher.name !== 'aes-256-gcm' || !isHex(cipher.nonce) || !isHex(cipher.tag) || !isHex(cipher.text)) throw bad;
  return { version: 1, team, address: getAddress(f.address), kdf, cipher };
}

export interface Keys {
  /** Makes a team's key and returns its address, the only thing about it that ever leaves. Never replaces a key. */
  create(team: string): Promise<Address>;
  /** The address, read from the file without the passphrase. */
  address(team: string): Address;
  /** The account that signs. Opened once and kept: the passphrase is asked for at most once per team. */
  account(team: string): Promise<PrivateKeyAccount>;
}

export function keyStore(o: { dir: string; passphrase: Passphrase; cost?: { N: number; r: number; p: number } }): Keys {
  const opened = new Map<string, Promise<PrivateKeyAccount>>();
  const path = (team: string) => {
    if (!isTeamId(team)) throw new Error('not a team id');
    return join(o.dir, `${team}.key.json`);
  };
  const read = (team: string) => parse(readFileSync(path(team), 'utf8'), team);

  return {
    async create(team) {
      const file = path(team);
      if (existsSync(file)) throw new Error(`the key of ${team} already exists`);
      mkdirSync(o.dir, { recursive: true, mode: 0o700 });
      const sealed = await seal(team, await o.passphrase.of(team), o.cost ?? SCRYPT);
      // 'wx' fails on an existing file: a key that holds funds is never written over.
      writeFileSync(file, `${JSON.stringify(sealed, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
      chmodSync(file, 0o600);
      return sealed.address;
    },
    address: (team) => read(team).address,
    account(team) {
      let account = opened.get(team);
      if (!account) {
        account = (async () => open(read(team), team, await o.passphrase.of(team)))();
        opened.set(team, account);
        // A failure is not kept: the owner may fix the passphrase and the next call tries again.
        account.catch(() => opened.delete(team));
      }
      return account;
    },
  };
}
