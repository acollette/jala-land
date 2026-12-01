// The land's one way in for another part (the launcher): the facts, the clock, the hours of the land's life, what a
// valid state is, the steps every player of the land shares (travel, petitions, the Patron's plain orders), and the
// land's files in a data folder. The data folder is a parameter: the code may live in one place and the land's
// facts.json, state.json, orders.jsonl, verdicts.jsonl and judge.json in another.

import { stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadFacts } from './facts.mjs';
import { readState, writeState, readOrders, readLines, readJson } from './store.mjs';

export { landTime, zoned, instantOf, addDays, weekdayOf, mondayOf, minutesOf } from './clock.mjs';
export { islandOf, islandsOfKind, teamOf, agentsOf, deciderOf, spotFor } from './facts.mjs';
export { lifeOf, landDay, instantIn, turnAt } from './life.mjs';
export { validateState, emptyLand, PETITION_KINDS, VIEW_SHAPE } from './state.mjs';
export { crossingMs, sendTo, arrive } from './travel.mjs';
export { newPetition, grantByDelay } from './petitions.mjs';
export { carryOut, markCarriedOut } from './orders.mjs';
export { verdictOf, periodsOf } from './verdicts.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** The land whose data is in `dir`: its facts, its state (written whole, atomically, valid or not at all), its orders, the judge's files. */
export function openLand(dir = HERE) {
  const file = (name) => path.join(dir, name);
  /** A file of the judge, read with `read`, and read again only when it has changed; `none` while there is no file. */
  const cached = (name, read, none) => {
    let last = { stamp: '', value: none };
    return async () => {
      const s = await stat(file(name)).catch(() => null), stamp = s ? `${s.size}:${s.mtimeMs}` : '';
      if (stamp !== last.stamp) last = { stamp, value: s ? await read(file(name)) : none };
      return last.value;
    };
  };
  return {
    dir,
    loadFacts: () => loadFacts(file('facts.json')),
    /** The state as it was last written, or null when the land has none yet. */
    readState: () => readState(file('state.json')).catch((error) => { if (error.code === 'ENOENT') return null; throw error; }),
    writeState: (state, facts) => writeState(state, facts, file('state.json')),
    /** The orders appended since the byte `offset`, and the new offset. */
    readOrders: (offset) => readOrders(file('orders.jsonl'), offset),
    /** The judge's lines (verdicts.mjs). */
    readVerdicts: cached('verdicts.jsonl', readLines, []),
    /** judge.json as the judge last wrote it (README.md), or null when it is missing or cannot be read. */
    readJudge: cached('judge.json', readJson, null),
  };
}
