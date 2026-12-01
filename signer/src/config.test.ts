import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isTeamId, parseConfig, parseFacts, parseTokens, servedChains } from './config.js';

const file = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as Record<string, unknown>;
const example = () => file('../config.example.json');
const OWNER = '0x2222222222222222222222222222222222222222';
const token = (c: string) => c.repeat(32);
const CHAINS = [{ id: 8453, name: 'base' }, { id: 1, name: 'ethereum' }];

describe('parseConfig', () => {
  it('reads the example once the owner\'s address is put in, and refuses it as it is', () => {
    expect(() => parseConfig(example())).toThrow(/still the zero address/);
    expect(parseConfig({ ...example(), owner: OWNER })).toEqual({ port: 9470, owner: OWNER, passphrase: { from: 'keychain' }, receiptTimeoutSec: 120 });
  });

  it('names what is missing or odd', () => {
    const good = { ...example(), owner: OWNER };
    expect(() => parseConfig({ ...good, port: '9470' })).toThrow(/"port"/);
    expect(() => parseConfig({ ...good, owner: '0x1234' })).toThrow(/"owner"/);
    expect(() => parseConfig({ ...good, passphrase: { from: 'file' } })).toThrow(/"path"/);
    expect(() => parseConfig({ ...good, passphrase: { from: 'file', path: 'pass' } })).toThrow(/absolute/);
    expect(() => parseConfig({ ...good, passphrase: { from: 'prompt' } })).toThrow(/keychain/);
    expect(() => parseConfig({ ...good, receiptTimeoutSec: 0 })).toThrow(/receiptTimeoutSec/);
  });
});

describe('parseFacts', () => {
  it('takes the teams and the chains of the land\'s own facts', () => {
    expect(parseFacts(file('../../land/facts.json'))).toEqual({
      teams: ['amm', 'lend'],
      chains: [{ id: 8453, name: 'base' }, { id: 1, name: 'ethereum' }, { id: 42161, name: 'arbitrum' }],
    });
  });

  it('refuses what the signer could not use', () => {
    const good = { teams: [{ id: 'amm' }], chains: CHAINS };
    expect(() => parseFacts({ ...good, teams: [] })).toThrow(/no team/);
    expect(() => parseFacts({ ...good, teams: [{ id: 'owner' }] })).toThrow(/team 0/);
    expect(() => parseFacts({ ...good, teams: [{ id: 'amm' }, { id: 'amm' }] })).toThrow(/share an id/);
    expect(() => parseFacts({ ...good, chains: [] })).toThrow(/no chain/);
    expect(() => parseFacts({ ...good, chains: [{ id: 1, name: 'a' }, { id: 1, name: 'b' }] })).toThrow(/share/);
    expect(() => parseFacts({ ...good, chains: [{ id: 1, name: '8453' }] })).toThrow(/odd "name"/);
  });
});

describe('servedChains', () => {
  it('serves the land\'s chains that rpc.json gives an address, and the example gives every chain of the land one', () => {
    expect(servedChains(CHAINS, { base: 'https://a.example' })).toEqual([{ id: 8453, name: 'base', rpcUrl: 'https://a.example' }]);
    const land = parseFacts(file('../../land/facts.json')).chains;
    expect(servedChains(land, file('../../setup/rpc.example.json')).map((c) => c.name)).toEqual(land.map((c) => c.name));
  });

  it('refuses a chain the land does not know, an odd address, and no chain at all', () => {
    expect(() => servedChains(CHAINS, { base: 'https://a.example', optimism: 'https://b.example' })).toThrow(/"optimism" is no chain/);
    expect(() => servedChains(CHAINS, { base: 'ftp://a.example' })).toThrow(/http/);
    expect(() => servedChains(CHAINS, {})).toThrow(/no chain/);
  });
});

describe('parseTokens', () => {
  it('reads the owner\'s token and one per team', () => {
    const tokens = parseTokens({ owner: token('o'), teams: { amm: token('a'), lend: token('l') } });
    expect(Object.keys(tokens.teams)).toEqual(['amm', 'lend']);
  });

  it('refuses a short token, a shared token, and a team that is not a team id, without repeating any token', () => {
    const bad = [
      { owner: 'short', teams: { amm: token('a') } },
      { owner: token('o'), teams: { amm: token('o') } },
      { owner: token('o'), teams: { owner: token('a') } },
      { owner: token('o'), teams: { 'Amm Team': token('a') } },
      { owner: token('o'), teams: {} },
    ];
    for (const json of bad) {
      let message = '';
      try {
        parseTokens(json);
      } catch (e) {
        message = (e as Error).message;
      }
      expect(message).toMatch(/^the tokens/);
      expect(message).not.toContain(token('o'));
      expect(message).not.toContain(token('a'));
    }
  });
});

describe('isTeamId', () => {
  it('takes plain lower-case names only', () => {
    expect(['amm', 'lending', 'team-2'].every(isTeamId)).toBe(true);
    expect(['owner', '', 'Amm', '../amm', 'a/b', 'a b', '2amm', 7].some(isTeamId)).toBe(false);
  });
});
