/**
 * What an error may say to a team or to the journal. A viem error's full message carries the RPC URL (which may hold
 * an API key) and the whole request, so only its short part is ever repeated, and any URL left in it is cut out.
 */
import { BaseError } from 'viem';

const MAX = 200;

export function brief(e: unknown): string {
  const text = e instanceof BaseError ? e.details || e.shortMessage : e instanceof Error ? e.message : String(e);
  const line = (text.split('\n')[0] ?? '').replace(/\b(?:https?|wss?):\/\/\S+/gi, '(url)').trim();
  return line.length > MAX ? `${line.slice(0, MAX)}…` : line || 'no detail';
}
