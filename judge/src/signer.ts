/**
 * The judge's client of the signer (signer/README.md, its routes), with the owner's token: a team's address, its pause
 * and its book, its journal, and the pause the 75 % rule asks for. A signer that does not answer is a problem the judge
 * reports, never a reason to stop.
 */
import { getAddress, isAddress, type Address } from 'viem';
import { brief } from './brief.js';
import type { JournalLine } from './flows.js';

export interface SignerView {
  address: Address | null;
  paused: boolean | null;
  /** The book's labels, by `<chain id>:<address>` in lower case. */
  labels: Record<string, string>;
  /** Oldest first, as the signer gives them; empty when unknown. */
  journal: JournalLine[];
  problems: string[];
}

const JOURNAL_LIMIT = 200;

/** `token`: the owner's, or the reason it could not be read. */
export function signerClient(o: { url: string; token: string | { error: string }; fetcher?: typeof fetch }) {
  const fetcher = o.fetcher ?? fetch;
  async function call(method: 'GET' | 'POST', path: string, body?: object): Promise<Record<string, unknown>> {
    if (typeof o.token !== 'string') throw new Error(o.token.error);
    let r: Response;
    try {
      r = await fetcher(`${o.url}${path}`, {
        method, headers: { authorization: `Bearer ${o.token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new Error('the signer does not answer');
    }
    const json = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    if (!r.ok) throw new Error(`the signer said ${r.status}${typeof json['error'] === 'string' ? `: ${json['error']}` : ''}`);
    return json;
  }

  return {
    async view(team: string): Promise<SignerView> {
      const v: SignerView = { address: null, paused: null, labels: {}, journal: [], problems: [] };
      const t = encodeURIComponent(team);
      const [address, book, journal] = await Promise.allSettled([
        call('GET', `/v1/${t}/address`), call('GET', `/v1/${t}/book`), call('GET', `/v1/owner/journal?team=${t}&limit=${JOURNAL_LIMIT}`),
      ]);
      if (address.status === 'fulfilled') {
        const a = address.value['address'];
        if (typeof a === 'string' && isAddress(a)) v.address = getAddress(a);
        else v.problems.push('the signer gave no address for the team');
      } else v.problems.push(`the wallet's address is not known: ${brief(address.reason)}`);
      if (book.status === 'fulfilled') {
        const { paused, entries } = book.value;
        if (typeof paused === 'boolean') v.paused = paused;
        if (Array.isArray(entries)) for (const e of entries as { chainId?: unknown; address?: unknown; label?: unknown }[]) {
          if (typeof e.chainId === 'number' && typeof e.address === 'string' && typeof e.label === 'string') v.labels[`${e.chainId}:${e.address.toLowerCase()}`] = e.label;
        }
      } else v.problems.push(`whether the team is paused is not known: ${brief(book.reason)}`);
      if (journal.status === 'fulfilled' && Array.isArray(journal.value['lines'])) v.journal = journal.value['lines'] as JournalLine[];
      else v.problems.push(`the signer's journal could not be read${journal.status === 'rejected' ? `: ${brief(journal.reason)}` : ''}`);
      return v;
    },
    pause: async (team: string, reason: string): Promise<void> => { await call('POST', '/v1/owner/pause', { team, reason }); },
    /** The owner's address, as the signer's configuration gives it. */
    async owner(): Promise<Address> {
      const a = (await call('GET', '/v1/owner/address'))['owner'];
      if (typeof a !== 'string' || !isAddress(a)) throw new Error('the signer gave no owner\'s address');
      return getAddress(a);
    },
  };
}
