import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, copyFile, rm } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLandServer, staticPath, postProblem } from './server.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

test('only the map\'s own files are served, and nothing reached by ".."', () => {
  assert.equal(staticPath('/', ROOT), path.join(ROOT, 'index.html'));
  assert.equal(staticPath('/src/main.js', ROOT), path.join(ROOT, 'src/main.js'));
  assert.equal(staticPath('/assets/chars/fable.png', ROOT), path.join(ROOT, 'assets/chars/fable.png'));
  assert.equal(staticPath('/draft.js', ROOT), path.join(ROOT, 'draft.js'));
  for (const bad of ['/server.mjs', '/order-check.mjs', '/package.json', '/src/geo.test.mjs', '/../land/state.json', '/src/../../land/state.json', '/src/%2e%2e/%2e%2e/land/state.json', '/src/..%2f..%2fland%2fstate.json', '/assets/../server.mjs', '/.git/config', '/src/.hidden.js', '/src', '/%00', '/src\\..\\server.mjs', '/%E0%A4%A']) assert.equal(staticPath(bad, ROOT), null, bad);
});

test('the server passes the land on, records the Patron\'s orders, and never changes the state', async (t) => {
  const land = await mkdtemp(path.join(os.tmpdir(), 'jala-land-'));
  t.after(() => rm(land, { recursive: true, force: true }));
  await copyFile(path.join(ROOT, '../land/facts.json'), path.join(land, 'facts.json'));
  const facts = JSON.parse(await readFile(path.join(land, 'facts.json'), 'utf8')), state = '{"version":1,"simulated":false}\n';
  // No claude-ville answers on this port: the sessions are "not available".
  const server = createLandServer({ land, sessionsUrl: 'http://127.0.0.1:9/api/sessions', now: () => 1796000000000 });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (body, headers = {}) => fetch(`${base}/api/orders`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base, ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });

  assert.equal((await fetch(`${base}/api/land`)).status, 503); // no state yet
  await writeFile(path.join(land, 'state.json'), state);
  const answer = await fetch(`${base}/api/land`);
  assert.equal(await answer.text(), state);
  assert.equal(answer.headers.get('x-land-server-time'), '1796000000000');
  assert.deepEqual((await (await fetch(`${base}/api/facts`)).json()).teams, facts.teams);
  assert.deepEqual(await (await fetch(`${base}/api/sessions`)).json(), { available: false });

  // The judge's file is passed on the same way: absent before the judge runs, refused when it is not JSON.
  const judged = await fetch(`${base}/api/judge`);
  assert.deepEqual([judged.status, (await judged.json()).error], [503, 'the land has no judge.json']);
  await writeFile(path.join(land, 'judge.json'), '{"version":1,');
  const broken = await fetch(`${base}/api/judge`);
  assert.deepEqual([broken.status, (await broken.json()).error], [500, 'the land\'s judge.json is not JSON']);
  const judge = '{"version":1,"updatedAt":"2026-12-01T10:00:00Z","teams":{}}\n';
  await writeFile(path.join(land, 'judge.json'), judge);
  assert.equal(await (await fetch(`${base}/api/judge`)).text(), judge);

  const team = facts.teams[0].id, recorded = await post({ kind: 'team.pause', team, more: true });
  assert.equal(recorded.status, 201);
  assert.deepEqual(await recorded.json(), { recorded: true, order: { id: 'o-1796000000000-0000', time: new Date(1796000000000).toISOString(), kind: 'team.pause', team } });
  assert.equal((await post({ kind: 'tavern.say', text: 'Well done.' })).status, 201);
  assert.equal((await post({ kind: 'team.pause', team: 'nobody' })).status, 400);
  assert.equal((await post('{not json')).status, 400);
  assert.equal((await post({ kind: 'tavern.say', text: 'x'.repeat(20000) })).status, 400);
  // A POST from anything but the map's own page, or not as JSON, is refused: a form elsewhere cannot give an order.
  assert.equal((await post({ kind: 'tavern.dismiss' }, { 'Content-Type': 'text/plain' })).status, 403);
  assert.equal((await post({ kind: 'tavern.dismiss' }, { Origin: 'http://elsewhere.example' })).status, 403);
  assert.equal((await fetch(`${base}/api/orders`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"kind":"tavern.dismiss"}' })).status, 403);
  const lines = (await readFile(path.join(land, 'orders.jsonl'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(lines.map((o) => [o.id, o.kind]), [['o-1796000000000-0000', 'team.pause'], ['o-1796000000000-0001', 'tavern.say']]);
  assert.equal(await readFile(path.join(land, 'state.json'), 'utf8'), state);

  assert.equal((await fetch(`${base}/`)).headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal((await fetch(`${base}/server.mjs`)).status, 404);
  assert.equal((await fetch(`${base}/api/nothing`)).status, 404);
  assert.equal((await fetch(`${base}/src/main.js`, { method: 'DELETE' })).status, 405);
  // A page elsewhere that resolves its own name to this machine is refused by the name it asks for.
  const status = await new Promise((ok) => request(`${base}/api/land`, { headers: { Host: 'elsewhere.example' } }, (res) => { res.resume(); ok(res.statusCode); }).end());
  assert.equal(status, 403);
});

test('a POST is taken only from the map\'s own page, as JSON', () => {
  const json = 'application/json';
  assert.equal(postProblem({ origin: 'http://127.0.0.1:4100', 'content-type': json }, 4100), null);
  assert.equal(postProblem({ origin: 'http://localhost:4100', 'content-type': 'application/json; charset=utf-8' }, 4100), null);
  for (const origin of [undefined, 'null', 'http://127.0.0.1:4000', 'http://elsewhere.example', 'https://127.0.0.1:4100']) assert.match(postProblem({ origin, 'content-type': json }, 4100), /own page/, String(origin));
  for (const type of [undefined, 'text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain; application/json']) assert.match(postProblem({ origin: 'http://127.0.0.1:4100', 'content-type': type }, 4100), /application\/json/, String(type));
});

test('the owner answers a team\'s proposed contract through the signer, with his token, and the token never reaches the page', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'jala-book-')), land = path.join(dir, 'land'), ownerDir = path.join(dir, 'owner');
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(land); await mkdir(path.join(ownerDir, 'signer', 'tokens'), { recursive: true });
  await copyFile(path.join(ROOT, '../land/facts.json'), path.join(land, 'facts.json'));
  const facts = JSON.parse(await readFile(path.join(land, 'facts.json'), 'utf8')), [team, ...others] = facts.teams.map((x) => x.id), [chain] = facts.chains;
  const each = (f) => Object.fromEntries(facts.teams.map((x) => [x.id, f(x.id)]));
  const TOKEN = 'test-owner-token-'.padEnd(64, 'x'), WAITING = `0x${'ab'.repeat(20)}`, ALLOWED = `0x${'cd'.repeat(20)}`;

  // The signer, mocked: it answers the owner's token only, and remembers what it was asked.
  const asked = [];
  const mock = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      asked.push({ method: req.method, url: req.url, auth: req.headers.authorization, body: body && JSON.parse(body) });
      const reply = (status, json) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(json)); };
      if (req.headers.authorization !== `Bearer ${TOKEN}`) return reply(401, { error: 'unauthorized' });
      if (req.url === `/v1/${team}/book`) return reply(200, { team, paused: false, entries: [
        { chainId: chain.id, address: WAITING, label: 'A pool', reason: 'We want to provide liquidity there.', by: 'team', proposedAt: 1796000000, state: 'waiting', usableAt: 1796086400 },
        { chainId: chain.id, address: ALLOWED, label: 'Router', reason: '', by: 'owner', proposedAt: 1795000000, state: 'allowed' },
      ] });
      if (others.some((id) => req.url === `/v1/${id}/book`)) return reply(200, { team: 'other', paused: false });
      if (req.url === '/v1/owner/accept') return reply(200, { ok: true });
      if (req.url === '/v1/owner/refuse') return reply(403, { error: 'not in the book' });
      return reply(404, { error: 'no such route' });
    });
  });
  await new Promise((ok) => mock.listen(0, '127.0.0.1', ok));
  t.after(() => { mock.close(); mock.closeAllConnections(); });

  const server = createLandServer({ land, ownerDir, sessionsUrl: 'http://127.0.0.1:9/api/sessions' });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const answer = (verb, body, headers = {}) => fetch(`${base}/api/book/${verb}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base, ...headers }, body: JSON.stringify(body) });

  // Before the signer is set up in the owner's folder, every team says so.
  assert.deepEqual(await (await fetch(`${base}/api/book`)).json(), { teams: each(() => ({ problem: 'the signer is not set up in the owner\'s folder' })) });
  await writeFile(path.join(ownerDir, 'signer', 'config.json'), JSON.stringify({ port: mock.address().port }));
  await writeFile(path.join(ownerDir, 'signer', 'tokens', 'owner.token'), `${TOKEN}\n`);

  const read = await fetch(`${base}/api/book`), text = await read.text();
  assert.equal(read.status, 200);
  assert.ok(!text.includes(TOKEN));
  assert.deepEqual(JSON.parse(text), { teams: {
    ...each(() => ({ problem: 'the signer\'s book is not one the map can read' })),
    [team]: { paused: false, entries: [
      { state: 'waiting', chain: chain.name, address: WAITING, label: 'A pool', reason: 'We want to provide liquidity there.', usableAt: new Date(1796086400000).toISOString() },
      { state: 'allowed', chain: chain.name, address: ALLOWED, label: 'Router', reason: '', usableAt: null },
    ] },
  } });

  const accepted = await answer('accept', { team, chain: chain.name, address: WAITING, label: 'ignored' });
  assert.deepEqual([accepted.status, await accepted.json()], [200, { ok: true }]);
  const refused = await answer('refuse', { team, chain: chain.name, address: ALLOWED });
  assert.deepEqual([refused.status, await refused.json()], [502, { ok: false, problems: ['the signer said 403: not in the book'] }]);
  assert.deepEqual(asked.filter((a) => a.method === 'POST').map((a) => [a.url, a.body]), [
    ['/v1/owner/accept', { team, chain: chain.name, address: WAITING }],
    ['/v1/owner/refuse', { team, chain: chain.name, address: ALLOWED }],
  ]);
  assert.ok(asked.every((a) => a.auth === `Bearer ${TOKEN}`));

  // What the facts do not know, or is not an address, never reaches the signer; nor does a POST from elsewhere.
  const before = asked.length;
  for (const bad of [{ team: 'nobody', chain: chain.name, address: WAITING }, { team, chain: 'moon', address: WAITING }, { team, chain: chain.name, address: '0x12' }, { team, chain: chain.name, address: `${WAITING}00` }]) {
    assert.equal((await answer('accept', bad)).status, 400, JSON.stringify(bad));
  }
  assert.equal((await answer('accept', { team, chain: chain.name, address: WAITING }, { Origin: 'http://elsewhere.example' })).status, 403);
  assert.equal((await answer('accept', { team, chain: chain.name, address: WAITING }, { 'Content-Type': 'text/plain' })).status, 403);
  assert.equal((await answer('pause', { team })).status, 404);
  assert.equal(asked.length, before);
});
