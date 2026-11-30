import { encodeFunctionData, parseAbi, type Address, type Hex } from 'viem';
import { describe, expect, it } from 'vitest';
import { checkCall, checkTrace, strangers, type Call, type Party } from './policy.js';

const SELF: Address = '0x1111111111111111111111111111111111111111';
const OWNER: Address = '0x2222222222222222222222222222222222222222';
const POOL: Address = '0x3333333333333333333333333333333333333333';
const PERMIT2: Address = '0x000000000022D473030F116dDEE9F6B43aC78BA3';
const TOKEN: Address = '0x4444444444444444444444444444444444444444';
const THIEF: Address = '0x5555555555555555555555555555555555555555';
const BASE = 8453;

const party: Party = {
  self: SELF,
  owner: OWNER,
  allowed: (chainId, a) => chainId === BASE && [POOL, PERMIT2].some((x) => x.toLowerCase() === a.toLowerCase()),
};

const erc20 = parseAbi([
  'function approve(address spender, uint256 amount)',
  'function transfer(address to, uint256 amount)',
  'function transferFrom(address from, address to, uint256 amount)',
  'function setApprovalForAll(address operator, bool approved)',
]);
const permit2 = parseAbi(['function approve(address token, address spender, uint160 amount, uint48 expiration)']);
const pool = parseAbi(['function supply(address asset, uint256 amount, address onBehalfOf, uint16 code)']);

const call = (to: Address, data: Hex, value = 0n, chainId = BASE): Call => ({ chainId, to, data, value });
const reason = (v: ReturnType<typeof checkCall>) => (v.ok ? null : v.reason);

describe('checkCall', () => {
  it('lets an allowed contract be called', () => {
    const data = encodeFunctionData({ abi: pool, functionName: 'supply', args: [TOKEN, 5n, SELF, 0] });
    expect(checkCall(call(POOL, data), party)).toEqual({ ok: true });
  });

  it('refuses a contract that is not in the book, and one allowed on another chain only', () => {
    const data = encodeFunctionData({ abi: pool, functionName: 'supply', args: [TOKEN, 5n, SELF, 0] });
    expect(reason(checkCall(call(THIEF, data), party))).toMatch(/not allowed/);
    expect(reason(checkCall(call(POOL, data, 0n, 1), party))).toMatch(/not allowed/);
  });

  it('judges an approval by its spender, whatever the token', () => {
    const good = encodeFunctionData({ abi: erc20, functionName: 'approve', args: [POOL, 5n] });
    const bad = encodeFunctionData({ abi: erc20, functionName: 'approve', args: [THIEF, 5n] });
    expect(checkCall(call(TOKEN, good), party)).toEqual({ ok: true });
    expect(reason(checkCall(call(TOKEN, bad), party))).toMatch(/approve for/);
  });

  it('never approves the owner or the team itself: only a contract of the book spends', () => {
    for (const spender of [OWNER, SELF]) {
      const data = encodeFunctionData({ abi: erc20, functionName: 'approve', args: [spender, 5n] });
      expect(checkCall(call(TOKEN, data), party).ok).toBe(false);
    }
    const all = encodeFunctionData({ abi: erc20, functionName: 'setApprovalForAll', args: [THIEF, true] });
    expect(checkCall(call(TOKEN, all), party).ok).toBe(false);
  });

  it('lets a token be sent to the owner or an allowed contract, and to nobody else', () => {
    const to = (a: Address) => encodeFunctionData({ abi: erc20, functionName: 'transfer', args: [a, 5n] });
    expect(checkCall(call(TOKEN, to(OWNER)), party)).toEqual({ ok: true });
    expect(checkCall(call(TOKEN, to(POOL)), party)).toEqual({ ok: true });
    expect(reason(checkCall(call(TOKEN, to(THIEF)), party))).toMatch(/transfer to/);
    const from = encodeFunctionData({ abi: erc20, functionName: 'transferFrom', args: [SELF, THIEF, 5n] });
    expect(reason(checkCall(call(TOKEN, from), party))).toMatch(/transferFrom to/);
  });

  it('checks the spender inside a Permit2 approval', () => {
    const good = encodeFunctionData({ abi: permit2, functionName: 'approve', args: [TOKEN, POOL, 5n, 0] });
    const bad = encodeFunctionData({ abi: permit2, functionName: 'approve', args: [TOKEN, THIEF, 5n, 0] });
    expect(checkCall(call(PERMIT2, good), party)).toEqual({ ok: true });
    expect(reason(checkCall(call(PERMIT2, bad), party))).toMatch(/Permit2 approval/);
  });

  it('sends plain value to a known party only, and no value with a token call', () => {
    expect(checkCall(call(OWNER, '0x', 1n), party)).toEqual({ ok: true });
    expect(checkCall(call(THIEF, '0x', 1n), party).ok).toBe(false);
    expect(checkCall(call(POOL, '0x', 0n), party).ok).toBe(false);
    const data = encodeFunctionData({ abi: erc20, functionName: 'approve', args: [POOL, 5n] });
    expect(reason(checkCall(call(TOKEN, data, 1n), party))).toMatch(/value sent with a token call/);
  });
});

describe('checkTrace', () => {
  it('passes money that goes from the wallet to the book and back', () => {
    const moves = [{ from: SELF, to: POOL }, { from: POOL, to: SELF }];
    expect(checkTrace(BASE, moves, [SELF], party)).toEqual({ ok: true });
  });

  it('refuses money leaving the wallet for a stranger, contract or not', () => {
    expect(checkTrace(BASE, [{ from: SELF, to: THIEF }], [], party).ok).toBe(false);
  });

  it('refuses an allowed contract told to pay a stranger wallet', () => {
    const moves = [{ from: SELF, to: POOL }, { from: POOL, to: THIEF }];
    expect(strangers(BASE, moves, party)).toEqual([THIEF]);
    // THIEF has no code: a person's address.
    const v = checkTrace(BASE, moves, [THIEF], party);
    expect(v.ok ? null : v.reason).toMatch(/would pay the wallet/);
  });

  it('lets an allowed contract pay another contract it works with', () => {
    // A router paying a pool that is not itself in the book: THIEF here stands for a contract (it has code).
    const moves = [{ from: SELF, to: POOL }, { from: POOL, to: THIEF }];
    expect(checkTrace(BASE, moves, [], party)).toEqual({ ok: true });
  });

  it('does not take a burn for a payment, but still refuses a transfer asked to the zero address', () => {
    const ZERO: Address = '0x0000000000000000000000000000000000000000';
    // An Aave withdrawal: the wallet's aTokens are burnt, the pool pays the wallet.
    const moves = [{ from: SELF, to: ZERO }, { from: POOL, to: SELF }, { from: POOL, to: ZERO }];
    expect(strangers(BASE, moves, party)).toEqual([]);
    expect(checkTrace(BASE, moves, [ZERO], party)).toEqual({ ok: true });
    const data = encodeFunctionData({ abi: erc20, functionName: 'transfer', args: [ZERO, 5n] });
    expect(checkCall(call(TOKEN, data), party).ok).toBe(false);
    expect(checkCall(call(ZERO, '0x', 1n), party).ok).toBe(false);
  });

  it('lets the owner be paid at any depth', () => {
    const moves = [{ from: SELF, to: POOL }, { from: POOL, to: OWNER }];
    expect(checkTrace(BASE, moves, [OWNER], party)).toEqual({ ok: true });
  });
});
