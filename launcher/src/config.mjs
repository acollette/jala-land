// The launcher's configuration: every path, cap, list and delay it uses, in one place. A configuration file gives
// only what differs from the defaults.

import { readFileSync } from 'node:fs';
import path from 'node:path';

/** The defaults, which are the deployment's: config.example.json states every key once, and README.md explains them. */
export const DEFAULTS = JSON.parse(readFileSync(new URL('../config.example.json', import.meta.url), 'utf8'));

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** `given` over `base`: objects are merged key by key, anything else (a list, a number) replaces. */
const merge = (base, given) => (isObject(base) && isObject(given) ? Object.fromEntries([...new Set([...Object.keys(base), ...Object.keys(given)])].map((k) => [k, k in given ? merge(base[k], given[k]) : base[k]])) : given);

// A variable that would bill the API, or a token, is never given through the configuration; nor is the signer's
// address, which is `signerUrl`.
const FORBIDDEN_ENV = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN', 'JALA_SIGNER_URL', 'JALA_SIGNER_BEARER'];

/** Everything wrong with a configuration, one sentence each. */
export function configProblems(c) {
  const bad = [], need = (ok, what) => { if (!ok) bad.push(what); };
  const positive = (v) => typeof v === 'number' && v > 0, ports = (v) => Array.isArray(v) && v.every((p) => Number.isInteger(p) && p > 0 && p < 65536);
  for (const key of ['home', 'path', 'claude', 'landDir', 'privateDir']) need(typeof c[key] === 'string' && c[key] !== '', `${key} must be a text`);
  for (const key of ['home', 'landDir', 'privateDir']) need(path.isAbsolute(String(c[key])), `${key} must be an absolute path`);
  for (const key of ['tickSeconds', 'sessionsAtOnce', 'activityWriteMs', 'dailyCapUsd', 'verdictWaitMinutes', 'backoffMinutes']) need(positive(c[key]), `${key} must be a number above 0`);
  need(Number.isInteger(c.askRounds) && c.askRounds >= 0, 'askRounds must be a whole number, 0 or more');
  need(isObject(c.wakes) && Number.isInteger(c.wakes.perDay) && c.wakes.perDay >= 0 && typeof c.wakes.gapMinutes === 'number' && c.wakes.gapMinutes >= 0, 'wakes must have perDay, a whole number, and gapMinutes, 0 or more');
  need(Array.isArray(c.models) && c.models.includes(c.defaultModel), 'defaultModel must be one of models');
  need(Array.isArray(c.efforts) && c.efforts.includes(c.defaultEffort), 'defaultEffort must be one of efforts');
  for (const [kind, k] of Object.entries(c.sessions ?? {})) {
    need(isObject(k) && positive(k.capUsd) && positive(k.minutes), `sessions.${kind} must have capUsd and minutes above 0`);
    need(k?.model === undefined || c.models?.includes(k.model), `sessions.${kind}.model must be one of models`);
  }
  need(isObject(c.sessionEnv) && Object.entries(c.sessionEnv).every(([k, v]) => typeof v === 'string' && !FORBIDDEN_ENV.includes(k)), `sessionEnv must hold texts, and never ${FORBIDDEN_ENV.join(', ')}`);
  need(typeof c.signerUrl === 'string' && /^http:\/\/127\.0\.0\.1:\d+$/.test(c.signerUrl), 'signerUrl must be http://127.0.0.1:<port>');
  need(isObject(c.wall) && ports(c.wall.closed) && ports(c.wall.open), 'wall.closed and wall.open must be lists of ports');
  need(isObject(c.settings) && Array.isArray(c.settings.allow) && isObject(c.settings.sandbox) && Array.isArray(c.settings.allowedDomains), 'settings must have allow, sandbox and allowedDomains');
  const p = c.program;
  need(isObject(p) && typeof p.script === 'string' && p.script !== '' && typeof p.folder === 'string' && p.folder !== '' && !path.isAbsolute(p.folder) && !p.folder.split('/').includes('..'), 'program must have a script and a folder inside the repository');
  need(positive(p?.logBytes) && positive(p?.retrySeconds?.first) && positive(p?.retrySeconds?.max) && (p?.srt === null || typeof p?.srt === 'string'), 'program must have logBytes and retrySeconds.first and .max above 0, and srt a text or null');
  need(isObject(c.strays) && (c.strays.everySeconds === null || positive(c.strays.everySeconds)), 'strays.everySeconds must be a number above 0, or null');
  need(isObject(c.doctor) && c.models?.includes(c.doctor.model) && positive(c.doctor.capUsd) && positive(c.doctor.minutes), 'doctor must have a model of models, capUsd and minutes');
  return bad;
}

/** The defaults with what a configuration file gives over them; refused if it does not hold together. */
export function makeConfig(given = {}) {
  const config = merge(DEFAULTS, given), bad = configProblems(config);
  if (bad.length) throw new Error(`the configuration is not usable: ${bad.join('; ')}`);
  return config;
}

/** The configuration of a file, or the defaults when there is no such file. */
export function loadConfig(file) {
  let text;
  try { text = readFileSync(file, 'utf8'); } catch (error) { if (error.code === 'ENOENT') return makeConfig(); throw error; }
  return makeConfig(JSON.parse(text));
}

/** The variables the configuration adds to a session's environment, for a team ({team} in a value is its id). */
export const extraEnv = (config, teamId) => Object.fromEntries(Object.entries(config.sessionEnv).map(([k, v]) => [k, v.replaceAll('{team}', teamId)]));

/** Where the launcher keeps what is its own, all under the private folder. */
export function pathsOf(config, { dry = false } = {}) {
  const data = path.join(config.privateDir, 'launcher');
  return {
    tokenFile: path.join(config.privateDir, 'claude-token'),
    dataDir: data,
    configFile: path.join(data, 'config.json'),
    // A dry run counts its invented sessions apart: they are not spending.
    ledger: path.join(data, dry ? 'ledger.dry.jsonl' : 'ledger.jsonl'),
    // What the teams bought with their coins (purse.mjs); a dry run's purchases are invented too.
    purse: path.join(data, dry ? 'purse.dry.jsonl' : 'purse.jsonl'),
    lock: path.join(data, 'launcher.lock'),
    settings: path.join(data, 'settings.json'),
    sessionsDir: path.join(data, 'sessions'),
    // The srt settings of each team's program, `<team>.json`.
    programsDir: path.join(data, 'programs'),
    // Each team's signer token, `<team>.token`, put there by the owner's setup/signer.sh.
    signerTokens: path.join(config.privateDir, 'signer'),
  };
}
