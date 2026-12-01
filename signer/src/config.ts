/**
 * What the signer is told, read strictly: a missing or odd field stops the start with a sentence that names it, and
 * nothing here ever echoes a token. Three sources, each holding what is its own: the signer's configuration (port,
 * owner, passphrase, receipt timeout), the land's facts (the teams it serves and the chains), and the owner's RPC
 * addresses (shared with the judge). Pure, except `privateFile`, which reads one file.
 */
import { readFileSync, statSync } from 'node:fs';
import { getAddress, isAddress, zeroAddress, type Address } from 'viem';

export interface Chain { id: number; name: string }

export interface ChainConfig extends Chain { rpcUrl: string }

export type PassphraseSource = { from: 'keychain' } | { from: 'file'; path: string };

export interface Config {
  port: number;
  passphrase: PassphraseSource;
  owner: Address;
  /** How long a sent transaction is waited for before the answer says its receipt is not known yet. */
  receiptTimeoutSec: number;
}

/** What the signer takes from the land's facts: the teams it serves, and the chains the land's wallets live on. */
export interface LandFacts { teams: string[]; chains: Chain[] }

/** One token for the owner and one per team. */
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
  else if (p['from'] === 'file') {
    const path = text(p, 'path', 'the configuration: "passphrase"');
    // A relative path would depend on where the signer was started from.
    if (!path.startsWith('/')) throw new Error('the configuration: "passphrase.path" must be an absolute path');
    passphrase = { from: 'file', path };
  } else throw new Error('the configuration: "passphrase.from" must be "keychain" or "file"');

  const wait = o['receiptTimeoutSec'] ?? 120;
  if (typeof wait !== 'number' || !(wait > 0)) throw new Error('the configuration: "receiptTimeoutSec" must be a positive number');

  return { port, passphrase, owner: getAddress(owner), receiptTimeoutSec: wait };
}

/** The teams and the chains of the land's facts.json; the rest of the facts is not the signer's. */
export function parseFacts(json: unknown): LandFacts {
  const o = record(json, 'the land\'s facts');
  const teamList = o['teams'];
  if (!Array.isArray(teamList) || teamList.length === 0) throw new Error('the land\'s facts name no team');
  const teams = teamList.map((t, i) => {
    const id = record(t, `the land's facts: team ${i}`)['id'];
    if (!isTeamId(id)) throw new Error(`the land's facts: team ${i} has an id the signer cannot use`);
    return id;
  });
  if (new Set(teams).size !== teams.length) throw new Error('the land\'s facts: two teams share an id');

  const chainList = o['chains'];
  if (!Array.isArray(chainList) || chainList.length === 0) throw new Error('the land\'s facts name no chain');
  const chains = chainList.map((x, i): Chain => {
    const c = record(x, `the land's facts: chain ${i}`);
    const id = c['id'];
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1) throw new Error(`the land's facts: chain ${i} needs a numeric "id"`);
    const name = text(c, 'name', `the land's facts: chain ${i}`);
    // A name made of digits would be read as an id.
    if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error(`the land's facts: chain ${i} has an odd "name"`);
    return { id, name };
  });
  if (new Set(chains.map((c) => c.id)).size !== chains.length || new Set(chains.map((c) => c.name)).size !== chains.length) {
    throw new Error('the land\'s facts: two chains share an id or a name');
  }
  return { teams, chains };
}

/**
 * The chains served: those of the land that rpc.json (`{ "<chain name>": "<url>" }`) gives an address. A chain left
 * out is not served; a name the land does not know is refused, since it is a typo or a chain the land never meant.
 */
export function servedChains(chains: readonly Chain[], json: unknown): ChainConfig[] {
  const o = record(json, 'rpc.json');
  for (const name of Object.keys(o)) if (!chains.some((c) => c.name === name)) throw new Error(`rpc.json: "${name}" is no chain of the land`);
  const served = chains.flatMap((c) => {
    if (o[c.name] === undefined) return [];
    const rpcUrl = text(o, c.name, 'rpc.json');
    if (!/^https?:\/\//.test(rpcUrl)) throw new Error(`rpc.json: "${c.name}" needs an http(s) address`);
    return [{ ...c, rpcUrl }];
  });
  if (served.length === 0) throw new Error('rpc.json gives no chain of the land an address');
  return served;
}

export function parseTokens(json: unknown): Tokens {
  const o = record(json, 'the tokens');
  const owner = text(o, 'owner', 'the tokens');
  const raw = record(o['teams'], 'the tokens: "teams"');
  const teams: Record<string, string> = {};
  for (const [team, token] of Object.entries(raw)) {
    if (!isTeamId(team)) throw new Error(`the tokens: "${team}" is not a team id`);
    if (typeof token !== 'string') throw new Error(`the tokens: the token of ${team} is missing`);
    teams[team] = token;
  }
  if (Object.keys(teams).length === 0) throw new Error('the tokens name no team');
  const all = [owner, ...Object.values(teams)];
  if (all.some((t) => t.length < MIN_TOKEN_LENGTH)) throw new Error(`the tokens: a token is shorter than ${MIN_TOKEN_LENGTH} characters`);
  // Two callers with one token could not be told apart.
  if (new Set(all).size !== all.length) throw new Error('the tokens: two tokens are the same');
  return { owner, teams };
}

/** Reads a file that holds a secret, and refuses one that other accounts of the machine could read. */
export function privateFile(path: string): string {
  if ((statSync(path).mode & 0o077) !== 0) throw new Error(`${path} can be read by other accounts: chmod 600 it first`);
  return readFileSync(path, 'utf8');
}
