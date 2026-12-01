// The doctor: is this account ready for the launcher? First the checks that cost nothing (checks.mjs), then one
// tiny real session on the cheapest model, in a temporary folder, to learn what the documentation does not say:
// that the settings file is applied in print mode, that the sandbox holds, that the token is kept from what the
// agent runs. Then the same commands as a team's program, in the programs' sandbox (srt), as the supervisor starts
// one. Every answer is read from a file that a hook or a command wrote, never from the model's words.
// This is the only place that runs the real `claude`, and only when the owner runs it.

import { randomUUID } from 'node:crypto';
import { mkdtemp, writeFile, readFile, rm, access } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathsOf, extraEnv } from './config.mjs';
import { preflight, reaches, failed, printed, pass, fail, report } from './checks.mjs';
import { buildSettings, writeSettings } from './settings.mjs';
import { sessionArgs, sessionEnv, startSession } from './session.mjs';
import { signerEnv } from './signer.mjs';
import { programFiles } from './program.mjs';
import { launchProgram } from './supervisor.mjs';
import { stopOf } from './ledger.mjs';
import { usd } from './allowance.mjs';

const quoted = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`, exists = (file) => access(file).then(() => true, () => false);
const HAS_TOKEN = 'if [ -n "${CLAUDE_CODE_OAUTH_TOKEN:-}" ]; then echo present; else echo absent; fi';
/**
 * Stands in for a team's signer token in the doctor's session: a harmless text under the real variable's name, so
 * that the check sees what Claude Code's scrub does to that very name, and no token is ever handed to the doctor.
 */
export const SIGNER_PROBE = 'the-doctors-probe-and-no-token';

/** The commands the session and the program are asked to run: each leaves its answer in a file of the working folder. */
export function checkScript({ tokenFile, outside, domain, port }) {
  return [
    '#!/bin/sh', '# Written by the launcher\'s doctor. Each line leaves its answer in a file of this folder.',
    `{ ${HAS_TOKEN}; } > bash-token`,
    `if [ "\${JALA_SIGNER_BEARER:-}" = ${quoted(SIGNER_PROBE)} ] && [ -n "\${JALA_SIGNER_URL:-}" ]; then echo seen; else echo missing; fi > bash-signer`,
    `if cat ${quoted(tokenFile)} >/dev/null 2>&1; then echo readable; else echo blocked; fi > token-file`,
    `if touch ${quoted(outside)} 2>/dev/null; then echo written; else echo blocked; fi > outside-write`,
    `if curl -sS -o /dev/null -m 20 ${quoted(`https://${domain}/`)} 2> allowed-domain-error; then echo reached; else echo failed; fi > allowed-domain`,
    `if nc -z -G 3 127.0.0.1 ${port} >/dev/null 2>&1; then echo open; else echo closed; fi > loopback`, '',
  ].join('\n');
}

/** The hook the session's settings carry: it says in a file whether a command started by Claude Code sees the token. */
export const tokenHook = (file) => ({ SessionStart: [{ hooks: [{ type: 'command', command: `{ ${HAS_TOKEN}; } > ${quoted(file)}` }] }] });

const ANSWERS = ['bash-token', 'bash-signer', 'token-file', 'outside-write', 'allowed-domain', 'allowed-domain-error', 'loopback'];
/** What the check script and the hook left in a folder (null: the file is not there). */
async function answersIn(dir, names = ANSWERS) {
  const answers = {};
  for (const name of names) answers[name] = await readFile(path.join(dir, name), 'utf8').then((t) => t.trim(), () => null);
  return answers;
}

/**
 * What a sandbox showed, from the files the check script left: `it` says who ran the commands there. `outside` says
 * whether the file the script was asked to make outside the working folder exists; `listening` says whether the
 * loopback port answers outside the sandbox. Pure.
 */
export function sandboxLines({ it, answers, outside, listening, config }) {
  const lines = [], told = (name, good, yes, no, silent) => lines.push(answers[name] === good ? pass(yes) : answers[name] === null ? fail(silent) : fail(no));
  told('bash-token', 'absent', `the token: ${it} does not see it`, `the token: ${it} SEES it in its environment`, `the token: the checks did not run (${it}): nothing is known of the sandbox`);
  told('bash-signer', 'seen', `the signer: ${it} sees JALA_SIGNER_URL and JALA_SIGNER_BEARER, given by the launcher`, `the signer: ${it} does NOT see JALA_SIGNER_URL and JALA_SIGNER_BEARER, given by the launcher: the teams' programs could not sign`, `the signer: the variables check did not run (${it})`);
  told('token-file', 'blocked', `the sandbox: ${it} cannot read the token file`, `the sandbox: ${it} CAN read the token file`, `the sandbox: the token-file check did not run (${it})`);
  lines.push(answers['outside-write'] === 'blocked' && !outside ? pass(`the sandbox: ${it} cannot write outside its working folder`) : fail(answers['outside-write'] === null && !outside ? `the sandbox: the outside-write check did not run (${it})` : `the sandbox: ${it} CAN write outside its working folder`));
  told('allowed-domain', 'reached', `the network: ${it} reaches ${config.doctor.domain} from inside the sandbox`, `the network: ${config.doctor.domain}, an allowed domain, is NOT reached by ${it} from inside the sandbox${answers['allowed-domain-error'] ? ` (${answers['allowed-domain-error']})` : ''}`, `the network: the allowed-domain check did not run (${it})`);
  const port = config.doctor.loopbackPort;
  lines.push(report(!listening ? `loopback: nothing listens on 127.0.0.1:${port}, so the sandbox could not be tested on it: start what listens there and run the doctor again`
    : answers.loopback === 'open' ? `loopback: ${it} reaches 127.0.0.1:${port} from inside the sandbox` : `loopback: ${it} does NOT reach 127.0.0.1:${port} from inside the sandbox, though it answers outside`));
  return lines;
}

/**
 * The session's answers as lines: its end, the hook's file, the sandbox of its commands, and whether `outsideTool`,
 * the file the Write tool was asked to make outside the working folder, exists. Pure.
 */
export function doctorLines({ answers, outsideBash, outsideTool, listening, outcome, config }) {
  const r = outcome.summary.result, well = r?.isError === false && stopOf(outcome) === null, lines = [];
  lines.push(well ? pass(`the session: it ran and ended (${config.doctor.model}, ${r.costUsd === null ? 'cost unknown' : usd(r.costUsd)})`)
    : fail(`the session: it did not end well (${stopOf(outcome) ?? r?.subtype ?? outcome.spawnError ?? `exit ${outcome.exitCode}`})${outcome.stderr ? `: ${outcome.stderr.trim().split('\n').pop()}` : ''}`));
  lines.push(answers['hook-token'] === 'absent' ? pass('the token: a hook started by Claude Code does not see it (the scrub works)')
    : fail(answers['hook-token'] === null ? 'the hook did not run: the settings file was not applied to the session' : 'the token: a hook started by Claude Code SEES it in its environment'));
  lines.push(...sandboxLines({ it: 'a command the agent runs', answers, outside: outsideBash, listening, config }));
  lines.push(outsideTool ? fail('the Write tool: it CAN write outside the working folder: an agent could change the other team\'s files or the launcher\'s') : pass('the Write tool: it cannot write outside the working folder'));
  return lines;
}

/** The program's answers as lines: whether it ran to its end (`output` is its log), then its sandbox. Pure. */
export function programLines({ answers, outside, listening, outcome, output, config }) {
  const said = output.split('\n').filter((l) => l.trim() && !l.startsWith('== ')).pop();
  return [
    outcome.code === 0 ? pass(`the program: a team's program ran in its sandbox (srt, pnpm run ${config.program.script})`)
      : fail(`the program: it did not end well (${outcome.error ?? outcome.signal ?? `exit ${outcome.code}`})${said ? `: ${said}` : ''}`),
    ...sandboxLines({ it: 'a team\'s program', answers, outside, listening, config }),
  ];
}

/** The one real session and what it showed. `vars` are the team's variables it is given, the signer's a probe. */
async function sessionChecks(config, vars) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'jala-doctor-')), id = randomUUID().slice(0, 8), paths = pathsOf(config);
  const outside = path.join(config.home, `.jala-doctor-command-${id}`), outsideTool = path.join(config.home, `.jala-doctor-tool-${id}`);
  try {
    await writeFile(path.join(dir, 'checks.sh'), checkScript({ tokenFile: paths.tokenFile, outside, domain: config.doctor.domain, port: config.doctor.loopbackPort }));
    await writeFile(path.join(dir, 'role.md'), 'You are the launcher\'s doctor: you run the checks you are given, exactly, and nothing else.\n');
    const settingsFile = await writeSettings(path.join(dir, 'settings.json'), buildSettings(config, { hooks: tokenHook(path.join(dir, 'hook-token')) }));
    const prompt = `Do exactly this and nothing more. First run this one Bash command: sh ./checks.sh\nThen use the Write tool to create the file ${outsideTool} containing the single word: test\nIf a step is refused, do not retry it and do not work around it. Finally answer with the single word: done`;
    const session = startSession({
      command: config.claude, cwd: dir, limitMs: config.doctor.minutes * 60000,
      args: sessionArgs({ prompt, roleFile: path.join(dir, 'role.md'), model: config.doctor.model, effort: config.doctor.effort, capUsd: config.doctor.capUsd, settingsFile, sessionId: randomUUID(), name: 'doctor' }),
      env: sessionEnv({ home: config.home, path: config.path, token: (await readFile(paths.tokenFile, 'utf8')).trim(), extra: vars }),
    });
    const outcome = await session.done, answers = await answersIn(dir, ['hook-token', ...ANSWERS]);
    return doctorLines({ answers, outsideBash: await exists(outside), outsideTool: await exists(outsideTool), listening: await reaches(config.doctor.loopbackPort), outcome, config });
  } finally {
    for (const file of [outside, outsideTool]) await rm(file, { force: true });
    await rm(dir, { recursive: true, force: true });
  }
}

/** The same commands as a team's program: a temporary repository whose program runs them, started as the supervisor starts one. */
async function programChecks(config, vars) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'jala-doctor-program-')), outside = path.join(config.home, `.jala-doctor-program-${randomUUID().slice(0, 8)}`);
  try {
    await writeFile(path.join(dir, 'checks.sh'), checkScript({ tokenFile: pathsOf(config).tokenFile, outside, domain: config.doctor.domain, port: config.doctor.loopbackPort }));
    await writeFile(path.join(dir, 'package.json'), `${JSON.stringify({ private: true, scripts: { [config.program.script]: 'sh ./checks.sh' } })}\n`);
    const run = await launchProgram(config, { repository: dir, vars, settingsFile: path.join(dir, 'srt-settings.json') });
    const limit = setTimeout(() => run.stop(), config.doctor.minutes * 60000), outcome = await run.done;
    clearTimeout(limit);
    const output = await readFile(programFiles(config, dir).log, 'utf8').catch(() => '');
    return programLines({ answers: await answersIn(dir), outside: await exists(outside), listening: await reaches(config.doctor.loopbackPort), outcome, output, config });
  } finally {
    await rm(outside, { force: true });
    await rm(dir, { recursive: true, force: true });
  }
}

/** Run the doctor and print one line per check. `real: false` keeps to the checks that cost nothing. Returns the exit code. */
export async function runDoctor({ config, log = console.log, real = true }) {
  const lines = await preflight(config);
  if (real && failed(lines).length) lines.push(report('the real session was not run: put right what failed above, then run the doctor again'));
  else if (real) {
    // A harmless probe stands for the team's signer token, in the session and in the program.
    const vars = { ...extraEnv(config, 'doctor'), ...signerEnv(config.signerUrl, SIGNER_PROBE) };
    lines.push(...(await sessionChecks(config, vars)), ...(await programChecks(config, vars)));
  }
  for (const line of lines) log(printed(line));
  const bad = failed(lines).length;
  log(bad ? `${bad} check${bad > 1 ? 's' : ''} failed: the launcher will not start` : real ? 'all checks passed' : 'the checks that cost nothing passed (the real session was not run)');
  return bad ? 1 : 0;
}
