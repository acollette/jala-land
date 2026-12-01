/**
 * What the judge is told, read strictly: its configuration, the owner's RPC addresses and the land's facts. A missing or
 * odd field stops the judge with a sentence that names it. Pure, except `readJson` and `privateFile`, which read a file.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** The judge's configuration, every field optional in its file (config.example.json). */
export interface Config {
  signer: { url: string; tokenFile: string };
  /**
   * When the chain's logs begin to be searched for the owner's flows and the wallet's v4 positions: an ISO time, or a
   * date (YYYY-MM-DD, at 00:00 UTC). Null: the moment the judge first ran, which its state keeps.
   */
  watchFrom: string | null;
}

export const DEFAULT_SIGNER_URL = 'http://127.0.0.1:9470';

export interface Clock { timezone: string; dayClosesAt: string; weekEndsOn: number }
export interface Team { id: string; name: string; benchmark: string }
export interface LandChain { id: number; name: string }
/** The facts the judge reads; the rest of facts.json is not its own. */
export interface Facts { clock: Clock; chains: LandChain[]; teams: Team[] }

export interface Places {
  /** The owner's private folder: rpc.json, and judge/ with the configuration and the state. */
  ownerDir: string;
  /** The land's data folder: facts.json is read there, judge.json and verdicts.jsonl are written there. */
  landDir: string;
}
export const DEFAULT_PLACES: Places = { ownerDir: join(homedir(), '.jala-land-owner'), landDir: '/Users/Shared/jala-land/land' };

export function filesOf(p: Places) {
  return {
    config: join(p.ownerDir, 'judge', 'config.json'), state: join(p.ownerDir, 'judge', 'state.json'), rpc: join(p.ownerDir, 'rpc.json'),
    /** Where setup/signer.sh puts the owner's token for the signer. */
    ownerToken: join(p.ownerDir, 'signer', 'tokens', 'owner.token'),
    /** The owner's Zerion key, optional: without it nothing is asked of Zerion (zerion.ts). */
    zerionKey: join(p.ownerDir, 'zerion.key'),
  };
}

/** `--owner-dir <dir>` and `--land <dir>` taken out of a command line; what is left is returned as `rest`. */
export function placesFrom(args: readonly string[]): { places: Places; rest: string[] } {
  const places = { ...DEFAULT_PLACES }, rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!, flag = a === '--owner-dir' ? 'ownerDir' : a === '--land' ? 'landDir' : null;
    if (!flag) { rest.push(a); continue; }
    const value = args[++i];
    // A relative folder would depend on where the judge was started from.
    if (value === undefined || !value.startsWith('/')) throw new Error(`${a} needs an absolute folder`);
    places[flag] = value;
  }
  return { places, rest };
}

function record(x: unknown, what: string): Record<string, unknown> {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) throw new Error(`${what} must be an object`);
  return x as Record<string, unknown>;
}
function text(o: Record<string, unknown>, key: string, what: string): string {
  const v = o[key];
  if (typeof v !== 'string' || v.trim() === '') throw new Error(`${what}: "${key}" is missing`);
  return v;
}

/** The configuration file's fields over the defaults; `ownerToken`: the token file's default path (filesOf). */
export function parseConfig(json: unknown, ownerToken: string): Config {
  const o = record(json, 'the configuration'), s = record(o['signer'] ?? {}, 'the configuration: "signer"');
  const url = s['url'] === undefined ? DEFAULT_SIGNER_URL : text(s, 'url', 'the configuration: "signer"');
  // The owner's token goes with every request: never to anything but this machine.
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(url)) throw new Error('the configuration: "signer.url" must be http://127.0.0.1:<port>');
  const tokenFile = s['tokenFile'] === undefined ? ownerToken : text(s, 'tokenFile', 'the configuration: "signer"');
  if (!tokenFile.startsWith('/')) throw new Error('the configuration: "signer.tokenFile" must be an absolute path');
  const watchFrom = o['watchFrom'] === undefined ? null : text(o, 'watchFrom', 'the configuration');
  if (watchFrom !== null && (!/^\d{4}-\d{2}-\d{2}($|T.*(Z|[+-]\d{2}:\d{2})$)/.test(watchFrom) || Number.isNaN(Date.parse(watchFrom)))) throw new Error('the configuration: "watchFrom" must be a date (YYYY-MM-DD) or an ISO time with its zone');
  return { signer: { url, tokenFile }, watchFrom };
}

/** The configuration, from its file when there is one, else the defaults. */
export function readConfig(p: Places): Config {
  const f = filesOf(p);
  return parseConfig(existsSync(f.config) ? readJson(f.config, 'the configuration') : {}, f.ownerToken);
}

/** rpc.json, `{ "<chain name>": "<url>" }`: the address of each chain it names (the others are the judge's problems later). */
export function parseRpc(json: unknown): Record<string, string> {
  const o = record(json, 'rpc.json'), out: Record<string, string> = {};
  for (const name of Object.keys(o)) {
    const url = text(o, name, 'rpc.json');
    if (!/^https?:\/\//.test(url)) throw new Error(`rpc.json: "${name}" needs an http(s) address`);
    out[name] = url;
  }
  return out;
}

export function parseFacts(json: unknown): Facts {
  const o = record(json, 'the land\'s facts'), c = record(o['clock'], 'the land\'s facts: "clock"'), l = record(o['life'], 'the land\'s facts: "life"');
  const timezone = text(c, 'timezone', 'the land\'s facts: "clock"'), dayClosesAt = text(c, 'dayClosesAt', 'the land\'s facts: "clock"');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(dayClosesAt)) throw new Error('the land\'s facts: "clock.dayClosesAt" must be HH:MM');
  const weekEndsOn = l['weekEndsOn'];
  if (typeof weekEndsOn !== 'number' || !Number.isInteger(weekEndsOn) || weekEndsOn < 0 || weekEndsOn > 6) throw new Error('the land\'s facts: "life.weekEndsOn" must be a weekday, 0 to 6');
  if (!Array.isArray(o['chains'])) throw new Error('the land\'s facts name no chain');
  const chains = o['chains'].map((x, i): LandChain => {
    const r = record(x, `the land's facts: chain ${i}`), id = r['id'];
    if (typeof id !== 'number' || !Number.isSafeInteger(id)) throw new Error(`the land's facts: chain ${i} needs a numeric "id"`);
    return { id, name: text(r, 'name', `the land's facts: chain ${i}`) };
  });
  if (!Array.isArray(o['teams'])) throw new Error('the land\'s facts name no team');
  const teams = o['teams'].map((x, i): Team => {
    const r = record(x, `the land's facts: team ${i}`), what = `the land's facts: team ${i}`;
    return { id: text(r, 'id', what), name: text(r, 'name', what), benchmark: text(r, 'benchmark', what) };
  });
  return { clock: { timezone, dayClosesAt, weekEndsOn }, chains, teams };
}

export function readJson(path: string, what: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    throw new Error(`${what} cannot be read at ${path} (${(e as NodeJS.ErrnoException).code ?? 'not JSON'})`);
  }
}

/** Reads a file that holds a secret, and refuses one that other accounts of the machine could read. */
export function privateFile(path: string): string {
  if ((statSync(path).mode & 0o077) !== 0) throw new Error(`${path} can be read by other accounts: chmod 600 it first`);
  return readFileSync(path, 'utf8').trim();
}
