/**
 * The judge's whole reading, on a fake node and a fake signer, in temporary folders: the owner's deposit found in the
 * logs, a day judged at its close, the 75 % pause asked once, a close missed while the judge was stopped.
 */
import { chmodSync, copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeAbiParameters, pad, toEventSelector } from 'viem';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ASSET_LIST, AAVE_V3 } from './frozen.js';
import { blockAt, fakeFetch, fakeNode, tempDir, type World } from './testkit.js';
import { tick } from './tick.js';

const OWNER = '0x00000000000000000000000000000000000000aa', W = '0x00000000000000000000000000000000000000bb';
const base = (key: string) => ASSET_LIST.find((a) => a.key === key)!;
const USDC = base('USDC').tokens.base!.address.toLowerCase();
const feedOf = (key: string) => { const p = key === 'USDC' ? { feed: '0x7e860098F58bBFC8648a4311b374B1D669a2bc6B' } : base(key).price as { feed: string }; return p.feed.toLowerCase(); };

let dir: ReturnType<typeof tempDir>, world: World, places: { ownerDir: string; landDir: string }, asked: string[];
let ethUsd = 2000, pausedNow = false, ownerKnown = true, zerion: { status?: number; body: unknown } | undefined;

function run(iso: string) {
  world.now = Date.parse(iso);
  const { client } = node;
  return tick({ places, now: () => world.now, clients: () => () => client, fetcher });
}
let node: ReturnType<typeof fakeNode>;
const fetcher = fakeFetch((url, init) => {
  if (url.startsWith('https://api.hyperliquid.xyz')) return { body: {} };
  if (url.startsWith('https://api.zerion.io/')) { asked.push('zerion'); return zerion; }
  asked.push(`${init?.method} ${new URL(url).pathname}`);
  if (url.endsWith('/v1/owner/address')) return ownerKnown ? { body: { owner: OWNER } } : { status: 404, body: { error: 'no such route' } };
  if (url.endsWith('/v1/amm/address')) return { body: { address: W } };
  if (url.endsWith('/v1/amm/book')) return { body: { paused: pausedNow, entries: [] } };
  if (url.includes('/v1/owner/journal')) return { body: { lines: [] } };
  if (url.endsWith('/v1/owner/pause')) { pausedNow = true; return { body: { paused: true } }; }
  return { status: 404, body: { error: 'no such team' } };
});
const lines = () => readFileSync(join(places.landDir, 'verdicts.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
const judged = () => JSON.parse(readFileSync(join(places.landDir, 'judge.json'), 'utf8')) as { teams: Record<string, Record<string, unknown>> };

beforeEach(() => {
  dir = tempDir();
  places = { ownerDir: join(dir.path, 'owner'), landDir: join(dir.path, 'land') };
  mkdirSync(join(places.ownerDir, 'judge'), { recursive: true });
  mkdirSync(places.landDir);
  copyFileSync(fileURLToPath(new URL('../../land/facts.json', import.meta.url)), join(places.landDir, 'facts.json'));
  // The token where setup/signer.sh puts it, so the configuration need not name it.
  const tokenFile = join(places.ownerDir, 'signer', 'tokens', 'owner.token');
  mkdirSync(join(places.ownerDir, 'signer', 'tokens'), { recursive: true });
  writeFileSync(tokenFile, 'o'.repeat(40));
  chmodSync(tokenFile, 0o600);
  writeFileSync(join(places.ownerDir, 'rpc.json'), JSON.stringify({ base: 'http://fake.invalid' }));
  // The watch starts before the judge's first run, to find a deposit made just before it.
  writeFileSync(join(places.ownerDir, 'judge', 'config.json'), JSON.stringify({ watchFrom: '2026-11-30' }));
  asked = [];
  ethUsd = 2000;
  pausedNow = false;
  ownerKnown = true;
  zerion = undefined;
  node = fakeNode();
  world = node.world;
  world.calls[`${feedOf('USDC')}:latestRoundData`] = () => [1n, 99_990_000n, 0n, 0n, 1n];
  world.calls[`${feedOf('WETH')}:latestRoundData`] = () => [1n, BigInt(Math.round(ethUsd * 1e8)), 0n, 0n, 1n];
  world.calls[`${AAVE_V3.base!.pool.toLowerCase()}:getReserveNormalizedIncome`] = () => 11n * 10n ** 26n;
  // The owner sent 100 USDC and 0.01 ETH to the wallet an hour before the judge first looks.
  const deposit = blockAt(Date.parse('2026-11-30T17:00:00Z'));
  world.logs.push({ address: USDC, topics: [toEventSelector('Transfer(address,address,uint256)'), pad(OWNER), pad(W)], data: encodeAbiParameters([{ type: 'uint256' }], [100_000_000n]), block: deposit });
  world.balances[`${USDC}:${W}`] = 100_000_000n;
  world.wei[W] = 10n ** 16n;
});
afterEach(() => dir.remove());

describe('the judge\'s reading', () => {
  it('finds the deposit, judges the day at its close, and reports what it cannot see', async () => {
    const first = await run('2026-11-30T18:00:05Z');
    expect(first.lines).toBe(0); // nothing before the judge's first reading is judged
    let j = judged().teams;
    expect(j['amm']).toMatchObject({ address: W, paused: false, funded: expect.closeTo(99.99 + 20, 6), value: expect.closeTo(99.99 + 20, 6) });
    expect(j['amm']!['benchmark']).toEqual({ kind: 'hold-start-of-day', name: 'holding what the wallet held at the start of the day' });
    expect(j['amm']!['problems']).toContain('rpc.json gives ethereum no address: nothing on it is valued');
    expect(j['lend']).toMatchObject({ address: null, value: null, positions: [] });

    // The wallet earns a dollar while ETH rises: the running day, then the verdict at the close.
    ethUsd = 2100;
    world.balances[`${USDC}:${W}`] = 101_000_000n;
    await run('2026-12-01T09:00:00Z');
    expect(lines().at(-1)).toMatchObject({ team: 'amm', day: '2026-12-01', verdict: null });
    ethUsd = 2200;
    await run('2026-12-01T18:00:03Z');
    const day = lines().filter((l) => l['team'] === 'amm' && l['day'] === '2026-12-01').at(-1)!;
    expect(day['return']).toBeCloseTo((101 * 0.9999 + 22) / (100 * 0.9999 + 20) - 1, 9);
    expect(day['benchmark']).toBeCloseTo((100 * 0.9999 + 22) / (100 * 0.9999 + 20) - 1, 9);
    expect(day['verdict']).toBe('positive');
    expect(lines().find((l) => l['team'] === 'lend' && l['day'] === '2026-12-01')).toMatchObject({ return: null, verdict: null });
    j = judged().teams;
    expect(j['amm']!['series']).toHaveLength(3);
    expect(j['amm']!['funded']).toBeCloseTo(119.99, 6); // ETH's rise is no deposit
  });

  it('asks the signer to pause a team under 75 % of what the owner put in, once', async () => {
    await run('2026-11-30T18:00:05Z');
    world.balances[`${USDC}:${W}`] = 10_000_000n;
    await run('2026-11-30T19:00:00Z');
    await run('2026-11-30T20:00:00Z');
    expect(asked.filter((a) => a === 'POST /v1/owner/pause')).toHaveLength(1);
    expect(judged().teams['amm']!['paused']).toBe(true);
  });

  it('judges a close it missed from the readings kept, and leaves one it cannot without a verdict', async () => {
    await run('2026-11-30T18:00:05Z');
    await run('2026-12-01T17:40:00Z');
    world.balances[`${USDC}:${W}`] = 102_000_000n;
    await run('2026-12-02T09:00:00Z'); // stopped from before the close of the 1st to after it
    const l = lines();
    expect(l.findLast((x) => x['team'] === 'amm' && x['day'] === '2026-12-01')).toMatchObject({ verdict: 'negative', benchmark: 0, return: 0, startUsd: expect.any(Number) });
    await run('2026-12-03T19:00:00Z');
    expect(lines().findLast((x) => x['team'] === 'amm' && x['day'] === '2026-12-02')).toMatchObject({ return: null, verdict: null, startUsd: null });
  });

  it('runs with no configuration file, watching from its first run', async () => {
    rmSync(join(places.ownerDir, 'judge', 'config.json'));
    await run('2026-11-30T18:00:05Z');
    const amm = judged().teams['amm']!;
    expect(amm).toMatchObject({ address: W, funded: expect.closeTo(20, 6) }); // the earlier USDC deposit is before the watch
    expect(JSON.parse(readFileSync(join(places.ownerDir, 'judge', 'state.json'), 'utf8')).startedAt).toBe('2026-11-30T18:00:05.000Z');
  });

  it('knows no flow, and so no value to judge, while the signer does not give the owner\'s address', async () => {
    ownerKnown = false;
    await run('2026-11-30T18:00:05Z');
    const amm = judged().teams['amm']!;
    expect(amm).toMatchObject({ value: null, funded: null });
    expect((amm['problems'] as string[]).some((p) => p.startsWith('the owner\'s address is not known, so neither are his flows'))).toBe(true);
  });

  it('values nothing on a chain whose logs it could not search', async () => {
    world.down.add('eth_getLogs');
    await run('2026-11-30T18:00:05Z');
    const amm = judged().teams['amm']!;
    expect(amm['value']).toBeNull();
    expect((amm['problems'] as string[]).some((p) => p.startsWith('the logs of Base could not be searched'))).toBe(true);
  });

  it('asks Zerion, when the owner gave a key, for what it cannot value itself, and marks it; without Zerion that value is unknown', async () => {
    const keyFile = join(places.ownerDir, 'zerion.key');
    writeFileSync(keyFile, 'k');
    chmodSync(keyFile, 0o600);
    const held = (type: string, dapp: string | null, symbol: string, address: string | null, quantity: number, value: number) => ({
      attributes: { position_type: type, quantity: { float: quantity }, value, fungible_info: { symbol, implementations: [{ chain_id: 'base', address }] } },
      relationships: { chain: { data: { id: 'base' } }, ...(dapp ? { dapp: { data: { id: dapp } } } : {}) },
    });
    // The wallet's USDC and ETH, which the judge reads itself, and 40 USDC in a Morpho vault, which it does not.
    zerion = { body: { data: [held('wallet', null, 'USDC', USDC, 100, 99.9), held('wallet', null, 'ETH', null, 0.01, 20), held('deposit', 'morpho', 'USDC', USDC, 40, 39.96)] } };
    await run('2026-11-30T18:00:05Z');
    let amm = judged().teams['amm']!;
    expect(amm['value']).toBeCloseTo(99.99 + 20 + 40 * 0.9999, 6);
    expect(amm['fromZerion']).toBe(1);
    expect(amm['positions']).toContainEqual({ chain: 'base', protocol: 'morpho', what: 'USDC deposit', amount: 40, usd: expect.closeTo(40 * 0.9999, 9), source: 'zerion' });
    expect((amm['positions'] as { source: string }[]).filter((p) => p.source === 'judge')).toHaveLength(2);

    zerion = { status: 429, body: {} };
    await run('2026-11-30T19:00:00Z');
    amm = judged().teams['amm']!;
    expect(amm['value']).toBeNull();
    expect((amm['problems'] as string[]).some((p) => p.startsWith('Zerion did not answer, and the last value leaned on it'))).toBe(true);
    expect(asked.filter((a) => a === 'zerion')).toHaveLength(2);
  });

  it('asks nothing of Zerion with a key other accounts can read, and says so', async () => {
    writeFileSync(join(places.ownerDir, 'zerion.key'), 'k');
    chmodSync(join(places.ownerDir, 'zerion.key'), 0o644);
    await run('2026-11-30T18:00:05Z');
    const amm = judged().teams['amm']!;
    expect(amm['value']).toBeCloseTo(99.99 + 20, 6);
    expect(amm['problems']).toContain('zerion.key cannot be read, or other accounts can read it (chmod 600): nothing is asked of Zerion');
    expect(asked).not.toContain('zerion');
  });
});
