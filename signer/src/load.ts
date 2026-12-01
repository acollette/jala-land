/**
 * Where the signer's files are, and their reading. The owner's side is one private folder (`~/.jala-land-owner`):
 * `rpc.json` there is shared with the judge, and `signer/` is the signer's own. The land's facts are read from the
 * land's folder. setup/signer.sh makes all of it; nothing here writes.
 */
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseConfig, parseFacts, parseTokens, privateFile, servedChains, type ChainConfig, type Config, type LandFacts, type Tokens } from './config.js';

export interface Places {
  /** The owner's private folder. */
  ownerDir: string;
  /** The land's data folder, where facts.json is. */
  landDir: string;
}

export const DEFAULT_PLACES: Places = { ownerDir: join(homedir(), '.jala-land-owner'), landDir: '/Users/Shared/jala-land/land' };

/** Every file the signer reads or writes, from its two places. */
export function filesOf(p: Places) {
  const own = join(p.ownerDir, 'signer');
  return {
    config: join(own, 'config.json'),
    keyDir: join(own, 'keys'),
    stateDir: join(own, 'state'),
    /** `owner.token` and `<team>.token`, one token per file. */
    tokenDir: join(own, 'tokens'),
    rpc: join(p.ownerDir, 'rpc.json'),
    facts: join(p.landDir, 'facts.json'),
  };
}

/** `--owner-dir <dir>` and `--land <dir>` taken out of a command line; what is left is returned as `rest`. */
export function placesFrom(args: readonly string[]): { places: Places; rest: string[] } {
  const places = { ...DEFAULT_PLACES };
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    const flag = a === '--owner-dir' ? 'ownerDir' : a === '--land' ? 'landDir' : null;
    if (!flag) {
      rest.push(a);
      continue;
    }
    const value = args[++i];
    // A relative folder would depend on where the signer was started from.
    if (value === undefined || !value.startsWith('/')) throw new Error(`${a} needs an absolute folder`);
    places[flag] = value;
  }
  return { places, rest };
}

const json = (path: string, what: string): unknown => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    throw new Error(`${what} cannot be read at ${path} (${(e as NodeJS.ErrnoException).code ?? 'not JSON'})`);
  }
};

export const readConfig = (p: Places): Config => parseConfig(json(filesOf(p).config, 'the configuration'));
export const readFacts = (p: Places): LandFacts => parseFacts(json(filesOf(p).facts, 'the land\'s facts'));
export const readChains = (p: Places, facts: LandFacts): ChainConfig[] => servedChains(facts.chains, json(filesOf(p).rpc, 'rpc.json'));

/** The owner's token and the token of each team of the land, each from its own file, readable by the owner alone. */
export function readTokens(p: Places, teams: readonly string[]): Tokens {
  const dir = filesOf(p).tokenDir;
  const token = (name: string) => {
    try {
      return privateFile(join(dir, `${name}.token`)).trim();
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      throw new Error(code === 'ENOENT' ? `there is no token for ${name} in ${dir} (setup/signer.sh makes it)` : (e as Error).message);
    }
  };
  return parseTokens({ owner: token('owner'), teams: Object.fromEntries(teams.map((t) => [t, token(t)])) });
}
