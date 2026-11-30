import type { Server } from 'node:http';
import { encodeFunctionData, parseAbi, type Address, type Hex } from 'viem';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SignerFailed, SignerRefused, signerSend, type SignerStep } from './client.js';
import type { Tokens } from './config.js';
import { listen, signerServer } from './server.js';
import { BASE, land, type Land } from './testkit.js';

const POOL: Address = '0x3333333333333333333333333333333333333333';
const THIEF: Address = '0x5555555555555555555555555555555555555555';
const tokens: Tokens = { owner: 'o'.repeat(40), teams: { amm: 'a'.repeat(40), lending: 'l'.repeat(40) } };
const data = encodeFunctionData({ abi: parseAbi(['function supply(address asset, uint256 amount)']), args: [THIEF, 5n] });

let l: Land;
let server: Server;
let url: string;

beforeEach(async () => {
  l = land();
  l.service.accept('amm', { chain: BASE, address: POOL, label: 'Aave v3 pool' });
  server = signerServer({ service: l.service, tokens });
  url = `http://127.0.0.1:${await listen(server, 0)}`;
});
afterEach(async () => {
  await new Promise((r) => server.close(r));
  l.remove();
});

const amm = () => signerSend({ url, team: 'amm', token: tokens.teams['amm']! });

describe('signerSend', () => {
  it('is the send of a plan: a step in, the hash of a mined transaction out', async () => {
    // The shape a team's runPlan expects of its send.
    const send: (step: { chain: number | string; to: Hex; data: Hex; value: bigint }) => Promise<Hex | void> = amm();
    const hash = await send({ chain: 'base', to: POOL, data, value: 2n ** 70n });
    expect(hash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(l.world.sent[0]!.call).toEqual({ chainId: BASE, to: POOL, data, value: 2n ** 70n });
  });

  it('throws a refusal with the signer\'s reason', async () => {
    const step: SignerStep = { chain: BASE, to: THIEF, value: 1n };
    const error = await amm()(step).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SignerRefused);
    expect((error as SignerRefused).reason).toBe(`value sent to ${THIEF}, which is not allowed`);
    expect((error as Error).message).toBe(`the signer refused: value sent to ${THIEF}, which is not allowed`);
  });

  it('throws, with the hash, when the transaction left and reverted', async () => {
    l.world.receipt = { status: 'reverted', block: 9n };
    const error = await amm()({ chain: BASE, to: POOL, data }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SignerFailed);
    expect((error as SignerFailed).hash).toMatch(/^0x[0-9a-f]{64}$/);
    expect((error as Error).message).toMatch(/502: the transaction was mined and reverted/);
  });

  it('throws on a wrong token or another team\'s, without the token in the message', async () => {
    const wrong = await signerSend({ url, team: 'amm', token: 'not the token' })({ chain: BASE, to: POOL, data }).catch((e: unknown) => e);
    expect((wrong as Error).message).toMatch(/401/);
    expect((wrong as Error).message).not.toContain('not the token');
    const other = await signerSend({ url: `${url}/`, team: 'lending', token: tokens.teams['amm']! })({ chain: BASE, to: POOL, data }).catch((e: unknown) => e);
    expect((other as Error).message).toMatch(/403: this token does not act for lending/);
    expect(l.world.sent).toEqual([]);
  });
});
