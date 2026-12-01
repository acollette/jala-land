// The map's server. Node built-ins only, loopback only.
//
//   node world/server.mjs [--port 4100] [--land <folder>] [--owner-dir ~/.jala-land-owner] [--sessions http://127.0.0.1:4000/api/sessions]
//
//   GET  /               the map (static files of world/ only: index.html, draft.*, src/, assets/)
//   GET  /api/facts      the facts of the land (its facts.json): the islands, the teams, the agents, the orders
//   GET  /api/land       the state of the land (its state.json), as its writer left it
//   GET  /api/judge      the judge's figures of each team's wallet (its judge.json), as the judge left them
//   GET  /api/sessions   the live Claude sessions, from a claude-ville server if one answers, else { available: false }
//   POST /api/orders     one of the Patron's orders: checked, then appended to the land's orders.jsonl with an id and a time
//   GET  /api/book       each team's book of contracts, from the signer, read with the owner's token
//   POST /api/book/accept, /api/book/refuse   { team, chain, address }: the owner's answer to a contract, passed to the signer
//
// The land is another part: this server meets it at its four files and nowhere else. It never changes state.json:
// an order is carried out by the launcher (today, the land's simulator), and the map shows it done only when the
// state says so. The signer is another part too: this server meets it at its routes (signer.mjs).
//
// Every POST comes from the map's own page or is refused: a page elsewhere, open in the owner's browser, must not
// give orders or accept contracts through it.

import { createServer } from 'node:http';
import { readFile, appendFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkOrder, orderId } from './order-check.mjs';
import { checkContract, bookView } from './book.mjs';
import { ownerSigner, DEFAULT_OWNER_DIR } from './signer.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const LAND = path.resolve(ROOT, '../land');
const STATIC_FILES = new Set(['index.html', 'draft.html', 'draft.js']);
const STATIC_DIRECTORIES = ['src', 'assets'];
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const MAX_BODY = 8 * 1024;
const NO_TEAMS = 'the land has no facts: nothing says which teams there are';
const SESSION_FIELDS = ['sessionId', 'project', 'lastActivity', 'lastTool', 'lastToolInput', 'lastMessage', 'pendingTool', 'sessionEndedAt'];

/** The file a request path names inside world/, or null: only the map's own files, and nothing reached by "..". */
export function staticPath(pathname, root = ROOT) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { return null; }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  const parts = decoded.split('/').filter((p) => p !== '');
  if (parts.some((p) => p.startsWith('.'))) return null;
  const relative = parts.length ? parts.join('/') : 'index.html';
  const allowed = STATIC_FILES.has(relative) || (STATIC_DIRECTORIES.includes(parts[0]) && parts.length > 1);
  if (!allowed || !TYPES[path.extname(relative)]) return null;
  const file = path.resolve(root, relative);
  return file.startsWith(root + path.sep) ? file : null;
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    // Too large a body is heard out and refused, so that its sender gets the answer; a flood is cut.
    req.on('data', (c) => { size += c.length; if (size <= MAX_BODY) chunks.push(c); else if (size > 64 * MAX_BODY) req.destroy(); });
    req.on('end', () => (size > MAX_BODY ? reject(new Error('too large')) : resolve(Buffer.concat(chunks).toString('utf8'))));
    req.on('error', reject);
  });
}

/** Why a POST is refused, or null: it must come from the map's own page, as JSON. */
export function postProblem(headers, port) {
  if (![`http://127.0.0.1:${port}`, `http://localhost:${port}`].includes(headers.origin)) return 'a POST is taken from the map\'s own page only';
  if (String(headers['content-type'] ?? '').split(';')[0].trim().toLowerCase() !== 'application/json') return 'a POST is application/json';
  return null;
}

/**
 * The server, not yet listening. `land` is the land's folder (its facts.json, state.json, judge.json and orders.jsonl);
 * `ownerDir` the owner's folder, where the signer's port and the owner's token are read; `sessionsUrl` is the
 * claude-ville endpoint asked for live sessions; `now` is the clock (for tests).
 */
export function createLandServer({ land = LAND, ownerDir = DEFAULT_OWNER_DIR, sessionsUrl = 'http://127.0.0.1:4000/api/sessions', root = ROOT, now = Date.now } = {}) {
  const file = (name) => path.join(land, name), signer = ownerSigner(ownerDir);
  let seq = 0, appending = Promise.resolve(), sessionsCache = { at: 0, body: null };

  /** The land's facts, or null when they cannot be read. */
  async function readFacts() {
    try { return JSON.parse(await readFile(file('facts.json'), 'utf8')); } catch { return null; }
  }

  /** One of the land's JSON files, passed on as it is if it is JSON. */
  async function pass(res, name, headers) {
    let text;
    try { text = await readFile(file(name), 'utf8'); } catch { return send(res, 503, { error: `the land has no ${name}` }); }
    try { JSON.parse(text); } catch { return send(res, 500, { error: `the land's ${name} is not JSON` }); }
    return send(res, 200, text, headers);
  }

  async function sessions(res) {
    if (now() - sessionsCache.at < 1000 && sessionsCache.body) return send(res, 200, sessionsCache.body);
    let body = { available: false };
    try {
      const answer = await fetch(sessionsUrl, { signal: AbortSignal.timeout(1500), headers: { Accept: 'application/json' } });
      const data = answer.ok ? await answer.json() : null;
      // Only what the map shows: who is live and what it is doing.
      if (Array.isArray(data?.sessions)) body = { available: true, sessions: data.sessions.map((s) => Object.fromEntries(SESSION_FIELDS.filter((f) => s[f] !== undefined).map((f) => [f, s[f]]))) };
    } catch { /* no claude-ville server: the agents are simply present */ }
    sessionsCache = { at: now(), body };
    return send(res, 200, body);
  }

  async function orders(req, res) {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch { return send(res, 400, { recorded: false, problems: ['the body is not JSON, or is too large'] }); }
    const facts = await readFacts();
    if (!facts) return send(res, 503, { recorded: false, problems: ['the land has no facts: nothing says which orders it takes'] });
    const checked = checkOrder(body, facts.orders, facts.teams.map((t) => t.id));
    if (!checked.ok) return send(res, 400, { recorded: false, problems: checked.problems });
    const at = now(), order = { id: orderId(at, seq++), time: new Date(at).toISOString(), ...checked.order };
    // One line per order, appended one at a time so that two orders never interleave.
    const write = appending.then(() => appendFile(file('orders.jsonl'), `${JSON.stringify(order)}\n`, 'utf8'));
    appending = write.catch(() => {});
    try { await write; } catch { return send(res, 500, { recorded: false, problems: ['the order could not be written'] }); }
    return send(res, 201, { recorded: true, order });
  }

  /** Every team's book, or for a team the signer could not give, why. */
  async function book(res) {
    const facts = await readFacts();
    if (!facts) return send(res, 503, { problem: NO_TEAMS });
    const books = await Promise.all(facts.teams.map((t) => signer.book(t.id).then((b) => bookView(b, facts.chains)).catch((err) => ({ problem: err.message }))));
    return send(res, 200, { teams: Object.fromEntries(facts.teams.map((t, k) => [t.id, books[k]])) });
  }

  /** `verb`: accept or refuse, the signer's owner route of that name. */
  async function answer(req, res, verb) {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch { return send(res, 400, { ok: false, problems: ['the body is not JSON, or is too large'] }); }
    const facts = await readFacts();
    if (!facts) return send(res, 503, { ok: false, problems: [NO_TEAMS] });
    const checked = checkContract(body, facts);
    if (!checked.ok) return send(res, 400, { ok: false, problems: checked.problems });
    try { await signer[verb](checked.contract); } catch (err) { return send(res, 502, { ok: false, problems: [err.message] }); }
    return send(res, 200, { ok: true });
  }

  async function files(req, res, pathname) {
    const wanted = staticPath(pathname, root);
    if (!wanted) return send(res, 404, { error: 'not found' });
    try {
      // A link inside world/ must not lead out of it either.
      const real = await realpath(wanted), realRoot = await realpath(root);
      if (!real.startsWith(realRoot + path.sep)) return send(res, 404, { error: 'not found' });
      const data = await readFile(real);
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(real)], 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch { send(res, 404, { error: 'not found' }); }
  }

  return createServer(async (req, res) => {
    try {
      // Loopback only: a page elsewhere on the web must not read the land or give orders through the browser.
      if (!LOCAL_HOSTS.has(String(req.headers.host ?? '').replace(/:\d+$/, ''))) return send(res, 403, { error: 'this server answers on loopback only' });
      if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) return send(res, 403, { error: 'cross-origin requests are refused' });
      const { pathname } = new URL(req.url, 'http://localhost'), get = req.method === 'GET';
      if (req.method === 'POST') { const problem = postProblem(req.headers, req.socket.localPort); if (problem) return send(res, 403, { error: problem }); }
      if (pathname === '/api/facts' && get) return await pass(res, 'facts.json');
      // The server's clock rides along, so that a viewer whose own clock is off still places the land's time right.
      if (pathname === '/api/land' && get) return await pass(res, 'state.json', { 'X-Land-Server-Time': String(now()) });
      if (pathname === '/api/judge' && get) return await pass(res, 'judge.json');
      if (pathname === '/api/sessions' && get) return await sessions(res);
      if (pathname === '/api/orders' && req.method === 'POST') return await orders(req, res);
      if (pathname === '/api/book' && get) return await book(res);
      if ((pathname === '/api/book/accept' || pathname === '/api/book/refuse') && req.method === 'POST') return await answer(req, res, pathname.slice('/api/book/'.length));
      if (pathname.startsWith('/api/')) return send(res, 404, { error: 'no such endpoint' });
      if (!get && req.method !== 'HEAD') return send(res, 405, { error: 'method not allowed' });
      return await files(req, res, pathname);
    } catch { return send(res, 400, { error: 'bad request' }); }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2), get = (name) => { const k = argv.indexOf(`--${name}`); return k >= 0 ? argv[k + 1] : undefined; };
  const port = Number(get('port') ?? 4100);
  const server = createLandServer({ land: get('land') && path.resolve(get('land')), ownerDir: get('owner-dir') && path.resolve(get('owner-dir')), sessionsUrl: get('sessions') });
  server.listen(port, '127.0.0.1', () => console.log(`Jala Land: http://127.0.0.1:${port}/`));
  const stop = () => { server.close(); server.closeAllConnections(); process.exit(0); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}
