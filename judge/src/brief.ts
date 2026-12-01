/**
 * What an error may say in judge.json, which the map shows: its first line, short, and never an RPC address (it may
 * carry the owner's key to a node). Pure.
 */
import { BaseError } from 'viem';

export function brief(e: unknown): string {
  const text = e instanceof BaseError ? e.details || e.shortMessage : e instanceof Error ? e.message : String(e);
  const line = (text.split('\n')[0] ?? '').replace(/\b(?:https?|wss?):\/\/\S+/gi, '(url)').trim();
  return line.length > 200 ? `${line.slice(0, 200)}…` : line || 'no detail';
}
