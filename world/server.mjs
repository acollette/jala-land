// The map's server. Node built-ins only, loopback only.
//
//   node world/server.mjs [--port 4100] [--sim [--day-seconds 240] [--start mon-15:00] [--seed 1] [--force]]
//                         [--sessions http://127.0.0.1:4000/api/sessions] [--state <file>] [--orders <file>]
//
//   GET  /               the map (static files of world/ only: index.html, draft.*, src/, assets/)
//   GET  /api/land       the state of the land, as land/state.json holds it, if it is valid
//   GET  /api/sessions   the live Claude sessions, from a claude-ville server if one answers, else { available: false }
//   POST /api/orders     one of the king's orders: checked, then appended to land/orders.jsonl with an id and a time
//
// The server never changes state.json: an order is carried out by the launcher (today, the simulator), and the map
// shows it done only when the state says so.

import { createServer } from 'node:http';
import { readFile, appendFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validateState, STATE_PATH, ORDERS_PATH } from '../land/state.mjs';
import { validateOrder, orderId, describeOrder } from '../land/orders.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const STATIC_FILES = new Set(['index.html', 'draft.html', 'draft.js']);
const STATIC_DIRECTORIES = ['src', 'assets'];
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml' };
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const MAX_BODY = 8 * 1024;
const SESSION_FIELDS = ['sessionId', 'provider', 'agentType', 'project', 'model', 'status', 'lastActivity', 'lastTool', 'lastToolInput', 'lastMessage', 'pendingTool', 'sessionEndedAt'];

/** The file a request path names inside world/, or null: only the map's own files, and nothing reached by "..". */
export function staticPath(pathname, root = ROOT) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { return null; }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  const parts = decoded.split('/').filter((p) => p !== '');
  if (parts.some((p) => p === '.' || p === '..' || p.startsWith('.'))) return null;
  const relative = parts.length ? parts.join('/') : 'index.html';
  const allowed = STATIC_FILES.has(relative) || (STATIC_DIRECTORIES.includes(parts[0]) && parts.length > 1);
  if (!allowed || !TYPES[path.extname(relative)]) return null;
  const file = path.resolve(root, relative);
  return file.startsWith(root + path.sep) ? file : null;
}

function send(res, status, body, headers = {}) {
  const text = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(text);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/**
 * The server, not yet listening. `statePath` and `ordersPath` default to the land's; `sessionsUrl` is the claude-ville
 * endpoint asked for live sessions; `now` is the clock (for tests).
 */
export function createLandServer({ statePath = STATE_PATH, ordersPath = ORDERS_PATH, sessionsUrl = 'http://127.0.0.1:4000/api/sessions', root = ROOT, now = Date.now } = {}) {
  let seq = 0, appending = Promise.resolve(), sessionsCache = { at: 0, body: null };

  async function land(res) {
    let text;
    try { text = await readFile(statePath, 'utf8'); } catch { return send(res, 503, { error: 'the land has no state yet (land/state.json is missing)' }); }
    let state;
    try { state = JSON.parse(text); } catch { return send(res, 500, { error: 'land/state.json is not JSON' }); }
    const problems = validateState(state);
    if (problems.length) return send(res, 500, { error: 'land/state.json is not a valid state', problems: problems.slice(0, 20) });
    // The server's clock rides along, so that a viewer whose own clock is off still places the land's time right.
    return send(res, 200, text, { 'X-Land-Server-Time': String(now()) });
  }

  async function sessions(res) {
    if (now() - sessionsCache.at < 1000 && sessionsCache.body) return send(res, 200, sessionsCache.body);
    let body = { available: false };
    try {
      const answer = await fetch(sessionsUrl, { signal: AbortSignal.timeout(1500), headers: { Accept: 'application/json' } });
      if (answer.ok) {
        const data = await answer.json();
        if (Array.isArray(data?.sessions)) {
          // Only what the map shows: who is live and what it is doing.
          body = { available: true, timestamp: data.timestamp ?? now(), sessions: data.sessions.map((s) => Object.fromEntries(SESSION_FIELDS.filter((f) => s[f] !== undefined).map((f) => [f, s[f]]))) };
        }
      }
    } catch { /* no claude-ville server: the agents are simply present */ }
    sessionsCache = { at: now(), body };
    return send(res, 200, body);
  }

  async function orders(req, res) {
    if (!String(req.headers['content-type'] ?? '').includes('application/json')) return send(res, 415, { recorded: false, problems: ['an order is posted as application/json'] });
    let body;
    try { body = JSON.parse(await readBody(req)); } catch { return send(res, 400, { recorded: false, problems: ['the body is not JSON, or is too large'] }); }
    let teams;
    try { teams = Object.keys(JSON.parse(await readFile(statePath, 'utf8')).teams); } catch { teams = undefined; }
    const checked = validateOrder(body, teams ? { teams } : undefined);
    if (!checked.ok) return send(res, 400, { recorded: false, problems: checked.problems });
    const at = now(), order = { id: orderId(at, seq++), time: new Date(at).toISOString(), ...checked.order };
    // One line per order, appended one at a time so that two orders never interleave.
    const write = appending.then(() => appendFile(ordersPath, `${JSON.stringify(order)}\n`, 'utf8'));
    appending = write.catch(() => {});
    try { await write; } catch { return send(res, 500, { recorded: false, problems: ['the order could not be written'] }); }
    return send(res, 201, { recorded: true, order, summary: describeOrder(order) });
  }

  async function files(req, res, pathname) {
    const file = staticPath(pathname, root);
    if (!file) return send(res, 404, { error: 'not found' });
    try {
      // A link inside world/ must not lead out of it either.
      const real = await realpath(file), realRoot = await realpath(root);
      if (!real.startsWith(realRoot + path.sep)) return send(res, 404, { error: 'not found' });
      const data = await readFile(real);
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(real)], 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch { send(res, 404, { error: 'not found' }); }
  }

  return createServer(async (req, res) => {
    try {
      // Loopback only: a page elsewhere on the web must not read the land or give orders through the browser.
      const host = String(req.headers.host ?? '').replace(/:\d+$/, '');
      if (!LOCAL_HOSTS.has(host)) return send(res, 403, { error: 'this server answers on loopback only' });
      const origin = req.headers.origin;
      if (origin && new URL(origin).host !== req.headers.host) return send(res, 403, { error: 'cross-origin requests are refused' });
      const { pathname } = new URL(req.url, 'http://localhost');
      if (pathname === '/api/land' && req.method === 'GET') return await land(res);
      if (pathname === '/api/sessions' && req.method === 'GET') return await sessions(res);
      if (pathname === '/api/orders' && req.method === 'POST') return await orders(req, res);
      if (pathname.startsWith('/api/')) return send(res, 404, { error: 'no such endpoint' });
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'method not allowed' });
      return await files(req, res, pathname);
    } catch { return send(res, 400, { error: 'bad request' }); }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2), get = (name) => { const k = argv.indexOf(`--${name}`); return k >= 0 ? argv[k + 1] : undefined; };
  const port = Number(get('port') ?? process.env.PORT ?? 4100);
  const statePath = get('state') ? path.resolve(get('state')) : STATE_PATH, ordersPath = get('orders') ? path.resolve(get('orders')) : ORDERS_PATH;
  let sim = null;
  if (argv.includes('--sim')) {
    const { startSimulator, simOptions } = await import('../land/sim.mjs');
    sim = await startSimulator({ ...simOptions(argv), statePath, ordersPath, ...(get('state') ? { backupPath: `${statePath}.before-sim` } : {}) });
  }
  const server = createLandServer({ statePath, ordersPath, sessionsUrl: get('sessions') });
  server.listen(port, '127.0.0.1', () => console.log(`Jala Land: http://127.0.0.1:${port}/${sim ? '  (simulated land)' : ''}`));
  const stop = async () => { server.close(); server.closeAllConnections?.(); if (sim) await sim.stop(); process.exit(0); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}
