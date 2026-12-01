import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_PLACES, filesOf, placesFrom, readChains, readConfig, readFacts, readTokens, type Places } from './load.js';
import { tempDir } from './testkit.js';

const OWNER = '0x2222222222222222222222222222222222222222';
const FACTS = { teams: [{ id: 'amm' }, { id: 'lend' }], chains: [{ id: 8453, name: 'base' }, { id: 1, name: 'ethereum' }] };

let dir: ReturnType<typeof tempDir>;
let places: Places;

/** A private file, as setup/signer.sh leaves it. */
function put(path: string, content: string, mode = 0o600): void {
  mkdirSync(join(path, '..'), { recursive: true, mode: 0o700 });
  writeFileSync(path, content);
  chmodSync(path, mode);
}

beforeEach(() => {
  dir = tempDir();
  places = { ownerDir: join(dir.path, 'owner'), landDir: join(dir.path, 'land') };
  const files = filesOf(places);
  put(files.facts, JSON.stringify(FACTS), 0o644);
  put(files.rpc, JSON.stringify({ base: 'https://base.example' }));
  put(files.config, JSON.stringify({ port: 9470, owner: OWNER, passphrase: { from: 'file', path: join(dir.path, 'owner', 'signer', 'passphrase') } }));
  for (const [name, c] of [['owner', 'o'], ['amm', 'a'], ['lend', 'l']] as const) put(join(files.tokenDir, `${name}.token`), `${c.repeat(64)}\n`);
});
afterEach(() => dir.remove());

describe('the places', () => {
  it('keeps the signer\'s files under the owner\'s folder and the RPC addresses beside them', () => {
    expect(filesOf({ ownerDir: '/o', landDir: '/l' })).toEqual({
      config: '/o/signer/config.json', keyDir: '/o/signer/keys', stateDir: '/o/signer/state', tokenDir: '/o/signer/tokens', rpc: '/o/rpc.json', facts: '/l/facts.json',
    });
  });

  it('takes the two folders from the command line, and the defaults otherwise', () => {
    expect(placesFrom(['amm'])).toEqual({ places: DEFAULT_PLACES, rest: ['amm'] });
    expect(placesFrom(['--land', '/l', 'amm', '--owner-dir', '/o'])).toEqual({ places: { ownerDir: '/o', landDir: '/l' }, rest: ['amm'] });
    expect(() => placesFrom(['--land'])).toThrow(/absolute/);
    expect(() => placesFrom(['--land', 'land'])).toThrow(/absolute/);
  });
});

describe('reading', () => {
  it('reads the configuration, the land\'s teams and chains, the chains served, and a token per team', () => {
    expect(readConfig(places).owner).toBe(OWNER);
    const facts = readFacts(places);
    expect(facts.teams).toEqual(['amm', 'lend']);
    expect(readChains(places, facts)).toEqual([{ id: 8453, name: 'base', rpcUrl: 'https://base.example' }]);
    expect(readTokens(places, facts.teams)).toEqual({ owner: 'o'.repeat(64), teams: { amm: 'a'.repeat(64), lend: 'l'.repeat(64) } });
  });

  it('says which file is missing or open to others', () => {
    expect(() => readTokens(places, ['amm', 'lend', 'third'])).toThrow(/no token for third/);
    chmodSync(join(filesOf(places).tokenDir, 'amm.token'), 0o644);
    expect(() => readTokens(places, ['amm'])).toThrow(/chmod 600/);
    expect(() => readConfig({ ...places, ownerDir: join(dir.path, 'nowhere') })).toThrow(/the configuration cannot be read/);
  });
});

describe('newkey', () => {
  it('makes a key for a team of the land once, then gives the same address and replaces nothing', () => {
    put(join(dir.path, 'owner', 'signer', 'passphrase'), 'a passphrase long enough\n');
    const run = (team: string) => execFileSync(join(import.meta.dirname, '../node_modules/.bin/tsx'), [join(import.meta.dirname, 'newkey.ts'), team, '--owner-dir', places.ownerDir, '--land', places.landDir], { encoding: 'utf8', stdio: 'pipe' });
    const first = run('amm');
    expect(first).toMatch(/^amm: 0x[0-9a-fA-F]{40} \(a new key\)\n$/);
    expect(run('amm')).toBe(first.replace('(a new key)', '(the key was there and is kept)'));
    expect(() => run('stranger')).toThrow(/stranger is no team of the land's facts/);
  }, 30_000);
});
