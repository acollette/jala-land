import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isTeamId, parseConfig, parseTokens } from './config.js';

const example = () => JSON.parse(readFileSync(new URL('../config.example.json', import.meta.url), 'utf8')) as Record<string, unknown>;
const OWNER = '0x2222222222222222222222222222222222222222';
const token = (c: string) => c.repeat(32);

describe('parseConfig', () => {
  it('reads the example once the owner\'s address is put in, and refuses it as it is', () => {
    expect(() => parseConfig(example())).toThrow(/still the zero address/);
    const config = parseConfig({ ...example(), owner: OWNER });
    expect(config.port).toBe(9470);
    expect(config.owner).toBe(OWNER);
    expect(config.passphrase).toEqual({ from: 'keychain' });
    expect(config.chains.map((c) => c.id)).toEqual([8453, 1, 42161]);
    expect(config.receiptTimeoutSec).toBe(120);
  });

  it('names what is missing or odd', () => {
    const good = { ...example(), owner: OWNER };
    expect(() => parseConfig({ ...good, port: '9470' })).toThrow(/"port"/);
    expect(() => parseConfig({ ...good, owner: '0x1234' })).toThrow(/"owner"/);
    expect(() => parseConfig({ ...good, stateDir: 'state' })).toThrow(/absolute/);
    expect(() => parseConfig({ ...good, passphrase: { from: 'file' } })).toThrow(/"path"/);
    expect(() => parseConfig({ ...good, passphrase: { from: 'prompt' } })).toThrow(/keychain/);
    expect(() => parseConfig({ ...good, chains: [] })).toThrow(/at least one chain/);
    expect(() => parseConfig({ ...good, chains: [{ id: 1, name: 'a', rpcUrl: 'https://a.example' }, { id: 1, name: 'b', rpcUrl: 'https://b.example' }] })).toThrow(/share/);
    expect(() => parseConfig({ ...good, chains: [{ id: 1, name: '8453', rpcUrl: 'https://a.example' }] })).toThrow(/odd "name"/);
    expect(() => parseConfig({ ...good, chains: [{ id: 1, name: 'a', rpcUrl: 'ftp://a.example' }] })).toThrow(/rpcUrl/);
  });
});

describe('parseTokens', () => {
  it('reads the owner\'s token and one per team', () => {
    const tokens = parseTokens({ owner: token('o'), teams: { amm: token('a'), lending: token('l') } });
    expect(Object.keys(tokens.teams)).toEqual(['amm', 'lending']);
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
      expect(message).toMatch(/^the token file/);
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
