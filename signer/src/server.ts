/**
 * The signer's door: HTTP on loopback only, JSON in and out, amounts as decimal strings. A caller is known by its
 * bearer token: a team's token acts for that team and no other, the owner's token does the owner's actions and may
 * read a team's address and book. Nothing answered or logged here holds a token or a key: answers are built from the
 * service's results only, and errors pass through `brief`.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { getAddress, isAddress, type Address, type Hex } from 'viem';
import type { Tokens } from './config.js';
import { brief } from './errors.js';
import type { Outcome, Service } from './service.js';

const OWNER = 'owner';

const digest = (s: string) => createHash('sha256').update(s).digest();

/**
 * Who a token belongs to: 'owner', a team id, or null. Digests are compared, so the lengths are equal and the time
 * taken says nothing about the token; every known token is tried, so it says nothing about whose it nearly was.
 */
export function callerOf(tokens: Tokens): (authorization: string | undefined) => string | null {
  const known = [[OWNER, digest(tokens.owner)] as const, ...Object.entries(tokens.teams).map(([team, t]) => [team, digest(t)] as const)];
  return (authorization) => {
    const m = /^Bearer (.+)$/.exec(authorization ?? '');
    const shown = digest(m?.[1] ?? '');
    let who: string | null = null;
    for (const [name, d] of known) if (timingSafeEqual(shown, d) && m) who = name;
    return who;
  };
}

/** A request that cannot be understood: answered 400 with its sentence. */
class Bad extends Error {}

class Reply {
  constructor(readonly status: number, readonly body: unknown) {}
}

type Fields = Record<string, unknown>;

const MAX_UINT256 = 2n ** 256n - 1n;

function address(o: Fields, key: string): Address {
  const v = o[key];
  if (typeof v !== 'string' || !isAddress(v)) throw new Bad(`"${key}" must be an address`);
  return getAddress(v);
}

function amount(o: Fields, key: string, missing?: bigint): bigint {
  const v = o[key];
  if (v === undefined && missing !== undefined) return missing;
  // A decimal string, since JSON has no integer wide enough; a small whole number is taken too.
  const n = typeof v === 'string' && /^\d{1,78}$/.test(v) ? BigInt(v) : typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? BigInt(v) : null;
  if (n === null || n > MAX_UINT256) throw new Bad(`"${key}" must be a whole amount, as a decimal string`);
  return n;
}

function chain(o: Fields): number | string {
  const v = o['chain'];
  if (typeof v === 'number' && Number.isSafeInteger(v) && v > 0) return v;
  if (typeof v === 'string' && /^[A-Za-z0-9-]{1,32}$/.test(v)) return v;
  throw new Bad('"chain" must be a chain id or a chain name');
}

function data(o: Fields): Hex {
  const v = o['data'] ?? '0x';
  if (typeof v !== 'string' || !/^0x(?:[0-9a-fA-F]{2})*$/.test(v)) throw new Bad('"data" must be hex bytes');
  return v as Hex;
}

function text(o: Fields, key: string, max: number, missing?: string): string {
  const v = o[key] ?? missing;
  if (typeof v !== 'string' || v.length > max) throw new Bad(`"${key}" must be a text of at most ${max} characters`);
  return v;
}

/** The outcome of a send or a withdrawal as an answer: 200 mined, 403 refused, 502 allowed and yet not done. */
function answer(o: Outcome): Reply {
  if (o.kind === 'sent') return new Reply(200, { hash: o.hash, block: o.block });
  if (o.kind === 'refused') return new Reply(403, { refused: o.reason });
  return new Reply(502, { error: o.reason, ...(o.hash ? { hash: o.hash } : {}) });
}

/** Reads a JSON object, keeping at most `limit` bytes: what comes beyond is dropped as it arrives, then refused. */
function body(req: IncomingMessage, limit: number): Promise<Fields> {
  return new Promise((resolve, reject) => {
    let size = 0;
    let chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) chunks = [];
      else chunks.push(chunk);
    });
    req.on('error', reject);
    req.on('end', () => {
      if (size > limit) return reject(new Reply(413, { error: `the request is larger than ${limit} bytes` }));
      try {
        const json: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (typeof json !== 'object' || json === null || Array.isArray(json)) throw new Error('not an object');
        resolve(json as Fields);
      } catch {
        reject(new Bad('the request must be a JSON object'));
      }
    });
  });
}

export interface ServerOptions {
  service: Service;
  tokens: Tokens;
  /** Calldata is small; this bounds what one request can make the signer hold. */
  maxBodyBytes?: number;
  /** Told of what went wrong inside, already cut down to a sentence without secrets. */
  onError?: (message: string) => void;
}

export function signerServer(o: ServerOptions): Server {
  const { service } = o;
  const caller = callerOf(o.tokens);
  const limit = o.maxBodyBytes ?? 256 * 1024;

  const team = (name: unknown): string => {
    if (typeof name !== 'string' || !service.teams.includes(name)) throw new Reply(404, { error: 'no such team' });
    return name;
  };

  async function route(req: IncomingMessage): Promise<Reply> {
    const url = new URL(req.url ?? '/', 'http://signer');
    // The token first: a caller without one learns nothing, not even which routes exist.
    const who = caller(req.headers.authorization);
    if (!who) return new Reply(401, { error: 'a valid bearer token is needed' });

    const parts = url.pathname.split('/').filter((p) => p !== '');
    const [version, scope, what] = parts;
    if (parts.length !== 3 || version !== 'v1' || scope === undefined || what === undefined) return new Reply(404, { error: 'no such route' });
    const method = req.method ?? '';
    const asked = `${method} ${what}`;

    if (scope === OWNER) {
      if (who !== OWNER) return new Reply(403, { error: 'only the owner may do this' });
      if (asked === 'GET address') return new Reply(200, { owner: service.owner });
      if (asked === 'GET journal') {
        const n = Number(url.searchParams.get('limit') ?? '200');
        if (!Number.isInteger(n) || n < 1 || n > 10_000) throw new Bad('"limit" must be between 1 and 10000');
        return new Reply(200, { lines: service.journal(team(url.searchParams.get('team')), n) });
      }
      if (method !== 'POST' || !['accept', 'refuse', 'pause', 'resume', 'withdraw'].includes(what)) return new Reply(404, { error: 'no such route' });
      const b = await body(req, limit);
      const t = team(b['team']);
      if (what === 'pause') {
        service.pause(t, text(b, 'reason', 200, ''));
        return new Reply(200, { paused: true });
      }
      if (what === 'resume') {
        service.resume(t);
        return new Reply(200, { paused: false });
      }
      if (what === 'withdraw') {
        const wei = amount(b, 'amount');
        if (wei === 0n) throw new Bad('"amount" must be more than zero');
        return answer(await service.withdraw(t, { chain: chain(b), amount: wei, ...(b['token'] === undefined ? {} : { token: address(b, 'token') }) }));
      }
      const done = what === 'accept'
        ? service.accept(t, { chain: chain(b), address: address(b, 'address'), label: text(b, 'label', 80, '') })
        : service.refuse(t, { chain: chain(b), address: address(b, 'address') });
      return done.ok ? new Reply(200, { ok: true }) : new Reply(403, { refused: done.reason });
    }

    // A team's token acts for its own team only, whether or not the other one exists.
    if (who !== OWNER && who !== scope) return new Reply(403, { error: `this token does not act for ${scope}` });
    const t = team(scope);
    if (asked === 'GET address') return new Reply(200, { team: t, address: await service.address(t) });
    if (asked === 'GET book') return new Reply(200, service.book(t));
    if (asked !== 'POST send' && asked !== 'POST propose') return new Reply(404, { error: 'no such route' });
    // The owner reads; he does not act as a team. His own actions are under /v1/owner.
    if (who === OWNER) return new Reply(403, { error: 'the owner\'s token does not act as a team' });
    const b = await body(req, limit);
    if (what === 'send') return answer(await service.send(t, { chain: chain(b), to: address(b, 'to'), data: data(b), value: amount(b, 'value', 0n) }));
    const done = await service.propose(t, { chain: chain(b), address: address(b, 'address'), label: text(b, 'label', 80), reason: text(b, 'reason', 500) });
    return done.ok ? new Reply(200, { state: done.state, ...(done.usableAt === undefined ? {} : { usableAt: done.usableAt }) }) : new Reply(403, { refused: done.reason });
  }

  return createServer((req, res) => {
    route(req)
      .catch((e: unknown) => {
        if (e instanceof Reply) return e;
        if (e instanceof Bad) return new Reply(400, { error: e.message });
        const message = brief(e);
        o.onError?.(message);
        return new Reply(500, { error: `the signer failed: ${message}` });
      })
      .then((reply) => {
        // The request may not have been read to its end (a 401, a 404): let it drain so the answer can leave.
        req.resume();
        const json = JSON.stringify(reply.body, (_key, v: unknown) => (typeof v === 'bigint' ? v.toString() : v));
        res.writeHead(reply.status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...(reply.status === 401 ? { 'www-authenticate': 'Bearer' } : {}) });
        res.end(json);
      });
  });
}

/** Starts listening, on loopback and nowhere else: another machine cannot even reach the token check. */
export function listen(server: Server, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve((server.address() as AddressInfo).port));
  });
}
