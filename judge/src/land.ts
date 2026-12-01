/**
 * The judge's side of the land's folder (land/README.md): the facts read through the land's one way in, and the two
 * files that are the judge's own there: judge.json, written whole and atomically, and verdicts.jsonl, appended.
 */
import { appendFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openLand } from '../../land/index.mjs';
import { parseFacts, type Facts } from './config.js';

export const readFacts = (dir: string): Facts => parseFacts(openLand(dir).loadFacts());

let writes = 0;
/** judge.json, through a temporary file and a rename, so that a reader never sees half of it. */
export async function writeJudge(dir: string, doc: unknown): Promise<void> {
  const path = join(dir, 'judge.json'), tmp = `${path}.${process.pid}.${++writes}.tmp`;
  await writeFile(tmp, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
  await rename(tmp, path);
}

/** Lines of verdicts.jsonl, appended in one write: a line is whole or absent. */
export async function appendVerdicts(dir: string, lines: readonly object[]): Promise<void> {
  if (lines.length) await appendFile(join(dir, 'verdicts.jsonl'), lines.map((l) => `${JSON.stringify(l)}\n`).join(''), 'utf8');
}
