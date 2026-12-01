// The checks that cost nothing: the wall, the token, the environment, the land's folder, the teams' repositories
// and their signer tokens, the programs' sandbox.
// The launcher runs them before it starts (preflight), and the doctor prints them before its real session. Each
// check returns lines { ok, must, text }: `ok` is true, false, or null for what is only reported; a line with
// `must` that is not ok stops the launcher.

import { connect, createServer } from 'node:net';
import { stat, access, writeFile, unlink, readFile, constants } from 'node:fs/promises';
import path from 'node:path';
import { openLand, agentsOf } from '../../land/index.mjs';
import { pathsOf } from './config.mjs';
import { roleFileOf } from './desk.mjs';
import { signerTokenFile } from './signer.mjs';
import { srtCommand } from './program.mjs';

export const pass = (text) => ({ ok: true, must: true, text }), fail = (text) => ({ ok: false, must: true, text }), report = (text) => ({ ok: null, must: false, text });

/** Does a local port answer this account? `true` when the connection opens. */
export function reaches(port, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const socket = connect({ host: '127.0.0.1', port });
    const end = (answer) => { socket.destroy(); resolve(answer); };
    socket.setTimeout(timeoutMs, () => end(false));
    socket.once('connect', () => end(true));
    socket.once('error', () => end(false));
  });
}

/**
 * A port this account listens on itself, one the wall keeps closed: with the wall up, even that is closed to it.
 * The port is named and not left to the system, whose own choices fall in the range the wall opens for the sandbox.
 */
async function wallStands(probe, port) {
  const server = createServer();
  // If something else already listens there, the probe is as good a test.
  await new Promise((ok) => { server.once('error', ok); server.listen(port, '127.0.0.1', ok); });
  try { return !(await probe(port)); } finally { server.close(); }
}

/**
 * The wall. A port that must be closed and answers is a failure. A port that should be open is only reported: a
 * refusal looks the same whether the wall closes it or nothing listens there.
 */
export async function checkWall(config, probe = reaches) {
  const lines = [];
  for (const port of config.wall.closed) lines.push((await probe(port)) ? fail(`the wall: port ${port} answers this account, and it must be closed to it`) : pass(`the wall: port ${port} is closed to this account`));
  for (const port of config.wall.open) lines.push((await probe(port)) ? pass(`the wall: port ${port} is open and something answers`) : report(`the wall: nothing answers on port ${port} (nothing listens there yet, or it is closed)`));
  if (config.wall.selfTestPort) lines.push((await wallStands(probe, config.wall.selfTestPort)) ? pass('the wall: it stands (a port of this account\'s own, outside the open ones, is closed to it)') : fail('the wall: it is not up for this account (a port outside the open ones answers): run setup/wall.sh'));
  return lines;
}

/** The subscription token: a file of this account only, and not empty. */
export async function checkToken(config) {
  const file = pathsOf(config).tokenFile, s = await stat(file).catch(() => null);
  if (!s) return [fail(`the token: there is no ${file} (setup/jala-account.sh makes it)`)];
  const mode = (s.mode & 0o777).toString(8);
  return [mode === '600' ? pass(`the token: ${file} is readable by this account only (mode 600)`) : fail(`the token: ${file} has mode ${mode}, and it must be 600`), s.size > 0 ? pass('the token: it is not empty') : fail('the token: the file is empty')];
}

/** Nothing in the environment that would bill the API instead of the subscription. */
export function checkEnvironment(env = process.env) {
  const found = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN'].filter((k) => env[k]);
  return [found.length ? fail(`the environment: ${found.join(' and ')} is set, and would bill the API: unset it`) : pass('the environment: no API key')];
}

/** The land's folder: the launcher can write its state there and read the facts. */
export async function checkLand(config) {
  const lines = [], probe = path.join(config.landDir, `.launcher-probe-${process.pid}`);
  try { await writeFile(probe, ''); await unlink(probe); lines.push(pass(`the land: ${config.landDir} is writable`)); } catch (error) { lines.push(fail(`the land: ${config.landDir} is not writable (${error.code ?? error.message})`)); }
  try { JSON.parse(await readFile(path.join(config.landDir, 'facts.json'), 'utf8')); lines.push(pass('the land: facts.json is readable')); } catch (error) { lines.push(fail(`the land: facts.json is not readable (${error.code ?? error.message})`)); }
  return lines;
}

/** Each team's repository: there, a git repository, with the role of each of its agents. */
export async function checkTeams(facts) {
  const lines = [], there = (file) => access(file, constants.R_OK).then(() => true, () => false);
  for (const team of facts.teams) {
    if (!(await there(team.repository))) { lines.push(fail(`${team.id}: there is no repository at ${team.repository}`)); continue; }
    lines.push((await there(path.join(team.repository, '.git'))) ? pass(`${team.id}: ${team.repository} is a git repository`) : fail(`${team.id}: ${team.repository} is not a git repository`));
    const missing = [];
    for (const agent of agentsOf(facts, team.id)) if (!(await there(roleFileOf(team.repository, agent.role)))) missing.push(path.relative(team.repository, roleFileOf(team.repository, agent.role)));
    lines.push(missing.length ? fail(`${team.id}: ${missing.join(' and ')} missing`) : pass(`${team.id}: every agent has its role file`));
  }
  return lines;
}

/**
 * Each team's signer token, which the launcher gives its sessions. Only reported: a team without one works and
 * cannot sign, which is how it starts, before the owner's setup/signer.sh has run.
 */
export async function checkSignerTokens(config, facts) {
  const lines = [];
  for (const team of facts.teams) {
    const file = signerTokenFile(config, team.id), s = await stat(file).catch(() => null);
    lines.push(s?.size ? pass(`${team.id}: its signer token is there (${file})`) : report(`${team.id}: no signer token at ${file}: its sessions cannot sign (the owner's setup/signer.sh puts it there)`));
  }
  return lines;
}

/** srt, which the teams' programs run in: installed with the launcher, from its lockfile. */
export async function checkSrt(config) {
  let file = null;
  try { file = srtCommand(config).at(-1); await access(file); return [pass(`the programs' sandbox: srt is there (${file})`)]; } catch { /* said below */ }
  return [fail(`the programs' sandbox: srt is not installed${file ? ` at ${file}` : ''}: run pnpm install --frozen-lockfile in the launcher's folder (setup/jala-install.sh does)`)];
}

/** What must hold before the launcher starts. A dry run spawns no real session and no program, and needs no token and no srt. */
export async function preflight(config, { dry = false, probe = reaches, env = process.env } = {}) {
  const land = await checkLand(config);
  // The teams are those of the land's facts: with no facts to read, the land's check has said so already.
  const facts = failed(land).length ? null : openLand(config.landDir).loadFacts();
  const teams = facts ? [...(await checkTeams(facts)), ...(await checkSignerTokens(config, facts))] : [];
  return [...(await checkWall(config, probe)), ...(dry ? [] : [...(await checkToken(config)), ...(await checkSrt(config))]), ...checkEnvironment(env), ...land, ...teams];
}

export const failed = (lines) => lines.filter((l) => l.must && l.ok !== true);
export const printed = (line) => `${line.ok === true ? 'ok  ' : line.ok === false ? 'FAIL' : 'note'}  ${line.text}`;
