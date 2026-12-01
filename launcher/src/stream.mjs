// What a session says while it runs: Claude Code's stream-json output, one JSON event per line, folded into a
// summary. Pure and tolerant: a line that is not JSON and an event it does not know are passed over, and a figure
// the stream did not give is null, never zero.

const text = (v) => (typeof v === 'string' ? v : null);
const number = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const squeeze = (s, max) => { const one = s.replace(/\s+/g, ' ').trim(); return one.length > max ? `${one.slice(0, max - 1)}…` : one; };
const ACTIVITY_MAX = 200;

/** A session before its first event. */
export const emptySummary = () => ({ sessionId: null, model: null, messages: 0, toolUses: 0, lastMessageId: null, activity: null, result: null, stop: null });

/** One line of the stream as an event, or null when it is not one. */
export function parseLine(line) {
  if (!line.trim()) return null;
  try { const event = JSON.parse(line); return event !== null && typeof event === 'object' && !Array.isArray(event) ? event : null; } catch { return null; }
}

// What a tool is busy with, from its input: the first of these that is a text, else the first text there is.
const TELLING = ['command', 'file_path', 'path', 'pattern', 'url', 'query', 'description', 'prompt'];
function telling(input) {
  if (input === null || typeof input !== 'object') return null;
  const key = TELLING.find((k) => typeof input[k] === 'string') ?? Object.keys(input).find((k) => typeof input[k] === 'string');
  return key ? squeeze(input[key], ACTIVITY_MAX) : null;
}

/** What one content block of an assistant message shows the agent doing, or null. */
function activityOf(block) {
  if (block?.type === 'tool_use') return { tool: text(block.name), text: telling(block.input) };
  if (block?.type === 'text' && text(block.text)?.trim()) return { tool: null, text: squeeze(block.text, ACTIVITY_MAX) };
  return null;
}

// How a session that could not go on says why. A reason stops every session for a while (the back-off).
const LIMIT = /rate.?limit|usage limit|limit reached|\b429\b|overloaded/i, AUTH = /authenticat|unauthori[sz]ed|invalid api key|\b401\b|oauth token|\/login/i;
const BY_ERROR = { rate_limit: 'rate-limit', authentication_failed: 'auth', billing_error: 'auth' };

/** The final `result` event as the launcher's figures. */
function figures(event) {
  const usage = event.usage ?? {};
  return {
    subtype: text(event.subtype), isError: typeof event.is_error === 'boolean' ? event.is_error : null,
    numTurns: number(event.num_turns), durationMs: number(event.duration_ms), costUsd: number(event.total_cost_usd),
    inputTokens: number(usage.input_tokens), outputTokens: number(usage.output_tokens),
    cacheReadTokens: number(usage.cache_read_input_tokens), cacheCreationTokens: number(usage.cache_creation_input_tokens),
    modelUsage: event.modelUsage !== null && typeof event.modelUsage === 'object' ? event.modelUsage : null,
    text: text(event.result),
  };
}

/** The summary after one more event. Returns a new summary; the one given is not changed. */
export function take(summary, event) {
  if (event?.type === 'system' && event.subtype === 'init') return { ...summary, sessionId: text(event.session_id) ?? summary.sessionId, model: text(event.model) ?? summary.model };
  if (event?.type === 'rate_limit_event') return event.rate_limit_info?.status === 'rejected' ? { ...summary, stop: 'rate-limit' } : summary;
  if (event?.type === 'assistant') {
    const message = event.message ?? {}, blocks = Array.isArray(message.content) ? message.content : [];
    // Parallel tool calls arrive as several events of one message: it is counted once.
    const fresh = message.id == null || message.id !== summary.lastMessageId;
    const activity = blocks.map(activityOf).findLast(Boolean) ?? summary.activity;
    return {
      ...summary, activity, lastMessageId: message.id ?? null,
      messages: summary.messages + (fresh ? 1 : 0), toolUses: summary.toolUses + blocks.filter((b) => b?.type === 'tool_use').length,
      stop: BY_ERROR[event.error] ?? summary.stop,
    };
  }
  if (event?.type === 'result') {
    const result = figures(event), failed = result.isError === true && result.text !== null;
    const stop = summary.stop ?? (failed && LIMIT.test(result.text) ? 'rate-limit' : failed && AUTH.test(result.text) ? 'auth' : null);
    return { ...summary, result, stop, sessionId: text(event.session_id) ?? summary.sessionId };
  }
  return summary;
}
