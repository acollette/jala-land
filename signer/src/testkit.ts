/**
 * For the tests only: a chain that is a plain object, and a signer built on it with a real store in a temporary
 * directory and throwaway keys that never touch a disk. Nothing here is imported by the signer itself.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { keccak256, toHex, type Address, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import type { ChainClient, Receipt } from './chain.js';
import type { Call } from './policy.js';
import { createService, type Service } from './service.js';
import { fileStore, type Store } from './store.js';
import type { Trace } from './trace.js';

export function tempDir(): { path: string; remove(): void } {
  const path = mkdtempSync(join(tmpdir(), 'jala-signer-test-'));
  return { path, remove: () => rmSync(path, { recursive: true, force: true }) };
}

/** What a test decides about the chain, and what it can read back afterwards. */
export interface World {
  /** What the simulation answers. By default: value goes where the call sends it, and nothing else moves. */
  trace: (from: Address, call: Call) => Trace;
  /** The addresses that have code, lower-case. */
  code: Map<string, Hex>;
  /** The addresses whose code the node fails to give, lower-case. */
  unreadable: Set<string>;
  estimate: bigint | Error;
  receipt: Receipt | Error;
  /** How long a send takes, to see calls wait for each other. */
  sendMs: number;
  /** What was asked of the chain, in order. */
  asked: string[];
  sent: { from: Address; call: Call; gas: bigint }[];
}

export function fakeChain(): { client: ChainClient; world: World } {
  const world: World = {
    trace: (from, call) => ({ ok: true, movements: call.value > 0n ? [{ from, to: call.to }] : [] }),
    code: new Map(),
    unreadable: new Set(),
    estimate: 100_000n,
    receipt: { status: 'success', block: 7n },
    sendMs: 0,
    asked: [],
    sent: [],
  };
  const client: ChainClient = {
    async simulate(from, call) {
      world.asked.push('simulate');
      return world.trace(from, call);
    },
    async code(address) {
      world.asked.push(`code ${address}`);
      if (world.unreadable.has(address.toLowerCase())) throw new Error('the node is down');
      return world.code.get(address.toLowerCase());
    },
    async estimateGas() {
      world.asked.push('estimate');
      if (world.estimate instanceof Error) throw world.estimate;
      return world.estimate;
    },
    async send(account, call, gas) {
      world.asked.push('send:start');
      await new Promise((r) => setTimeout(r, world.sendMs));
      world.sent.push({ from: account.address, call, gas });
      world.asked.push('send:end');
      return keccak256(toHex(`transaction ${world.sent.length}`));
    },
    async wait() {
      world.asked.push('wait');
      if (world.receipt instanceof Error) throw world.receipt;
      return world.receipt;
    },
  };
  return { client, world };
}

export const BASE = 8453;
export const T0 = 1_800_000_000;
export const OWNER: Address = '0x2222222222222222222222222222222222222222';
export const TEAMS = ['amm', 'lending'] as const;

export interface Land {
  service: Service;
  world: World;
  store: Store;
  /** The teams' addresses. */
  self: Record<(typeof TEAMS)[number], Address>;
  /** Moves the signer's clock forward. */
  tick(seconds: number): void;
  remove(): void;
}

/** A whole signer on a fake Base, two teams, the clock at T0. */
export function land(): Land {
  const dir = tempDir();
  const { client, world } = fakeChain();
  const accounts = { amm: privateKeyToAccount(generatePrivateKey()), lending: privateKeyToAccount(generatePrivateKey()) };
  const store = fileStore(dir.path);
  let now = T0;
  const service = createService({
    owner: OWNER,
    teams: TEAMS,
    chains: [{ id: BASE, name: 'base', client }],
    store,
    account: async (team) => {
      if (team !== 'amm' && team !== 'lending') throw new Error(`no key for ${team}`);
      return accounts[team];
    },
    now: () => now,
  });
  return { service, world, store, self: { amm: accounts.amm.address, lending: accounts.lending.address }, tick: (s) => (now += s), remove: dir.remove };
}
