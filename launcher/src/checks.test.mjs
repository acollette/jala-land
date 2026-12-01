import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { chmod, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { makeConfig, pathsOf } from './config.mjs';
import { reaches, checkWall, checkToken, checkEnvironment, checkLand, checkTeams, checkSignerTokens, checkSrt, preflight, failed, printed } from './checks.mjs';
import { signerTokenFile } from './signer.mjs';
import { makeWorld } from './testing.mjs';

const texts = (lines) => lines.map((l) => `${l.ok === true ? 'ok' : l.ok === false ? 'FAIL' : 'note'} ${l.text}`);

test('a local port answers or does not', async (t) => {
  const server = createServer();
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const { port } = server.address();
  assert.equal(await reaches(port), true);
  await new Promise((ok) => server.close(ok));
  assert.equal(await reaches(port), false);
});

test('the wall: a port that must be closed and answers is a failure; an open port that does not answer is only reported', async () => {
  const config = makeConfig({ wall: { closed: [5441, 9151], open: [9470, 4100], selfTestPort: 30470 } });
  // Behind the wall: only what is open answers, and the launcher's own port outside the open ones does not.
  const behind = await checkWall(config, async (port) => port === 9470);
  assert.deepEqual(texts(behind), [
    'ok the wall: port 5441 is closed to this account', 'ok the wall: port 9151 is closed to this account', 'ok the wall: port 9470 is open and something answers',
    'note the wall: nothing answers on port 4100 (nothing listens there yet, or it is closed)', 'ok the wall: it stands (a port of this account\'s own, outside the open ones, is closed to it)',
  ]);
  assert.deepEqual(failed(behind), []);
  // Without the wall everything answers.
  const without = await checkWall(config, async () => true);
  assert.deepEqual(failed(without).map((l) => l.text), ['the wall: port 5441 answers this account, and it must be closed to it', 'the wall: port 9151 answers this account, and it must be closed to it', 'the wall: it is not up for this account (a port outside the open ones answers): run setup/wall.sh']);
  assert.deepEqual(await checkWall(makeConfig({ wall: { closed: [], open: [], selfTestPort: null } })), []);
});

test('the token is a file of this account only; no API key is in the environment', async (t) => {
  const w = await makeWorld(t), file = pathsOf(w.config).tokenFile;
  assert.deepEqual(failed(await checkToken(w.config)), []);
  await chmod(file, 0o644);
  assert.match(failed(await checkToken(w.config))[0].text, /has mode 644, and it must be 600/);
  await chmod(file, 0o600);
  await writeFile(file, '');
  assert.match(failed(await checkToken(w.config))[0].text, /the file is empty/);
  await rm(file);
  assert.match(failed(await checkToken(w.config))[0].text, /there is no .*claude-token/);
  assert.deepEqual(failed(checkEnvironment({ PATH: '/bin' })), []);
  assert.match(failed(checkEnvironment({ ANTHROPIC_API_KEY: 'sk' }))[0].text, /ANTHROPIC_API_KEY is set, and would bill the API/);
  assert.match(failed(checkEnvironment({ ANTHROPIC_API_KEY: 'sk', ANTHROPIC_AUTH_TOKEN: 't' }))[0].text, /ANTHROPIC_API_KEY and ANTHROPIC_AUTH_TOKEN/);
});

test('the land\'s folder must be writable and hold the facts; each team\'s repository must be there, a git repository, with its roles', async (t) => {
  const w = await makeWorld(t), [team] = w.facts.teams;
  assert.deepEqual(failed([...(await checkLand(w.config)), ...(await checkTeams(w.facts))]), []);
  assert.equal((await checkTeams(w.facts)).length, w.facts.teams.length * 2);
  await rm(path.join(team.repository, 'roles', `${w.facts.agents.find((a) => a.team === team.id).role}.md`));
  await rm(path.join(team.repository, '.git'), { recursive: true });
  assert.deepEqual(failed(await checkTeams(w.facts)).map((l) => l.text.replace(team.repository, '<repo>')), [`${team.id}: <repo> is not a git repository`, `${team.id}: roles/${w.facts.agents.find((a) => a.team === team.id).role}.md missing`]);
  await rm(team.repository, { recursive: true });
  assert.match(failed(await checkTeams(w.facts))[0].text, /there is no repository at/);
  await rm(path.join(w.landDir, 'facts.json'));
  assert.match(failed(await checkLand(w.config))[0].text, /facts\.json is not readable \(ENOENT\)/);
  const nowhere = makeConfig({ ...w.config, landDir: path.join(w.root, 'no-such-folder') });
  assert.deepEqual(failed(await checkLand(nowhere)).length, 2);
});

test('each team\'s signer token is reported, and its absence fails nothing', async (t) => {
  const w = await makeWorld(t), [first, second] = w.facts.teams;
  await mkdir(path.dirname(signerTokenFile(w.config, first.id)), { recursive: true });
  await writeFile(signerTokenFile(w.config, first.id), 'x'.repeat(64), { mode: 0o600 });
  const lines = await checkSignerTokens(w.config, w.facts);
  assert.deepEqual(lines.map((l) => l.ok), [true, null]);
  assert.match(lines[1].text, new RegExp(`^${second.id}: no signer token at .*: its sessions cannot sign`));
  assert.deepEqual(failed(await preflight(w.config, { env: {} })), []);
});

test('the programs\' sandbox: srt installed with the launcher, or the one the configuration names, must be there', async (t) => {
  const w = await makeWorld(t);
  assert.match((await checkSrt(makeConfig()))[0].text, /^the programs' sandbox: srt is there \(.*\/@anthropic-ai\/sandbox-runtime\/dist\/cli\.js\)$/);
  assert.deepEqual(failed(await checkSrt(w.config)), []);
  const missing = makeConfig({ ...w.config, program: { ...w.config.program, srt: path.join(w.root, 'no-srt') } });
  assert.match(failed(await checkSrt(missing))[0].text, /srt is not installed at .*no-srt: run pnpm install --frozen-lockfile in the launcher's folder/);
  assert.equal(failed(await preflight(missing, { env: {} })).length, 1);
  assert.deepEqual(failed(await preflight(missing, { env: {}, dry: true })), []);
});

test('before it starts the launcher needs the wall, the token, no API key, the land and the teams\' repositories; a dry run needs no token', async (t) => {
  const w = await makeWorld(t);
  assert.deepEqual(failed(await preflight(w.config, { env: {} })), []);
  assert.equal((await preflight(w.config, { env: {} })).filter((l) => /is a git repository/.test(l.text)).length, w.facts.teams.length);
  assert.equal(failed(await preflight(w.config, { env: { ANTHROPIC_API_KEY: 'sk' } })).length, 1);
  await rm(pathsOf(w.config).tokenFile);
  assert.equal(failed(await preflight(w.config, { env: {} })).length, 1);
  assert.deepEqual(failed(await preflight(w.config, { env: {}, dry: true })), []);
  assert.equal(printed({ ok: true, must: true, text: 'fine' }), 'ok    fine');
  assert.equal(printed({ ok: false, must: true, text: 'bad' }), 'FAIL  bad');
  assert.equal(printed({ ok: null, must: false, text: 'so' }), 'note  so');
});
