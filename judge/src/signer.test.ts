import { describe, expect, it } from 'vitest';
import { signerClient } from './signer.js';
import { fakeFetch } from './testkit.js';

const URL_ = 'http://127.0.0.1:9470', WALLET = '0x00000000000000000000000000000000000000bb';

describe('the judge\'s client of the signer', () => {
  it('reads a team\'s address, pause, book labels and journal with the owner\'s token', () => {
    const asked: string[] = [];
    const fetcher = fakeFetch((url, init) => {
      asked.push(`${init?.method} ${url.slice(URL_.length)} ${(init?.headers as Record<string, string>).authorization}`);
      if (url.endsWith('/address')) return { body: { team: 'amm', address: WALLET } };
      if (url.endsWith('/book')) return { body: { team: 'amm', paused: false, entries: [{ chainId: 8453, address: '0xAbC0000000000000000000000000000000000001', label: 'Aave v3 pool', state: 'usable' }] } };
      return { body: { lines: [{ at: 1, action: 'send', verdict: 'sent' }] } };
    });
    return signerClient({ url: URL_, token: 't0ken', fetcher }).view('amm').then((v) => {
      expect(v).toEqual({ address: '0x00000000000000000000000000000000000000bb', paused: false, labels: { '8453:0xabc0000000000000000000000000000000000001': 'Aave v3 pool' }, journal: [{ at: 1, action: 'send', verdict: 'sent' }], problems: [] });
      expect(asked).toContain('GET /v1/owner/journal?team=amm&limit=200 Bearer t0ken');
    });
  });

  it('says so, with nothing known, when the signer does not answer or the token is missing', async () => {
    const down = await signerClient({ url: URL_, token: 't0ken', fetcher: fakeFetch(() => undefined) }).view('amm');
    expect(down).toMatchObject({ address: null, paused: null, journal: [] });
    expect(down.problems[0]).toBe(`the wallet's address is not known: the signer does not answer`);
    const untold = await signerClient({ url: URL_, token: { error: 'the owner\'s token cannot be read' }, fetcher: fakeFetch(() => ({ body: {} })) }).view('amm');
    expect(untold.problems[0]).toMatch(/token cannot be read/);
  });

  it('asks a pause with its reason, and reports a refusal', async () => {
    const bodies: unknown[] = [];
    const ok = signerClient({ url: URL_, token: 't', fetcher: fakeFetch((_, init) => { bodies.push(JSON.parse(String(init?.body))); return { body: { paused: true } }; }) });
    await ok.pause('amm', 'under 75 %');
    expect(bodies).toEqual([{ team: 'amm', reason: 'under 75 %' }]);
    const refused = signerClient({ url: URL_, token: 't', fetcher: fakeFetch(() => ({ status: 404, body: { error: 'no such team' } })) });
    await expect(refused.pause('amm', 'x')).rejects.toThrow('the signer said 404: no such team');
  });
});
