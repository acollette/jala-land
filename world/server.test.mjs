import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, copyFile, rm } from 'node:fs/promises';
import { request } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLandServer, staticPath } from './server.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

test('only the map\'s own files are served, and nothing reached by ".."', () => {
  assert.equal(staticPath('/', ROOT), path.join(ROOT, 'index.html'));
  assert.equal(staticPath('/src/main.js', ROOT), path.join(ROOT, 'src/main.js'));
  assert.equal(staticPath('/assets/chars/fable.png', ROOT), path.join(ROOT, 'assets/chars/fable.png'));
  assert.equal(staticPath('/draft.js', ROOT), path.join(ROOT, 'draft.js'));
  for (const bad of ['/server.mjs', '/order-check.mjs', '/package.json', '/src/geo.test.mjs', '/../land/state.json', '/src/../../land/state.json', '/src/%2e%2e/%2e%2e/land/state.json', '/src/..%2f..%2fland%2fstate.json', '/assets/../server.mjs', '/.git/config', '/src/.hidden.js', '/src', '/%00', '/src\\..\\server.mjs', '/%E0%A4%A']) assert.equal(staticPath(bad, ROOT), null, bad);
});

test('the server passes the land on, records the king\'s orders, and never changes the state', async (t) => {
  const land = await mkdtemp(path.join(os.tmpdir(), 'jala-land-'));
  t.after(() => rm(land, { recursive: true, force: true }));
  await copyFile(path.join(ROOT, '../land/facts.json'), path.join(land, 'facts.json'));
  const facts = JSON.parse(await readFile(path.join(land, 'facts.json'), 'utf8')), state = '{"version":1,"simulated":false}\n';
  // No claude-ville answers on this port: the sessions are "not available".
  const server = createLandServer({ land, sessionsUrl: 'http://127.0.0.1:9/api/sessions', now: () => 1796000000000 });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (body, headers = {}) => fetch(`${base}/api/orders`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });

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
  assert.equal((await post({ kind: 'tavern.dismiss' }, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await post({ kind: 'tavern.dismiss' }, { Origin: 'http://elsewhere.example' })).status, 403);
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
