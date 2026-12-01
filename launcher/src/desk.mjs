// A team's repository as the launcher knows it on the disk: the folder desk/, as its README.md lays it out (the
// launcher reads the wishes, the team's view, the recaps and the petitions there, takes away a question for a
// teammate, its answer, the program's call for a wake and a purchase once read, and writes the Patron's decrees), and
// the file that describes each role. What the desk's files mean is desk-read.mjs.

import { readFile, readdir, writeFile, mkdir, access, rm } from 'node:fs/promises';
import path from 'node:path';
import { parseWish, parseRecap, parseView, NO_WISH, decreeFile, decreePath, ASK_FILE, ANSWER_FILE, WAKE_FILE, BUY_FILE } from './desk-read.mjs';

const MAX_FILE = 64 * 1024; // a desk file is a few lines; anything longer is cut, not trusted
const read = async (file) => (await readFile(file, 'utf8')).slice(0, MAX_FILE);
const list = async (dir, pattern) => (await readdir(dir).catch(() => [])).filter((name) => pattern.test(name)).sort();

/** The description of a role, given to its agent's sessions as their system prompt: roles/<role>.md. */
export const roleFileOf = (repository, role) => path.join(repository, 'roles', `${role}.md`);

/** What a team's desk holds for the launcher: { wish, view, recaps, petitions }, the petitions as { name, markdown }. */
export async function readDesk(repository) {
  const desk = path.join(repository, 'desk');
  const wish = await read(path.join(desk, 'next.json')).then(parseWish, () => NO_WISH);
  const view = await read(path.join(desk, 'view.json')).then(parseView, () => null);
  const recaps = [], petitions = [];
  for (const name of await list(path.join(desk, 'recap'), /^\d{4}-\d{2}-\d{2}\.md$/)) recaps.push(parseRecap(name.slice(0, 10), await read(path.join(desk, 'recap', name))));
  for (const name of await list(path.join(desk, 'petitions'), /\.md$/)) petitions.push({ name, markdown: await read(path.join(desk, 'petitions', name)) });
  return { wish, view, recaps, petitions };
}

/** A file of the desk, as text or null, taken off it: it is read once. */
async function take(repository, name) {
  const file = path.join(repository, name), text = await read(file).catch(() => null);
  if (text !== null) await rm(file, { force: true });
  return text;
}

/** A question for a teammate and its answer (ask.json, answer.json), as text or null, taken off the desk. */
export const takeAsk = async (repository) => ({ ask: await take(repository, ASK_FILE), answer: await take(repository, ANSWER_FILE) });

/** The program's call for a wake (wake.json), as text or null, taken off the desk. */
export const takeWake = (repository) => take(repository, WAKE_FILE);

/** What a session buys with the team's coins (buy.json), as text or null, taken off the desk. */
export const takeBuy = (repository) => take(repository, BUY_FILE);

/** Put a decree on a team's desk, once (a decree already there is not rewritten). `when` is its time in words. */
export async function writeDecree(repository, decree, when) {
  const file = path.join(repository, decreePath(decree));
  await mkdir(path.dirname(file), { recursive: true });
  if (!(await access(file).then(() => true, () => false))) await writeFile(file, decreeFile(decree, when), 'utf8');
}
