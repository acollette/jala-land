import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { blockAtTime, servedChains } from './chain.js';
import { blockAt, fakeNode } from './testkit.js';
import { filesOf, parseConfig, parseFacts, parseRpc, placesFrom } from './config.js';
import { readFacts } from './land.js';

const TOKEN = '/owner/signer/tokens/owner.token';
const ok = { signer: { url: 'http://127.0.0.1:9471', tokenFile: '/x/owner.token' }, watchFrom: '2026-12-01' };

describe('the judge\'s configuration', () => {
  it('needs nothing: the signer on its port, the token where setup/signer.sh puts it, the watch from the first run', () => {
    expect(parseConfig({}, TOKEN)).toEqual({ signer: { url: 'http://127.0.0.1:9470', tokenFile: TOKEN }, watchFrom: null });
    expect(filesOf({ ownerDir: '/owner', landDir: '/land' }).ownerToken).toBe(TOKEN);
  });
  it('reads what the file sets', () => {
    expect(parseConfig(ok, TOKEN)).toEqual(ok);
  });
  it('refuses what would mislead it, with the field named', () => {
    expect(() => parseConfig({ signer: { url: 'http://example.com:9470' } }, TOKEN)).toThrow(/signer\.url/);
    expect(() => parseConfig({ signer: { tokenFile: 'owner.token' } }, TOKEN)).toThrow(/absolute/);
    expect(() => parseConfig({ watchFrom: 'yesterday' }, TOKEN)).toThrow(/watchFrom/);
    expect(() => parseConfig({ watchFrom: '2026-12-01T09:00' }, TOKEN)).toThrow(/watchFrom/); // no zone: whose 09:00?
    expect(parseConfig({ watchFrom: '2026-12-01T09:00:00Z' }, TOKEN).watchFrom).toBe('2026-12-01T09:00:00Z');
  });
  it('takes rpc.json\'s chains, and serves only the land\'s chains the registry knows by name and id', () => {
    const rpc = parseRpc({ base: 'https://mainnet.base.org', robinhood: 'https://x' });
    expect(() => parseRpc({ base: 'ws://x' })).toThrow(/http/);
    const s = servedChains([{ id: 8453, name: 'base' }, { id: 1, name: 'ethereum' }, { id: 7, name: 'base-sepolia' }], rpc);
    expect(s.chains).toEqual(['base']);
    expect(s.problems).toEqual(['rpc.json gives ethereum no address: nothing on it is valued', 'base-sepolia (7) is not a chain of the frozen registry: nothing on it is valued']);
  });
  it('takes absolute folders from the command line', () => {
    expect(placesFrom(['once', '--land', '/a', '--owner-dir', '/b'])).toEqual({ places: { landDir: '/a', ownerDir: '/b' }, rest: ['once'] });
    expect(() => placesFrom(['--land', 'land'])).toThrow(/absolute/);
  });
});

describe('the land\'s facts', () => {
  it('reads the repository\'s own facts through the land\'s way in', () => {
    const facts = readFacts(fileURLToPath(new URL('../../land', import.meta.url)));
    expect(facts.clock).toEqual({ timezone: 'Europe/Lisbon', dayClosesAt: '18:00', weekEndsOn: 4 });
    expect(facts.teams.map((t) => t.benchmark).sort()).toEqual(['aave-v3-usdc-base', 'hold-start-of-day']);
    expect(facts.chains.map((c) => c.name)).toEqual(['base', 'ethereum', 'arbitrum']);
  });
  it('refuses facts without the clock it needs', () => {
    expect(() => parseFacts({ clock: { timezone: 'Europe/Lisbon', dayClosesAt: '6pm' }, life: { weekEndsOn: 4 }, chains: [], teams: [] })).toThrow(/HH:MM/);
  });
});

describe('the block of an instant', () => {
  it('is the first block at or after it, found near the head', async () => {
    const { client, world } = fakeNode();
    world.now = Date.parse('2026-12-01T12:00:00Z');
    const asked: bigint[] = [];
    const watched = { ...client, getBlock: (a: { blockNumber: bigint }) => { asked.push(a.blockNumber); return client.getBlock(a); } } as typeof client;
    const at = Date.parse('2026-12-01T09:00:30Z');
    expect(await blockAtTime(watched, at)).toBe(blockAt(at) + 1n);
    expect(await blockAtTime(watched, world.now + 60_000)).toBe(blockAt(world.now));
    expect(asked.every((n) => n > blockAt(at) - 400n)).toBe(true);
  });
});
