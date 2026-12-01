import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { encodeFunctionData, parseAbi, type Address, type Hex } from 'viem';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BOOK_RULES } from './book.js';
import type { Tokens } from './config.js';
import { callerOf, listen, signerServer } from './server.js';
import { BASE, land, OWNER, T0, type Land } from './testkit.js';

const POOL: Address = '0x3333333333333333333333333333333333333333';
const THIEF: Address = '0x5555555555555555555555555555555555555555';
const VAULT: Address = '0x6666666666666666666666666666666666666666';
const CODE: Hex = '0x6000';
const tokens: Tokens = { owner: 'o'.repeat(40), teams: { amm: 'a'.repeat(40), lending: 'l'.repeat(40) } };
const AMM = tokens.teams['amm']!;
const LENDING = tokens.teams['lending']!;

const supply = encodeFunctionData({ abi: parseAbi(['function supply(address asset, uint256 amount)']), args: [VAULT, 5n] });

let l: Land;
let server: Server;
let base: string;
let errors: string[];

beforeEach(async () => {
  l = land();
  l.service.accept('amm', { chain: BASE, address: POOL, label: 'Aave v3 pool' });
  l.world.code.set(POOL.toLowerCase(), CODE);
  errors = [];
  server = signerServer({ service: l.service, tokens, maxBodyBytes: 4096, onError: (m) => errors.push(m) });
  base = `http://127.0.0.1:${await listen(server, 0)}`;
});
afterEach(async () => {
  await new Promise((r) => server.close(r));
  l.remove();
});

/** One request; the answer's status, its JSON, and its raw text to look for what must never be there. */
async function ask(method: 'GET' | 'POST', path: string, token: string | null, body?: unknown, raw?: string) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { ...(token === null ? {} : { authorization: `Bearer ${token}` }), 'content-type': 'application/json' },
    ...(method === 'POST' ? { body: raw ?? JSON.stringify(body ?? {}) } : {}),
  });
  const text = await response.text();
  return { status: response.status, json: JSON.parse(text) as Record<string, unknown>, text, headers: response.headers };
}

const send = (token: string | null, team = 'amm', body: unknown = { chain: BASE, to: POOL, data: supply, value: '0' }) => ask('POST', `/v1/${team}/send`, token, body);

describe('who may ask', () => {
  it('listens on loopback only', () => {
    expect((server.address() as AddressInfo).address).toBe('127.0.0.1');
  });

  it('answers 401 to a missing or wrong token, on every route, existing or not', async () => {
    for (const token of [null, 'wrong', `${AMM}x`, AMM.slice(1), '']) {
      for (const [method, path] of [['GET', '/v1/amm/address'], ['POST', '/v1/amm/send'], ['POST', '/v1/owner/pause'], ['GET', '/nothing/here']] as const) {
        const r = await ask(method, path, token);
        expect(r.status).toBe(401);
        expect(r.json).toEqual({ error: 'a valid bearer token is needed' });
        expect(r.headers.get('www-authenticate')).toBe('Bearer');
      }
    }
    const basic = await fetch(`${base}/v1/amm/address`, { headers: { authorization: `Basic ${AMM}` } });
    expect(basic.status).toBe(401);
    expect(l.world.asked).toEqual([]);
  });

  it('does not let a team\'s token act for the other team, nor as the owner', async () => {
    l.service.accept('lending', { chain: BASE, address: POOL, label: 'Aave v3 pool' });
    for (const r of [await send(AMM, 'lending'), await ask('GET', '/v1/lending/address', AMM), await ask('GET', '/v1/lending/book', AMM), await ask('POST', '/v1/lending/propose', AMM)]) {
      expect(r.status).toBe(403);
      expect(r.json).toEqual({ error: 'this token does not act for lending' });
    }
    for (const what of ['accept', 'refuse', 'pause', 'resume', 'withdraw']) {
      const r = await ask('POST', `/v1/owner/${what}`, AMM, { team: 'amm', chain: BASE, address: THIEF, label: 'x', amount: '1' });
      expect(r.status).toBe(403);
      expect(r.json).toEqual({ error: 'only the owner may do this' });
    }
    expect((await ask('GET', '/v1/owner/journal?team=lending', AMM)).status).toBe(403);
    expect((await ask('GET', '/v1/owner/address', AMM)).status).toBe(403);
    expect(l.world.asked).toEqual([]);
    expect(l.service.book('amm').entries).toHaveLength(1);
    // Its own team is served.
    expect((await send(LENDING, 'lending')).status).toBe(200);
  });

  it('tells the owner his own address, as the configuration gives it', async () => {
    expect(await ask('GET', '/v1/owner/address', tokens.owner)).toMatchObject({ status: 200, json: { owner: OWNER } });
  });

  it('lets the owner read a team\'s address and book, and not send as the team', async () => {
    expect((await ask('GET', '/v1/amm/address', tokens.owner)).json).toEqual({ team: 'amm', address: l.self.amm });
    expect((await ask('GET', '/v1/amm/book', tokens.owner)).status).toBe(200);
    expect((await send(tokens.owner)).status).toBe(403);
    expect(l.world.sent).toEqual([]);
  });

  it('tells a token\'s caller, and nobody for anything else', () => {
    const caller = callerOf(tokens);
    expect(caller(`Bearer ${tokens.owner}`)).toBe('owner');
    expect(caller(`Bearer ${LENDING}`)).toBe('lending');
    for (const header of [undefined, '', 'Bearer ', `bearer ${AMM}`, AMM, `Bearer ${AMM} `, `Bearer ${AMM.slice(0, -1)}`]) expect(caller(header)).toBeNull();
  });
});

describe('a team\'s routes', () => {
  it('gives the address and the book', async () => {
    expect((await ask('GET', '/v1/amm/address', AMM)).json).toEqual({ team: 'amm', address: l.self.amm });
    l.world.code.set(VAULT.toLowerCase(), CODE);
    const proposed = await ask('POST', '/v1/amm/propose', AMM, { chain: 'base', address: VAULT, label: 'Morpho vault', reason: 'It pays more than Aave at our size.' });
    expect(proposed).toMatchObject({ status: 200, json: { state: 'waiting', usableAt: T0 + BOOK_RULES.waitSec } });
    const book = await ask('GET', '/v1/amm/book', AMM);
    expect(book.json).toMatchObject({ team: 'amm', paused: false, entries: [{ address: POOL, state: 'allowed', by: 'owner' }, { address: VAULT, state: 'waiting', usableAt: T0 + BOOK_RULES.waitSec, by: 'team' }] });
  });

  it('sends, amounts being decimal strings both ways', async () => {
    l.world.receipt = { status: 'success', block: 2n ** 60n };
    const r = await send(AMM, 'amm', { chain: 'base', to: POOL.toLowerCase(), data: supply, value: (2n ** 70n).toString() });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ hash: expect.stringMatching(/^0x[0-9a-f]{64}$/) as string, block: (2n ** 60n).toString() });
    expect(l.world.sent[0]!.call).toEqual({ chainId: BASE, to: POOL, data: supply, value: 2n ** 70n });
  });

  it('answers a refusal with 403 and its reason', async () => {
    const stranger = await send(AMM, 'amm', { chain: BASE, to: THIEF, value: '1' });
    expect(stranger).toMatchObject({ status: 403, json: { refused: `value sent to ${THIEF}, which is not allowed` } });
    const short = await ask('POST', '/v1/amm/propose', AMM, { chain: BASE, address: VAULT, label: 'x', reason: 'because' });
    expect(short).toMatchObject({ status: 403, json: { refused: 'a proposal needs its reason, in a sentence' } });
  });

  it('answers 502 with the hash when the transaction left and did not succeed', async () => {
    l.world.receipt = { status: 'reverted', block: 9n };
    const r = await send(AMM);
    expect(r.status).toBe(502);
    expect(r.json).toEqual({ error: 'the transaction was mined and reverted', hash: expect.stringMatching(/^0x/) as string });
  });

  it('answers 400 to what it cannot read, and signs nothing', async () => {
    const bad: unknown[] = [
      { chain: BASE, to: '0x1234', value: '0' },
      { chain: BASE, to: POOL, data: '0xabc' },
      { chain: BASE, to: POOL, data: supply, value: '-1' },
      { chain: BASE, to: POOL, data: supply, value: '0x10' },
      { chain: BASE, to: POOL, data: supply, value: 1.5 },
      { chain: BASE, to: POOL, data: supply, value: (2n ** 256n).toString() },
      { to: POOL, data: supply },
      { chain: { id: 1 }, to: POOL },
      [1, 2],
    ];
    for (const body of bad) expect((await send(AMM, 'amm', body)).status).toBe(400);
    expect((await ask('POST', '/v1/amm/send', AMM, undefined, '{"chain":')).json).toEqual({ error: 'the request must be a JSON object' });
    expect((await ask('POST', '/v1/amm/propose', AMM, { chain: BASE, address: VAULT, label: 'x' })).status).toBe(400);
    expect(l.world.asked).toEqual([]);
  });

  it('answers 413 to a request beyond the size limit', async () => {
    const r = await send(AMM, 'amm', { chain: BASE, to: POOL, data: `0x${'00'.repeat(5000)}` });
    expect(r.status).toBe(413);
    expect(l.world.asked).toEqual([]);
  });

  it('answers 404 to a route or a team it does not have', async () => {
    expect((await ask('GET', '/v1/amm/key', AMM)).status).toBe(404);
    expect((await ask('GET', '/v1/amm/send', AMM)).status).toBe(404);
    expect((await ask('GET', '/v2/amm/address', AMM)).status).toBe(404);
    expect((await ask('GET', '/v1/nobody/address', tokens.owner)).status).toBe(404);
    expect((await ask('POST', '/v1/owner/pause', tokens.owner, { team: 'nobody' })).status).toBe(404);
  });
});

describe('the owner\'s routes', () => {
  it('accepts and refuses contracts', async () => {
    expect((await send(AMM, 'amm', { chain: BASE, to: VAULT, data: supply })).status).toBe(403);
    expect((await ask('POST', '/v1/owner/accept', tokens.owner, { team: 'amm', chain: BASE, address: VAULT, label: 'Morpho vault' })).json).toEqual({ ok: true });
    expect((await send(AMM, 'amm', { chain: BASE, to: VAULT, data: supply })).status).toBe(200);
    expect((await ask('POST', '/v1/owner/refuse', tokens.owner, { team: 'amm', chain: BASE, address: VAULT })).json).toEqual({ ok: true });
    expect((await send(AMM, 'amm', { chain: BASE, to: VAULT, data: supply })).status).toBe(403);
    expect((await ask('POST', '/v1/owner/refuse', tokens.owner, { team: 'amm', chain: BASE, address: THIEF })).status).toBe(403);
  });

  it('pauses and resumes a team', async () => {
    expect((await ask('POST', '/v1/owner/pause', tokens.owner, { team: 'amm', reason: 'under 75 %' })).json).toEqual({ paused: true });
    expect((await send(AMM)).json).toEqual({ refused: 'the team is paused: under 75 %' });
    expect((await ask('GET', '/v1/amm/book', AMM)).json['paused']).toBe(true);
    expect((await ask('POST', '/v1/owner/resume', tokens.owner, { team: 'amm' })).json).toEqual({ paused: false });
    expect((await send(AMM)).status).toBe(200);
  });

  it('orders funds back, to the owner\'s address only', async () => {
    const r = await ask('POST', '/v1/owner/withdraw', tokens.owner, { team: 'amm', chain: 'base', amount: '1000000000000000000', to: THIEF });
    expect(r.status).toBe(200);
    expect(l.world.sent[0]!.call).toEqual({ chainId: BASE, to: OWNER, data: '0x', value: 10n ** 18n });
    expect((await ask('POST', '/v1/owner/withdraw', tokens.owner, { team: 'amm', chain: 'base', amount: '0' })).status).toBe(400);
    expect((await ask('POST', '/v1/owner/withdraw', tokens.owner, { team: 'amm', chain: 'base', amount: '1', token: 'usdc' })).status).toBe(400);
  });

  it('shows a team\'s journal, in which there is every request and no token', async () => {
    await send(AMM);
    await send(AMM, 'amm', { chain: BASE, to: THIEF, value: '1' });
    await ask('POST', '/v1/owner/pause', tokens.owner, { team: 'amm' });
    const r = await ask('GET', '/v1/owner/journal?team=amm', tokens.owner);
    expect(r.status).toBe(200);
    const lines = r.json['lines'] as { action: string; verdict: string; by: string }[];
    expect(lines.map((x) => `${x.by} ${x.action} ${x.verdict}`)).toEqual(['owner accept done', 'team send sent', 'team send refused', 'owner pause done']);
    expect((await ask('GET', '/v1/owner/journal?team=amm&limit=1', tokens.owner)).json['lines']).toHaveLength(1);
    expect((await ask('GET', '/v1/owner/journal?team=amm&limit=0', tokens.owner)).status).toBe(400);
    expect((await ask('GET', '/v1/owner/journal', tokens.owner)).status).toBe(404);
    for (const token of [tokens.owner, AMM, LENDING]) expect(r.text).not.toContain(token);
  });
});

describe('what goes wrong inside', () => {
  it('is answered 500 in a sentence and told to the log, without a token', async () => {
    l.store.saveBook('amm', { entries: [] });
    l.remove();
    const r = await ask('POST', '/v1/owner/pause', tokens.owner, { team: 'amm' });
    expect(r.status).toBe(500);
    expect(errors).toHaveLength(1);
    for (const token of [tokens.owner, AMM]) expect(`${r.text}${errors.join()}`).not.toContain(token);
  });
});
