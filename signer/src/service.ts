/**
 * What the signer does, with every outside thing handed in (the chains, the store, the keys, the clock), so that the
 * whole of it is tested without a network or a key file.
 *
 * A send goes: first look (policy.checkCall), paused?, simulation, the code of the recipients nobody knows, second
 * look (policy.checkTrace), gas, paused? again, sign and send, receipt, journal. Whatever cannot be checked on the way
 * is a refusal. One call at a time per team, so that two transactions never take the same nonce.
 */
import { encodeFunctionData, getAddress, parseAbi, type Address, type Hex, type LocalAccount } from 'viem';
import { accept, allowed, find, propose, refuseEntry, stateOf, usableAt, type Entry, type EntryState } from './book.js';
import type { ChainClient } from './chain.js';
import { brief } from './errors.js';
import { checkCall, checkTrace, strangers, type Call, type Party } from './policy.js';
import type { JournalLine, Store } from './store.js';

/** A call as a team's program gives it: the chain by its id or by its name in the land's facts. */
export interface Step { chain: number | string; to: Address; data: Hex; value: bigint }

export type Outcome =
  /** Mined with success. */
  | { kind: 'sent'; hash: Hex; block: bigint }
  /** Against the rules, or not checkable. Nothing was signed. */
  | { kind: 'refused'; reason: string }
  /** Within the rules and yet not done. With a hash, the transaction did leave: it reverted, or is not mined yet. */
  | { kind: 'failed'; reason: string; hash?: Hex };

export type Done<T = unknown> = ({ ok: true } & T) | { ok: false; reason: string };

export interface BookView {
  team: string;
  paused: boolean;
  /** `usableAt` (seconds) is given for the entries still waiting. */
  entries: (Entry & { state: EntryState; usableAt?: number })[];
}

export interface Service {
  readonly teams: readonly string[];
  /** The owner's address, where withdrawals go: the configuration's. */
  readonly owner: Address;
  address(team: string): Promise<Address>;
  book(team: string): BookView;
  send(team: string, step: Step): Promise<Outcome>;
  propose(team: string, p: { chain: number | string; address: Address; label: string; reason: string }): Promise<Done<{ state: EntryState; usableAt?: number }>>;
  /** The owner's. */
  accept(team: string, p: { chain: number | string; address: Address; label: string }): Done;
  refuse(team: string, p: { chain: number | string; address: Address }): Done;
  pause(team: string, reason: string): void;
  resume(team: string): void;
  /** A token (or, with no token, native value) from the team's wallet to the owner's address, and nowhere else. */
  withdraw(team: string, w: { chain: number | string; token?: Address; amount: bigint }): Promise<Outcome>;
  journal(team: string, limit?: number): JournalLine[];
}

export interface Deps {
  owner: Address;
  teams: readonly string[];
  /** Only these chains are served. */
  chains: readonly { id: number; name: string; client: ChainClient }[];
  store: Store;
  account(team: string): Promise<LocalAccount>;
  /** Seconds since the epoch. */
  now(): number;
}

/**
 * No code is a person's address. So is an EIP-7702 delegation (0xef0100 and an address): the account still has a key,
 * and counting it as a contract would let any wallet dress up as one.
 */
export function isWallet(code: Hex | undefined): boolean {
  return code === undefined || code === '0x' || /^0xef0100[0-9a-f]{40}$/i.test(code);
}

/** The node's estimate plus 30 %: the state may move between the estimate and the block. */
export function withMargin(estimate: bigint): bigint {
  return (estimate * 130n + 99n) / 100n;
}

const TRANSFER = parseAbi(['function transfer(address to, uint256 amount)']);

export function createService(d: Deps): Service {
  const known = (team: string) => {
    if (!d.teams.includes(team)) throw new Error(`no team ${team}`);
    return team;
  };

  const notServed = (x: number | string) => ({ ok: false as const, reason: `chain ${x} is not served` });
  const chainOf = (x: number | string) => {
    const id = typeof x === 'number' ? x : /^\d+$/.test(x) ? Number(x) : null;
    return d.chains.find((c) => (id === null ? c.name === String(x).toLowerCase() : c.id === id));
  };

  // Each team's calls wait for the one before: the nonce of a transaction is asked from the node when it is signed.
  const tails = new Map<string, Promise<unknown>>();
  const inTurn = <T>(team: string, job: () => Promise<T>): Promise<T> => {
    const mine = (tails.get(team) ?? Promise.resolve()).then(job);
    tails.set(team, mine.catch(() => undefined));
    return mine;
  };

  async function pass(team: string, call: Call, client: ChainClient, evenPaused: boolean): Promise<Outcome> {
    const refused = (reason: string): Outcome => ({ kind: 'refused', reason });
    const account = await d.account(team);
    const book = d.store.book(team);
    const party: Party = { self: account.address, owner: d.owner, allowed: (chainId, a) => allowed(book, chainId, a, d.now()) };
    const stopped = () => {
      const p = evenPaused ? null : d.store.paused(team);
      return p ? refused(`the team is paused: ${p.reason}`) : null;
    };

    const first = checkCall(call, party);
    if (!first.ok) return refused(first.reason);
    const early = stopped();
    if (early) return early;

    let trace: Awaited<ReturnType<ChainClient['simulate']>>;
    try {
      trace = await client.simulate(party.self, call);
    } catch (e) {
      return refused(`the call cannot be simulated: ${brief(e)}`);
    }
    if (!trace.ok) return refused(trace.reason);

    const wallets: Address[] = [];
    for (const stranger of strangers(call.chainId, trace.movements, party)) {
      let code: Hex | undefined;
      try {
        code = await client.code(stranger);
      } catch (e) {
        // Unread is not empty, and it is not "a contract" either.
        return refused(`the code of ${stranger} cannot be read: ${brief(e)}`);
      }
      if (isWallet(code)) wallets.push(stranger);
    }
    const second = checkTrace(call.chainId, trace.movements, wallets, party);
    if (!second.ok) return refused(second.reason);

    let gas: bigint;
    try {
      gas = withMargin(await client.estimateGas(party.self, call));
    } catch (e) {
      return refused(`the gas cannot be estimated: ${brief(e)}`);
    }

    // The checks took time: a pause that fell meanwhile holds.
    const late = stopped();
    if (late) return late;

    let hash: Hex;
    try {
      hash = await client.send(account, call, gas);
    } catch (e) {
      return { kind: 'failed', reason: `the transaction could not be sent: ${brief(e)}` };
    }
    try {
      const receipt = await client.wait(hash);
      if (receipt.status !== 'success') return { kind: 'failed', reason: 'the transaction was mined and reverted', hash };
      return { kind: 'sent', hash, block: receipt.block };
    } catch (e) {
      return { kind: 'failed', reason: `the transaction was sent and its receipt is not known yet: ${brief(e)}`, hash };
    }
  }

  /** One request from its arrival to its line in the journal. */
  async function attempt(team: string, by: 'team' | 'owner', action: 'send' | 'withdraw', step: Step, evenPaused: boolean): Promise<Outcome> {
    const chain = chainOf(step.chain);
    const call: Call | null = chain ? { chainId: chain.id, to: getAddress(step.to), data: step.data, value: step.value } : null;
    let outcome: Outcome;
    if (!chain || !call) outcome = { kind: 'refused', reason: notServed(step.chain).reason };
    else {
      try {
        outcome = await pass(team, call, chain.client, evenPaused);
      } catch (e) {
        // A key that does not open, a book that cannot be read: nothing was sent.
        outcome = { kind: 'failed', reason: brief(e) };
      }
    }
    d.store.append({
      at: d.now(), team, by, action, verdict: outcome.kind,
      ...(outcome.kind === 'sent' ? {} : { reason: outcome.reason }),
      ...(outcome.kind !== 'refused' && outcome.hash ? { hash: outcome.hash } : {}),
      ...(call ? { call: { chainId: call.chainId, to: call.to, data: call.data, value: call.value.toString() } } : {}),
    });
    return outcome;
  }

  /** A book action's line in the journal, and its answer. */
  function noted<T>(team: string, by: 'team' | 'owner', action: 'propose' | 'accept' | 'refuse', entry: JournalLine['entry'] | null, result: Done<T>): Done<T> {
    d.store.append({
      at: d.now(), team, by, action, verdict: result.ok ? 'done' : 'refused',
      ...(result.ok ? {} : { reason: result.reason }),
      ...(entry ? { entry } : {}),
    });
    return result;
  }

  return {
    teams: d.teams,
    owner: d.owner,

    address: async (team) => (await d.account(known(team))).address,

    book(team) {
      const now = d.now();
      const entries = d.store.book(known(team)).entries.map((e) => {
        const state = stateOf(e, now);
        return { ...e, state, ...(state === 'waiting' ? { usableAt: usableAt(e) } : {}) };
      });
      return { team, paused: d.store.paused(team) !== null, entries };
    },

    send: (team, step) => inTurn(known(team), () => attempt(team, 'team', 'send', step, false)),

    async propose(team, p) {
      known(team);
      const chain = chainOf(p.chain);
      if (!chain) return noted(team, 'team', 'propose', null, notServed(p.chain));
      const address = getAddress(p.address);
      const wanted = { chainId: chain.id, address, label: p.label, reason: p.reason };
      const entry = { chainId: chain.id, address, label: p.label.trim() };
      const no = (reason: string) => noted(team, 'team', 'propose', entry, { ok: false as const, reason });

      if (!find(d.store.book(team), chain.id, address)) {
        try {
          // Its reason is judged before the chain is asked anything.
          propose({ entries: [] }, wanted, d.now());
        } catch (e) {
          return no(brief(e));
        }
        // The book is for contracts. A wallet in it could be paid like one, which the second look exists to prevent.
        let code: Hex | undefined;
        try {
          code = await chain.client.code(address);
        } catch (e) {
          return no(`the code of ${address} cannot be read: ${brief(e)}`);
        }
        if (isWallet(code)) return no(`${address} has no code on chain ${chain.id}: only a contract can be proposed`);
      }

      // Read, change and write with no await in between: two proposals cannot overwrite each other.
      const now = d.now();
      const before = d.store.book(team);
      const book = propose(before, wanted, now);
      if (book !== before) d.store.saveBook(team, book);
      const e = find(book, chain.id, address);
      const state = e ? stateOf(e, now) : 'refused';
      if (!e || state === 'refused') return no('the owner refused this contract');
      return noted(team, 'team', 'propose', entry, { ok: true, state, ...(state === 'waiting' ? { usableAt: usableAt(e) } : {}) });
    },

    accept(team, p) {
      known(team);
      const chain = chainOf(p.chain);
      if (!chain) return noted(team, 'owner', 'accept', null, notServed(p.chain));
      const address = getAddress(p.address);
      d.store.saveBook(team, accept(d.store.book(team), { chainId: chain.id, address, label: p.label }, d.now()));
      return noted(team, 'owner', 'accept', { chainId: chain.id, address, label: p.label.trim() }, { ok: true });
    },

    refuse(team, p) {
      known(team);
      const chain = chainOf(p.chain);
      if (!chain) return noted(team, 'owner', 'refuse', null, notServed(p.chain));
      const address = getAddress(p.address);
      const entry = { chainId: chain.id, address };
      const before = d.store.book(team);
      if (!find(before, chain.id, address)) return noted(team, 'owner', 'refuse', entry, { ok: false, reason: `${address} is not in the book` });
      d.store.saveBook(team, refuseEntry(before, chain.id, address, d.now()));
      return noted(team, 'owner', 'refuse', entry, { ok: true });
    },

    pause(team, given) {
      const at = d.now(), reason = given.trim() || 'paused by the owner';
      d.store.setPaused(known(team), { at, reason });
      d.store.append({ at, team, by: 'owner', action: 'pause', verdict: 'done', reason });
    },

    resume(team) {
      d.store.setPaused(known(team), null);
      d.store.append({ at: d.now(), team, by: 'owner', action: 'resume', verdict: 'done' });
    },

    withdraw(team, w) {
      known(team);
      // Built here, so the recipient is the configured owner whatever the request says, and then checked like any call.
      const step: Step = w.token
        ? { chain: w.chain, to: w.token, data: encodeFunctionData({ abi: TRANSFER, functionName: 'transfer', args: [d.owner, w.amount] }), value: 0n }
        : { chain: w.chain, to: d.owner, data: '0x', value: w.amount };
      // A paused team is exactly the one whose funds the owner may want back.
      return inTurn(team, () => attempt(team, 'owner', 'withdraw', step, true));
    },

    journal: (team, limit) => d.store.journal(known(team), limit),
  };
}
