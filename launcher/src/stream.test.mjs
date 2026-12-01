import test from 'node:test';
import assert from 'node:assert/strict';
import { emptySummary, parseLine, take } from './stream.mjs';

const fold = (events, from = emptySummary()) => events.reduce(take, from);
const says = (id, content, more = {}) => ({ type: 'assistant', message: { id, role: 'assistant', content }, ...more });
const result = (more) => ({ type: 'result', subtype: 'success', is_error: false, ...more });

test('a line is an event when it is a JSON object, and nothing otherwise', () => {
  assert.deepEqual(parseLine('{"type":"system","subtype":"init"}'), { type: 'system', subtype: 'init' });
  for (const line of ['', '   ', 'not json', '{"half":', '[1,2]', '"text"', 'null', '42']) assert.equal(parseLine(line), null, line);
});

test('the init event names the session and its model; an event nobody knows changes nothing', () => {
  const s = take(emptySummary(), { type: 'system', subtype: 'init', session_id: 'abc', model: 'claude-sonnet' });
  assert.deepEqual([s.sessionId, s.model], ['abc', 'claude-sonnet']);
  for (const event of [{ type: 'an_event_nobody_knows' }, { type: 'system', subtype: 'compact_boundary' }, { type: 'user', message: { content: [] } }, {}, { type: 'rate_limit_event', rate_limit_info: { status: 'allowed' } }]) assert.equal(take(s, event), s);
});

test('what the agent is doing follows its messages: its words, then its tools; parallel calls are one message', () => {
  let s = take(emptySummary(), says('m1', [{ type: 'text', text: 'I read   the desk\nfirst.' }]));
  assert.deepEqual([s.activity, s.messages, s.toolUses], [{ tool: null, text: 'I read the desk first.' }, 1, 0]);
  s = take(s, says('m2', [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: 'desk/plan.md' } }]));
  s = take(s, says('m2', [{ type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'pnpm check', description: 'Run the checks' } }]));
  assert.deepEqual([s.activity, s.messages, s.toolUses], [{ tool: 'Bash', text: 'pnpm check' }, 2, 2]);
  // A tool with nothing telling in its input is still shown; a message with nothing to show keeps the last activity.
  assert.deepEqual(take(s, says('m3', [{ type: 'tool_use', id: 't3', name: 'TodoWrite', input: { todos: [] } }])).activity, { tool: 'TodoWrite', text: null });
  assert.deepEqual(take(s, says('m3', [{ type: 'tool_use', id: 't3', name: 'Agent', input: { count: 2, subject: 'gas' } }])).activity, { tool: 'Agent', text: 'gas' });
  assert.equal(take(s, says('m4', [{ type: 'thinking', thinking: '' }, { type: 'text', text: '  ' }])).activity, s.activity);
  assert.equal(take(s, { type: 'assistant' }).activity, s.activity);
  assert.equal(take(s, says('m5', [{ type: 'text', text: 'x'.repeat(500) }])).activity.text.length, 200);
});

test('the result gives the figures; a figure the stream did not give is null, never zero', () => {
  const full = take(emptySummary(), result({ session_id: 's', num_turns: 4, duration_ms: 9000, total_cost_usd: 0.31, result: 'Done.', usage: { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 30, cache_creation_input_tokens: 40 }, modelUsage: { m: { costUSD: 0.31 } } }));
  assert.deepEqual(full.result, { subtype: 'success', isError: false, numTurns: 4, durationMs: 9000, costUsd: 0.31, inputTokens: 10, outputTokens: 20, cacheReadTokens: 30, cacheCreationTokens: 40, modelUsage: { m: { costUSD: 0.31 } }, text: 'Done.' });
  assert.equal(full.sessionId, 's');
  const bare = take(emptySummary(), { type: 'result' });
  assert.deepEqual(bare.result, { subtype: null, isError: null, numTurns: null, durationMs: null, costUsd: null, inputTokens: null, outputTokens: null, cacheReadTokens: null, cacheCreationTokens: null, modelUsage: null, text: null });
  assert.equal(take(emptySummary(), result({ total_cost_usd: 'a lot', num_turns: NaN })).result.costUsd, null);
  assert.equal(emptySummary().result, null); // no result event: nothing is known
  for (const subtype of ['error_max_turns', 'error_max_budget_usd', 'error_during_execution']) assert.deepEqual([take(emptySummary(), result({ subtype, is_error: true })).result.subtype, take(emptySummary(), result({ subtype, is_error: true })).stop], [subtype, null]);
});

test('a session that hit the subscription\'s limit, or was refused the login, says so; a session that only speaks of limits does not', () => {
  assert.equal(fold([says('m', [{ type: 'text', text: 'limit' }], { error: 'rate_limit' })]).stop, 'rate-limit');
  assert.equal(fold([says('m', [], { error: 'authentication_failed' })]).stop, 'auth');
  assert.equal(fold([{ type: 'rate_limit_event', rate_limit_info: { status: 'rejected' } }]).stop, 'rate-limit');
  assert.equal(fold([result({ is_error: true, result: 'Claude usage limit reached. Your limit will reset at 7pm.' })]).stop, 'rate-limit');
  assert.equal(fold([result({ is_error: true, result: 'API Error: 429 {"type":"error","error":{"type":"rate_limit_error"}}' })]).stop, 'rate-limit');
  assert.equal(fold([result({ is_error: true, result: 'Invalid API key · Please run /login' })]).stop, 'auth');
  assert.equal(fold([result({ is_error: true, result: 'OAuth token has expired' })]).stop, 'auth');
  assert.equal(fold([result({ is_error: false, result: 'I studied the rate limit of the pool and the 429 answers of the node.' })]).stop, null);
  assert.equal(fold([result({ is_error: true, result: 'The tests failed.' })]).stop, null);
  // What the stream said first is kept when the result comes.
  assert.equal(fold([says('m', [], { error: 'rate_limit' }), result({ is_error: true, result: 'stopped' })]).stop, 'rate-limit');
});
