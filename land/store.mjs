// Where the land's files are and how they are read and written. Whoever writes state.json writes it whole and
// atomically (a temporary file, then a rename), so that a reader never sees half a state.

import { readFile, writeFile, rename, open } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { validateState } from './state.mjs';

const here = (name) => fileURLToPath(new URL(`./${name}`, import.meta.url));
export const STATE_PATH = here('state.json');
export const ORDERS_PATH = here('orders.jsonl');

export const readState = async (path = STATE_PATH) => JSON.parse(await readFile(path, 'utf8'));

let writes = 0;
/** Write the state, refusing one that is not valid: the map trusts nothing else. */
export async function writeState(state, facts, path = STATE_PATH) {
  const bad = validateState(state, facts);
  if (bad.length) throw new Error(`refusing to write an invalid state: ${bad.slice(0, 5).join('; ')}`);
  const tmp = `${path}.${process.pid}.${++writes}.tmp`;
  await writeFile(tmp, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  await rename(tmp, path);
}

/** A JSON file, or null when it is missing or is not JSON. */
export async function readJson(path) {
  try { return JSON.parse(await readFile(path, 'utf8')); } catch { return null; }
}

/** Every line of a JSON-lines file that is JSON; no file is no line. */
export async function readLines(path) {
  let text;
  try { text = await readFile(path, 'utf8'); } catch { return []; }
  const lines = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try { lines.push(JSON.parse(line)); } catch { /* a line that is not JSON says nothing */ }
  }
  return lines;
}

/** The orders appended to orders.jsonl since `offset`, and the new offset. Half a line is left for the next read. */
export async function readOrders(path, offset) {
  let file;
  try { file = await open(path, 'r'); } catch { return { orders: [], offset }; }
  try {
    const { size } = await file.stat();
    if (size <= offset) return { orders: [], offset: size };
    const buffer = Buffer.alloc(size - offset);
    await file.read(buffer, 0, buffer.length, offset);
    const end = buffer.lastIndexOf(0x0a);
    if (end < 0) return { orders: [], offset };
    const orders = [];
    for (const line of buffer.subarray(0, end).toString('utf8').split('\n')) {
      if (!line.trim()) continue;
      try { orders.push(JSON.parse(line)); } catch { /* a line that is not JSON is not an order */ }
    }
    return { orders, offset: offset + end + 1 };
  } finally { await file.close(); }
}
