#!/usr/bin/env node
// A stand-in for `claude -p`, for the tests and for `--dry`: it reads the arguments the launcher gives the real
// program and writes a session as Claude Code's stream-json would show it: the init event, the agent's words, tool
// calls (two of them parallel, under one message id), a line that is not JSON and an event nobody knows (the reader
// must pass over both), and the final result with its usage and cost. It calls no model and spends nothing.
//
// What a session does is scripted by rules: a JSON list in the file the variable FAKE_CLAUDE_RULES names, else in
// .fake-claude.json of the working folder, else nothing (a plain session that changes no file). The first rule
// whose `when` is found in the prompt (and whose `name` is the session's --name) applies:
//
//   { "when": "the close of", "name": "amm-manager",
//     "variant": "ok" | "budget" | "error" | "slow" | "rate-limit" | "auth",
//     "result": "the final answer", "cost": 0.31, "stepMs": 0, "sleepMs": 60000,
//     "write": { "desk/recap/2026-12-01.md": "..." },      files it leaves, as an agent would
//     "hooks": true, "run": ["sh ./checks.sh"],            SessionStart hooks of --settings, and commands, are run
//     "record": true }                                     its arguments and environment go to .fake-claude.log

import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2), arg = (name) => { const k = argv.indexOf(name); return k >= 0 ? argv[k + 1] : undefined; };
// A resumed session goes on under the id it had.
const prompt = arg('-p') ?? '', sessionId = arg('--session-id') ?? arg('--resume') ?? '00000000-0000-4000-8000-000000000000', name = arg('--name') ?? null;
const model = `claude-${arg('--model') ?? 'sonnet'}-fake`, cap = Number(arg('--max-budget-usd') ?? 1), cwd = process.cwd();
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const readJson = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } };

const rules = readJson(process.env.FAKE_CLAUDE_RULES ?? path.join(cwd, '.fake-claude.json')) ?? [];
const rule = rules.find((r) => (r.when === undefined || prompt.includes(r.when)) && (r.name === undefined || r.name === name)) ?? {};
const variant = rule.variant ?? 'ok';

let uuid = 0;
const say = (event) => process.stdout.write(`${JSON.stringify({ ...event, session_id: sessionId, uuid: `fake-${++uuid}` })}\n`);
const assistant = (id, content, more = {}) => say({ type: 'assistant', message: { id, type: 'message', role: 'assistant', model, content, stop_reason: null }, parent_tool_use_id: null, ...more });
const usage = { input_tokens: 1200, cache_creation_input_tokens: 5000, cache_read_input_tokens: 20000, output_tokens: 300 };
const result = (more) => say({ type: 'result', duration_ms: 1500, duration_api_ms: 1200, num_turns: 3, usage, modelUsage: { [model]: { inputTokens: usage.input_tokens, outputTokens: usage.output_tokens, cacheReadInputTokens: usage.cache_read_input_tokens, cacheCreationInputTokens: usage.cache_creation_input_tokens, costUSD: more.total_cost_usd } }, permission_denials: [], ...more });

// What the real program is hoped to do for what it starts: keep the token out of its environment.
const childEnv = { ...process.env };
if (childEnv.CLAUDE_CODE_SUBPROCESS_ENV_SCRUB === '1') delete childEnv.CLAUDE_CODE_OAUTH_TOKEN;
const shell = (command) => { try { execSync(command, { cwd, env: childEnv, stdio: 'ignore' }); } catch { /* a command that fails is the session's business */ } };

if (rule.record) appendFileSync(path.join(cwd, '.fake-claude.log'), `${JSON.stringify({ argv, cwd, env: Object.fromEntries(Object.entries(process.env).map(([k, v]) => [k, /TOKEN|BEARER/.test(k) ? `(${v.length} characters)` : v])) })}\n`);
if (rule.hooks) for (const group of readJson(arg('--settings'))?.hooks?.SessionStart ?? []) for (const hook of group.hooks ?? []) shell(hook.command);

say({ type: 'system', subtype: 'init', cwd, tools: ['Bash', 'Read', 'Edit', 'Write', 'WebFetch', 'WebSearch'], mcp_servers: [], model, permissionMode: arg('--permission-mode') ?? 'default', apiKeySource: 'none' });
process.stdout.write('this line is not JSON\n');
say({ type: 'an_event_nobody_knows', detail: 1 });
await sleep(rule.stepMs ?? 0);

if (variant === 'rate-limit') {
  say({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', rateLimitType: 'five_hour' } });
  assistant('msg_limit', [{ type: 'text', text: 'You have hit your usage limit.' }], { error: 'rate_limit' });
  result({ subtype: 'success', is_error: true, result: 'Claude usage limit reached. Your limit will reset at 7pm.', total_cost_usd: 0 });
  process.exit(1);
}
if (variant === 'auth') {
  result({ subtype: 'success', is_error: true, result: 'Invalid API key · Please run /login', total_cost_usd: 0 });
  process.exit(1);
}

assistant('msg_1', [{ type: 'text', text: 'I read the desk first.' }]);
await sleep(rule.stepMs ?? 0);
// Two tool calls made together: two events that share one message id.
assistant('msg_2', [{ type: 'tool_use', id: 'toolu_1', name: 'Read', input: { file_path: 'desk/handoff.md' } }]);
assistant('msg_2', [{ type: 'tool_use', id: 'toolu_2', name: 'Bash', input: { command: 'pnpm check', description: 'Run the checks' } }]);
say({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'No one has worked yet.' }, { type: 'tool_result', tool_use_id: 'toolu_2', content: 'ok' }] }, parent_tool_use_id: null });
for (const command of rule.run ?? []) shell(command);
for (const [file, content] of Object.entries(rule.write ?? {})) { mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true }); writeFileSync(path.join(cwd, file), content); }
await sleep(rule.stepMs ?? 0);

if (variant === 'slow') await sleep(rule.sleepMs ?? 60000);
if (variant === 'budget') { result({ subtype: 'error_max_budget_usd', is_error: true, total_cost_usd: cap }); process.exit(0); }
if (variant === 'error') { result({ subtype: 'error_during_execution', is_error: true, total_cost_usd: rule.cost ?? 0.01 }); process.exit(1); }

const answer = rule.result ?? 'Nothing was done: this session is invented (a dry run).';
assistant('msg_3', [{ type: 'text', text: answer }]);
result({ subtype: 'success', is_error: false, result: answer, total_cost_usd: rule.cost ?? 0.01 });
