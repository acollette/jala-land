/**
 * The signer's configuration and its token file, read strictly: a missing or odd field stops the start with a sentence
 * that names it, and nothing here ever echoes a token. Pure, except `privateFile`, which reads one file.
 */
import { readFileSync, statSync } from 'node:fs';
import { getAddress, isAddress, zeroAddress, type Address } from 'viem';

export interface ChainConfig { id: number; name: string; rpcUrl: string }

export type PassphraseSource = { from: 'keychain' } | { from: 'file'; path: string };

export interface Config {
  port: number;
  stateDir: string;
  keyDir: string;
  tokenFile: string;
  passphrase: PassphraseSource;
  owner: Address;
  chains: ChainConfig[];
  /** How long a sent transaction is waited for before the answer says its receipt is not known yet. */
  receiptTimeoutSec: number;
}

/** One token for the owner and one per team. The teams the signer serves are the teams named here. */
export interface Tokens { owner: string; teams: Record<string, string> }

/** A team id goes into file names, URLs and a Keychain account: lower-case letters, digits and dashes only. */
export function isTeamId(x: unknown): x is string {
  return typeof x === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(x) && x !== 'owner';
}

const MIN_TOKEN_LENGTH = 32;

function record(x: unknown, what: string): Record<string, unknown> {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) throw new Error(`${what} must be an object`);
  return x as Record<string, unknown>;
}

function text(o: Record<string, unknown>, key: string, what: string): string {
  const v = o[key];
  if (typeof v !== 'string' || v.trim() === '') throw new Error(`${what}: "${key}" is missing`);
  return v;
}

function absolute(o: Record<string, unknown>, key: string, what: string): string {
  const v = text(o, key, what);
  // A relative path would depend on where the signer was started from.
  if (!v.startsWith('/')) throw new Error(`${what}: "${key}" must be an absolute path`);
  return v;
}

export function parseConfig(json: unknown): Config {
  const o = record(json, 'the configuration');
  const port = o['port'];
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error('the configuration: "port" must be a port number');

  const owner = o['owner'];
  if (typeof owner !== 'string' || !isAddress(owner)) throw new Error('the configuration: "owner" must be an address');
  // The example file holds the zero address; funds ordered back there would be burnt.
  if (getAddress(owner) === zeroAddress) throw new Error('the configuration: "owner" is still the zero address');

  const p = record(o['passphrase'], 'the configuration: "passphrase"');
  let passphrase: PassphraseSource;
  if (p['from'] === 'keychain') passphrase = { from: 'keychain' };
  else if (p['from'] === 'file') passphrase = { from: 'file', path: absolute(p, 'path', 'the configuration: "passphrase"') };
  else throw new Error('the configuration: "passphrase.from" must be "keychain" or "file"');

  const list = o['chains'];
  if (!Array.isArray(list) || list.length === 0) throw new Error('the configuration: "chains" must name at least one chain');
  const chains = list.map((x, i): ChainConfig => {
    const c = record(x, `the configuration: chain ${i}`);
    const id = c['id'];
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1) throw new Error(`the configuration: chain ${i} needs a numeric "id"`);
    const name = text(c, 'name', `the configuration: chain ${i}`).toLowerCase();
    // A name made of digits would be read as an id.
    if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error(`the configuration: chain ${i} has an odd "name"`);
    const rpcUrl = text(c, 'rpcUrl', `the configuration: chain ${i}`);
    if (!/^https?:\/\//.test(rpcUrl)) throw new Error(`the configuration: chain ${i} needs an http(s) "rpcUrl"`);
    return { id, name, rpcUrl };
  });
  if (new Set(chains.map((c) => c.id)).size !== chains.length || new Set(chains.map((c) => c.name)).size !== chains.length) {
    throw new Error('the configuration: two chains share an id or a name');
  }

  const wait = o['receiptTimeoutSec'] ?? 120;
  if (typeof wait !== 'number' || !(wait > 0)) throw new Error('the configuration: "receiptTimeoutSec" must be a positive number');

  return {
    port,
    stateDir: absolute(o, 'stateDir', 'the configuration'),
    keyDir: absolute(o, 'keyDir', 'the configuration'),
    tokenFile: absolute(o, 'tokenFile', 'the configuration'),
    passphrase,
    owner: getAddress(owner),
    chains,
    receiptTimeoutSec: wait,
  };
}

export function parseTokens(json: unknown): Tokens {
  const o = record(json, 'the token file');
  const owner = text(o, 'owner', 'the token file');
  const raw = record(o['teams'], 'the token file: "teams"');
  const teams: Record<string, string> = {};
  for (const [team, token] of Object.entries(raw)) {
    if (!isTeamId(team)) throw new Error(`the token file: "${team}" is not a team id`);
    if (typeof token !== 'string') throw new Error(`the token file: the token of ${team} is missing`);
    teams[team] = token;
  }
  if (Object.keys(teams).length === 0) throw new Error('the token file names no team');
  const all = [owner, ...Object.values(teams)];
  if (all.some((t) => t.length < MIN_TOKEN_LENGTH)) throw new Error(`the token file: a token is shorter than ${MIN_TOKEN_LENGTH} characters`);
  // Two callers with one token could not be told apart.
  if (new Set(all).size !== all.length) throw new Error('the token file: two tokens are the same');
  return { owner, teams };
}

/** Reads a file that holds a secret, and refuses one that other accounts of the machine could read. */
export function privateFile(path: string): string {
  if ((statSync(path).mode & 0o077) !== 0) throw new Error(`${path} can be read by other accounts: chmod 600 it first`);
  return readFileSync(path, 'utf8');
}
