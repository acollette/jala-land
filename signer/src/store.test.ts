import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Address } from 'viem';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { accept, propose } from './book.js';
import { fileStore, type JournalLine } from './store.js';
import { tempDir } from './testkit.js';

const POOL: Address = '0x3333333333333333333333333333333333333333';
const T0 = 1_800_000_000;

let dir: ReturnType<typeof tempDir>;
beforeEach(() => (dir = tempDir()));
afterEach(() => dir.remove());

describe('the store', () => {
  it('starts each team with an empty book, not paused, and an empty journal', () => {
    const store = fileStore(dir.path);
    expect(store.book('amm')).toEqual({ entries: [] });
    expect(store.paused('amm')).toBeNull();
    expect(store.journal('amm')).toEqual([]);
  });

  it('keeps one book per team, in files only the owner reads, and leaves no temporary file behind', () => {
    const store = fileStore(dir.path);
    const book = propose(accept({ entries: [] }, { chainId: 8453, address: POOL, label: 'Aave v3 pool' }, T0), { chainId: 1, address: POOL, label: 'x', reason: 'A reason long enough to be one.' }, T0);
    store.saveBook('amm', book);
    store.saveBook('amm', book);
    expect(fileStore(dir.path).book('amm')).toEqual(book);
    expect(store.book('lending')).toEqual({ entries: [] });
    expect(readdirSync(dir.path)).toEqual(['amm.book.json']);
    expect(statSync(join(dir.path, 'amm.book.json')).mode & 0o777).toBe(0o600);
  });

  it('does not take a damaged book for an empty one', () => {
    const store = fileStore(dir.path);
    writeFileSync(join(dir.path, 'amm.book.json'), '{"entries":[{"address":"0x12"}]}');
    expect(() => store.book('amm')).toThrow(/cannot be read/);
    writeFileSync(join(dir.path, 'amm.book.json'), '{"entr');
    expect(() => store.book('amm')).toThrow();
  });

  it('pauses and resumes a team, and counts a flag it cannot read as set', () => {
    const store = fileStore(dir.path);
    store.setPaused('amm', { at: T0, reason: 'under 75 %' });
    expect(fileStore(dir.path).paused('amm')).toEqual({ at: T0, reason: 'under 75 %' });
    expect(store.paused('lending')).toBeNull();
    store.setPaused('amm', null);
    expect(store.paused('amm')).toBeNull();
    writeFileSync(join(dir.path, 'amm.paused.json'), 'not json');
    expect(store.paused('amm')?.reason).toMatch(/cannot be read/);
  });

  it('adds to the journal one line per request and gives back the last ones, oldest first', () => {
    const store = fileStore(dir.path);
    const line = (at: number): JournalLine => ({ at, team: 'amm', by: 'team', action: 'send', verdict: 'refused', reason: 'no', call: { chainId: 8453, to: POOL, data: '0x', value: '1' } });
    for (let i = 0; i < 5; i++) store.append(line(T0 + i));
    expect(store.journal('amm').map((l) => l.at)).toEqual([T0, T0 + 1, T0 + 2, T0 + 3, T0 + 4]);
    expect(store.journal('amm', 2).map((l) => l.at)).toEqual([T0 + 3, T0 + 4]);
    expect(store.journal('lending')).toEqual([]);
    expect(readFileSync(join(dir.path, 'amm.journal.jsonl'), 'utf8').split('\n')).toHaveLength(6);
    expect(statSync(join(dir.path, 'amm.journal.jsonl')).mode & 0o777).toBe(0o600);
  });

  it('says so when a journal line was cut short, instead of skipping it', () => {
    const store = fileStore(dir.path);
    writeFileSync(join(dir.path, 'amm.journal.jsonl'), '{"at":1,"team":"amm"}\n{"at":2,"te');
    expect(() => store.journal('amm')).toThrow(/cannot be read/);
  });

  it('takes no team id that could leave its directory', () => {
    const store = fileStore(dir.path);
    expect(() => store.book('../amm')).toThrow(/not a team id/);
    expect(() => store.setPaused('a/b', null)).toThrow(/not a team id/);
  });
});
