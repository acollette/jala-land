import { decodeFunctionData, encodeFunctionData, parseAbi, type Address, type Hex } from 'viem';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BOOK_RULES } from './book.js';
import { isWallet, withMargin, type Step } from './service.js';
import { BASE, land, OWNER, T0, type Land } from './testkit.js';

const POOL: Address = '0x3333333333333333333333333333333333333333';
const TOKEN: Address = '0x4444444444444444444444444444444444444444';
const THIEF: Address = '0x5555555555555555555555555555555555555555';
const VAULT: Address = '0x6666666666666666666666666666666666666666';
const REASON = 'Its USDC market pays more than Aave at our size.';
const CODE: Hex = '0x6000';

const pool = parseAbi(['function withdraw(address asset, uint256 amount, address to)']);
const erc20 = parseAbi(['function transfer(address to, uint256 amount)']);
const withdrawTo = (to: Address): Step => ({ chain: BASE, to: POOL, data: encodeFunctionData({ abi: pool, functionName: 'withdraw', args: [TOKEN, 5n, to] }), value: 0n });

let l: Land;
beforeEach(() => {
  l = land();
  // The owner put the pool in the amm team's book: usable at once.
  l.service.accept('amm', { chain: BASE, address: POOL, label: 'Aave v3 pool' });
  l.world.code.set(POOL.toLowerCase(), CODE);
});
afterEach(() => l.remove());

const reason = (o: { kind: string; reason?: string }) => (o.kind === 'sent' ? null : o.reason);
const lastLine = (team = 'amm') => l.store.journal(team).at(-1)!;

describe('send', () => {
  it('signs and sends an allowed call, with the gas of the estimate plus 30 %, and writes it down', async () => {
    l.world.trace = (from) => ({ ok: true, movements: [{ from: POOL, to: from }] });
    const out = await l.service.send('amm', withdrawTo(l.self.amm));
    expect(out).toMatchObject({ kind: 'sent', block: 7n });
    expect(l.world.asked).toEqual(['simulate', 'estimate', 'send:start', 'send:end', 'wait']);
    expect(l.world.sent).toHaveLength(1);
    expect(l.world.sent[0]).toMatchObject({ from: l.self.amm, gas: 130_000n, call: { chainId: BASE, to: POOL, value: 0n } });
    expect(lastLine()).toMatchObject({ at: T0, team: 'amm', by: 'team', action: 'send', verdict: 'sent', call: { chainId: BASE, to: POOL, value: '0' } });
    expect(lastLine().hash).toBe(out.kind === 'sent' ? out.hash : '');
  });

  it('refuses a contract that is not in the book before simulating anything', async () => {
    const out = await l.service.send('amm', { ...withdrawTo(l.self.amm), to: VAULT });
    expect(reason(out)).toMatch(/is not allowed/);
    expect(l.world.asked).toEqual([]);
    expect(lastLine()).toMatchObject({ verdict: 'refused', call: { to: VAULT } });
    expect(lastLine().hash).toBeUndefined();
  });

  it('keeps one team\'s book from the other team', async () => {
    const out = await l.service.send('lending', withdrawTo(l.self.lending));
    expect(reason(out)).toMatch(/is not allowed/);
  });

  it('refuses an allowed contract told to pay a stranger\'s wallet, after the simulation and before any signature', async () => {
    l.world.trace = () => ({ ok: true, movements: [{ from: POOL, to: THIEF }] });
    const out = await l.service.send('amm', withdrawTo(THIEF));
    expect(reason(out)).toMatch(/would pay the wallet 0x5555/);
    expect(l.world.asked).toEqual(['simulate', `code ${THIEF}`]);
    expect(l.world.sent).toEqual([]);
  });

  it('lets an allowed contract pay another contract', async () => {
    l.world.code.set(VAULT.toLowerCase(), CODE);
    l.world.trace = (from) => ({ ok: true, movements: [{ from, to: POOL }, { from: POOL, to: VAULT }] });
    expect((await l.service.send('amm', withdrawTo(VAULT))).kind).toBe('sent');
  });

  it('takes a wallet that delegates its code (EIP-7702) for the wallet it is', async () => {
    l.world.code.set(THIEF.toLowerCase(), `0xef0100${POOL.slice(2)}`);
    l.world.trace = () => ({ ok: true, movements: [{ from: POOL, to: THIEF }] });
    expect(reason(await l.service.send('amm', withdrawTo(THIEF)))).toMatch(/would pay the wallet/);
  });

  it('refuses when a recipient\'s code cannot be read: unread is neither a wallet nor a contract', async () => {
    l.world.unreadable.add(VAULT.toLowerCase());
    l.world.trace = () => ({ ok: true, movements: [{ from: POOL, to: VAULT }] });
    expect(reason(await l.service.send('amm', withdrawTo(VAULT)))).toMatch(/code of 0x6666.* cannot be read/);
    expect(l.world.sent).toEqual([]);
  });

  it('refuses when the node cannot simulate', async () => {
    l.world.trace = () => ({ ok: false, reason: 'the call cannot be simulated: this node does not offer eth_simulateV1' });
    const out = await l.service.send('amm', withdrawTo(l.self.amm));
    expect(out).toEqual({ kind: 'refused', reason: 'the call cannot be simulated: this node does not offer eth_simulateV1' });
    expect(l.world.asked).toEqual(['simulate']);
  });

  it('refuses a paused team, serves it again once resumed, and holds a pause that falls during the checks', async () => {
    l.service.pause('amm', 'the wallet is under 75 % of what was put in');
    expect(reason(await l.service.send('amm', withdrawTo(l.self.amm)))).toBe('the team is paused: the wallet is under 75 % of what was put in');
    expect(l.world.asked).toEqual([]);
    expect(l.service.book('amm').paused).toBe(true);
    expect(l.service.book('lending').paused).toBe(false);

    l.service.resume('amm');
    expect((await l.service.send('amm', withdrawTo(l.self.amm))).kind).toBe('sent');

    l.world.trace = () => {
      l.service.pause('amm', 'stop');
      return { ok: true, movements: [] };
    };
    expect(reason(await l.service.send('amm', withdrawTo(l.self.amm)))).toBe('the team is paused: stop');
    expect(l.world.sent).toHaveLength(1);
  });

  it('serves the configured chains only, by id or by name', async () => {
    expect(reason(await l.service.send('amm', { ...withdrawTo(l.self.amm), chain: 1 }))).toBe('chain 1 is not served');
    expect(reason(await l.service.send('amm', { ...withdrawTo(l.self.amm), chain: 'solana' }))).toBe('chain solana is not served');
    expect(l.world.asked).toEqual([]);
    expect((await l.service.send('amm', { ...withdrawTo(l.self.amm), chain: 'base' })).kind).toBe('sent');
    expect((await l.service.send('amm', { ...withdrawTo(l.self.amm), chain: '8453' })).kind).toBe('sent');
  });

  it('refuses when the gas cannot be estimated, and reports with its hash a transaction that reverted or was not seen mined', async () => {
    l.world.estimate = new Error('execution reverted');
    expect(await l.service.send('amm', withdrawTo(l.self.amm))).toEqual({ kind: 'refused', reason: 'the gas cannot be estimated: execution reverted' });
    expect(l.world.sent).toEqual([]);
    l.world.estimate = 100_000n;

    l.world.receipt = { status: 'reverted', block: 8n };
    const reverted = await l.service.send('amm', withdrawTo(l.self.amm));
    expect(reverted).toMatchObject({ kind: 'failed', reason: 'the transaction was mined and reverted' });
    expect(lastLine()).toMatchObject({ verdict: 'failed', hash: reverted.kind === 'failed' ? reverted.hash : '' });

    l.world.receipt = new Error('timed out');
    const unseen = await l.service.send('amm', withdrawTo(l.self.amm));
    expect(unseen.kind === 'failed' && unseen.hash).toMatch(/^0x/);
    expect(reason(unseen)).toMatch(/receipt is not known yet/);
  });

  it('sends one call at a time per team, and does not make one team wait for the other', async () => {
    l.service.accept('lending', { chain: BASE, address: POOL, label: 'Aave v3 pool' });
    l.world.sendMs = 20;
    const one = l.service.send('amm', withdrawTo(l.self.amm));
    const two = l.service.send('amm', withdrawTo(l.self.amm));
    await Promise.all([one, two]);
    // The second was not even simulated before the first had its receipt.
    expect(l.world.asked).toEqual(['simulate', 'estimate', 'send:start', 'send:end', 'wait', 'simulate', 'estimate', 'send:start', 'send:end', 'wait']);

    l.world.asked.length = 0;
    await Promise.all([l.service.send('amm', withdrawTo(l.self.amm)), l.service.send('lending', withdrawTo(l.self.lending))]);
    expect(l.world.asked.slice(0, 2)).toEqual(['simulate', 'simulate']);
  });

  it('goes on serving a team after one of its calls blew up', async () => {
    l.world.trace = () => {
      throw new Error('boom');
    };
    expect(reason(await l.service.send('amm', withdrawTo(l.self.amm)))).toBe('the call cannot be simulated: boom');
    l.world.trace = () => ({ ok: true, movements: [] });
    expect((await l.service.send('amm', withdrawTo(l.self.amm))).kind).toBe('sent');
  });
});

describe('the book, through the service', () => {
  it('makes a proposed contract usable after 24 hours and not before', async () => {
    l.world.code.set(VAULT.toLowerCase(), CODE);
    const proposed = await l.service.propose('amm', { chain: 'base', address: VAULT, label: 'Morpho vault', reason: REASON });
    expect(proposed).toEqual({ ok: true, state: 'waiting', usableAt: T0 + BOOK_RULES.waitSec });
    const call: Step = { chain: BASE, to: VAULT, data: '0x12345678', value: 0n };

    expect(reason(await l.service.send('amm', call))).toMatch(/is not allowed/);
    l.tick(BOOK_RULES.waitSec - 1);
    expect(reason(await l.service.send('amm', call))).toMatch(/is not allowed/);
    expect(l.service.book('amm').entries.find((e) => e.address === VAULT)).toMatchObject({ state: 'waiting', usableAt: T0 + BOOK_RULES.waitSec, by: 'team', reason: REASON });

    l.tick(1);
    expect((await l.service.send('amm', call)).kind).toBe('sent');
    const entry = l.service.book('amm').entries.find((e) => e.address === VAULT)!;
    expect(entry.state).toBe('allowed');
    expect(entry.usableAt).toBeUndefined();
    // Proposing again tells the state and buys nothing.
    expect(await l.service.propose('amm', { chain: BASE, address: VAULT, label: 'Morpho vault', reason: REASON })).toEqual({ ok: true, state: 'allowed' });
  });

  it('lets the owner refuse a waiting contract, which then stays refused', async () => {
    l.world.code.set(VAULT.toLowerCase(), CODE);
    await l.service.propose('amm', { chain: BASE, address: VAULT, label: 'Morpho vault', reason: REASON });
    expect(l.service.refuse('amm', { chain: BASE, address: VAULT })).toEqual({ ok: true });
    l.tick(10 * BOOK_RULES.waitSec);
    expect(reason(await l.service.send('amm', { chain: BASE, to: VAULT, data: '0x12345678', value: 0n }))).toMatch(/is not allowed/);
    expect(await l.service.propose('amm', { chain: BASE, address: VAULT, label: 'Morpho vault', reason: REASON })).toEqual({ ok: false, reason: 'the owner refused this contract' });
    expect(l.service.refuse('amm', { chain: BASE, address: THIEF })).toMatchObject({ ok: false });
  });

  it('takes no proposal without a reason, on a chain it does not serve, or of an address that is not a contract', async () => {
    l.world.code.set(VAULT.toLowerCase(), CODE);
    expect(await l.service.propose('amm', { chain: BASE, address: VAULT, label: 'x', reason: 'because' })).toMatchObject({ ok: false, reason: expect.stringMatching(/reason/) as string });
    expect(l.world.asked).toEqual([]);
    expect(await l.service.propose('amm', { chain: 1, address: VAULT, label: 'x', reason: REASON })).toEqual({ ok: false, reason: 'chain 1 is not served' });
    expect(await l.service.propose('amm', { chain: BASE, address: THIEF, label: 'a friend', reason: REASON })).toMatchObject({ ok: false, reason: expect.stringMatching(/only a contract can be proposed/) as string });
    l.world.unreadable.add(TOKEN.toLowerCase());
    expect(await l.service.propose('amm', { chain: BASE, address: TOKEN, label: 'x', reason: REASON })).toMatchObject({ ok: false, reason: expect.stringMatching(/cannot be read/) as string });
    expect(l.service.book('amm').entries.map((e) => e.address)).toEqual([POOL]);
    expect(l.store.journal('amm').filter((j) => j.action === 'propose').map((j) => j.verdict)).toEqual(['refused', 'refused', 'refused', 'refused']);
  });
});

describe('withdraw', () => {
  it('sends a token to the owner, and to nobody else whatever is asked', async () => {
    l.world.trace = (from) => ({ ok: true, movements: [{ from, to: OWNER }] });
    // A caller that adds a recipient of its own is not heard: the type has no such field, and the call is built here.
    const sneaky = { chain: BASE, token: TOKEN, amount: 25n, to: THIEF, recipient: THIEF };
    expect((await l.service.withdraw('amm', sneaky)).kind).toBe('sent');
    const { call } = l.world.sent[0]!;
    expect(call).toMatchObject({ to: TOKEN, value: 0n });
    expect(decodeFunctionData({ abi: erc20, data: call.data })).toEqual({ functionName: 'transfer', args: [OWNER, 25n] });
    expect(lastLine()).toMatchObject({ by: 'owner', action: 'withdraw', verdict: 'sent' });
  });

  it('sends native value to the owner', async () => {
    expect((await l.service.withdraw('amm', { chain: 'base', amount: 10n ** 17n })).kind).toBe('sent');
    expect(l.world.sent[0]!.call).toEqual({ chainId: BASE, to: OWNER, data: '0x', value: 10n ** 17n });
  });

  it('works for a paused team, and still goes through the second look', async () => {
    l.service.pause('amm', 'stop');
    expect((await l.service.withdraw('amm', { chain: BASE, amount: 1n })).kind).toBe('sent');
    // A token that pays a third party on the way is caught like any other call.
    l.world.trace = (from) => ({ ok: true, movements: [{ from, to: OWNER }, { from, to: THIEF }] });
    expect(reason(await l.service.withdraw('amm', { chain: BASE, token: TOKEN, amount: 1n }))).toMatch(/would pay 0x5555/);
    expect(l.world.sent).toHaveLength(1);
  });
});

describe('the small rules', () => {
  it('counts no code and a delegation as a wallet, and anything else as a contract', () => {
    expect(isWallet(undefined)).toBe(true);
    expect(isWallet('0x')).toBe(true);
    expect(isWallet(`0xef0100${POOL.slice(2)}`)).toBe(true);
    expect(isWallet('0x6000')).toBe(false);
    expect(isWallet(`0xef0100${POOL.slice(2)}00`)).toBe(false);
  });

  it('adds 30 % to the gas estimate, rounded up', () => {
    expect(withMargin(100_000n)).toBe(130_000n);
    expect(withMargin(21_001n)).toBe(27_302n);
  });

  it('knows its teams only', async () => {
    expect(() => l.service.book('nobody')).toThrow(/no team/);
    await expect(l.service.address('nobody')).rejects.toThrow(/no team/);
    expect(await l.service.address('amm')).toBe(l.self.amm);
  });
});
