/**
 * The signer's state on disk, per team: its book of allowed contracts, its paused flag, and the journal of every
 * request. Files only the owner's account can read.
 *
 * Everything here is synchronous on purpose: the files are tiny, and a read followed by a write with no `await` in
 * between cannot be cut in two by another request, so the book needs no lock.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { isAddress, type Address, type Hex } from 'viem';
import type { Book, Entry } from './book.js';
import { isTeamId } from './config.js';

export interface Pause { at: number; reason: string }

/** One request and what became of it. A line never holds a key or a token: it is built from the fields below only. */
export interface JournalLine {
  /** Seconds since the epoch, by the signer's clock. */
  at: number;
  team: string;
  by: 'team' | 'owner';
  action: 'send' | 'withdraw' | 'propose' | 'accept' | 'refuse' | 'pause' | 'resume';
  /** `sent`: mined with success. `failed`: not sent, or sent and reverted or not seen mined. `done`: no transaction. */
  verdict: 'sent' | 'refused' | 'failed' | 'done';
  reason?: string;
  /** Present whenever a transaction left the signer, whatever happened to it afterwards. */
  hash?: Hex;
  /** The call as asked, the value in wei as a decimal string. */
  call?: { chainId: number; to: Address; data: Hex; value: string };
  /** The contract a book action is about. */
  entry?: { chainId: number; address: Address; label?: string };
}

export interface Store {
  book(team: string): Book;
  saveBook(team: string, book: Book): void;
  /** Null when the team runs. A flag that cannot be read counts as set: in doubt, nothing is signed. */
  paused(team: string): Pause | null;
  setPaused(team: string, pause: Pause | null): void;
  append(line: JournalLine): void;
  /** The last `limit` lines, oldest first. */
  journal(team: string, limit?: number): JournalLine[];
}

function isEntry(x: unknown): x is Entry {
  if (typeof x !== 'object' || x === null) return false;
  const e = x as Record<string, unknown>;
  return (
    typeof e['chainId'] === 'number' && typeof e['address'] === 'string' && isAddress(e['address']) &&
    typeof e['label'] === 'string' && typeof e['reason'] === 'string' && (e['by'] === 'owner' || e['by'] === 'team') &&
    typeof e['proposedAt'] === 'number' && (e['refusedAt'] === undefined || typeof e['refusedAt'] === 'number')
  );
}

export function fileStore(dir: string): Store {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = (team: string, what: 'book.json' | 'paused.json' | 'journal.jsonl') => {
    if (!isTeamId(team)) throw new Error('not a team id');
    return join(dir, `${team}.${what}`);
  };

  /** A reader never sees half a file: the new content is written beside the old and takes its name in one step. */
  const replace = (path: string, content: string) => {
    const temp = `${path}.${randomBytes(6).toString('hex')}.tmp`;
    writeFileSync(temp, content, { mode: 0o600 });
    renameSync(temp, path);
  };

  return {
    book(team) {
      const path = file(team, 'book.json');
      if (!existsSync(path)) return { entries: [] };
      // A book that cannot be read is not an empty book: it throws, and whatever asked is not served.
      const json = JSON.parse(readFileSync(path, 'utf8')) as { entries?: unknown };
      if (!Array.isArray(json.entries) || !json.entries.every(isEntry)) throw new Error(`the book of ${team} cannot be read`);
      return { entries: json.entries };
    },
    saveBook(team, book) {
      replace(file(team, 'book.json'), `${JSON.stringify(book, null, 2)}\n`);
    },
    paused(team) {
      const path = file(team, 'paused.json');
      if (!existsSync(path)) return null;
      try {
        const p = JSON.parse(readFileSync(path, 'utf8')) as Partial<Pause>;
        if (typeof p.at === 'number' && typeof p.reason === 'string') return { at: p.at, reason: p.reason };
      } catch {
        // Falls through: unreadable.
      }
      return { at: 0, reason: 'the paused flag cannot be read' };
    },
    setPaused(team, pause) {
      const path = file(team, 'paused.json');
      if (pause) replace(path, `${JSON.stringify(pause)}\n`);
      else rmSync(path, { force: true });
    },
    append(line) {
      appendFileSync(file(line.team, 'journal.jsonl'), `${JSON.stringify(line)}\n`, { mode: 0o600 });
    },
    journal(team, limit = 200) {
      const path = file(team, 'journal.jsonl');
      if (!existsSync(path)) return [];
      const lines = readFileSync(path, 'utf8').split('\n').filter((l) => l.trim() !== '');
      return lines.slice(-Math.max(1, limit)).map((l) => {
        try {
          return JSON.parse(l) as JournalLine;
        } catch {
          // A line cut short by a crash. It is not skipped in silence: the owner is told the journal needs his eye.
          throw new Error(`the journal of ${team} has a line that cannot be read`);
        }
      });
    },
  };
}
