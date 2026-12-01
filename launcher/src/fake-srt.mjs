#!/usr/bin/env node
// A stand-in for srt, for the tests: it reads the arguments the launcher gives the real one and runs the command after
// `--` with no sandbox at all (the doctor must see that, from the files), in the environment it was given, with
// TMPDIR as srt sets it. `pnpm run --silent <script>` is run as pnpm would, the script of package.json under sh, so
// that the tests need no pnpm.

import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';

const argv = process.argv.slice(2), command = argv.slice(argv.indexOf('--') + 1);
const settings = JSON.parse(readFileSync(argv[argv.indexOf('--settings') + 1], 'utf8')); // as srt, refuse to run without it
if (!settings.filesystem || !settings.network) process.exit(1);
const [program, ...args] = command[0] === 'pnpm' && command[1] === 'run' ? ['sh', '-c', JSON.parse(readFileSync('package.json', 'utf8')).scripts[command.at(-1)]] : command;
const child = spawn(program, args, { stdio: 'inherit', env: { ...process.env, TMPDIR: process.env.CLAUDE_CODE_TMPDIR } });
child.on('error', () => process.exit(127));
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
